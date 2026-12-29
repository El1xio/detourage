"""Service local de détourage pour le module Foundry « detourage ».

Écoute seulement sur cet ordinateur (127.0.0.1) et ne répond qu'aux pages de Foundry.
GET  /ping    -> {"ok": true, "ready": bool}
POST /cutout  -> corps : image ; réponse : WebP transparent, rogné autour du personnage

Le module Foundry le lance au clic (lien detourage:). Il se ferme seul une minute après le dernier détourage.
"""
import argparse
import io
import json
import logging
import os
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from logging.handlers import RotatingFileHandler
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
os.environ["U2NET_HOME"] = str(HERE / "models")
MODEL = "birefnet-general-lite"
MAX_BYTES = 60 * 1024 * 1024
MAX_PIXELS = 50_000_000
FORMATS = ("PNG", "JPEG", "WEBP", "GIF", "AVIF", "BMP")
IDLE_SECONDS = 60       # sans nouveau détourage après le dernier : le service se ferme
FIRST_SECONDS = 300     # lancé, mais aucun détourage demandé
ALPHA_MIN = 20          # en dessous, un pixel compte comme vide pour le rognage

log = logging.getLogger("detourage")


class CutoutError(Exception):
    def __init__(self, code, status=422):
        super().__init__(code)
        self.code, self.status = code, status


class Idle:
    """Ferme le service quand plus aucun détourage n'est en cours ni demandé depuis un moment."""

    def __init__(self, idle, first):
        self.idle, self.lock, self.active = idle, threading.Lock(), 0
        self.deadline = time.monotonic() + first

    def __enter__(self):
        with self.lock:
            self.active += 1

    def __exit__(self, *_):
        with self.lock:
            self.active -= 1
            self.deadline = time.monotonic() + self.idle

    def watch(self):
        while True:
            time.sleep(0.5)
            with self.lock:   # gardé jusqu'à la sortie : aucun détourage ne peut commencer entre-temps
                if not self.active and time.monotonic() >= self.deadline:
                    log.info("Plus de détourage demandé : fermeture")
                    logging.shutdown()
                    os._exit(0)


class Engine:
    def __init__(self):
        self.session = None
        self.lock = threading.Lock()   # une image à la fois

    def load(self):
        with self.lock:
            self._load()

    def _load(self):
        if self.session is None:
            from rembg import new_session
            self.session = new_session(MODEL)
            log.info("Modèle %s chargé", MODEL)

    def cutout(self, data):
        from PIL import Image, ImageOps, UnidentifiedImageError
        try:
            image = Image.open(io.BytesIO(data), formats=FORMATS)
            if image.width * image.height > MAX_PIXELS:
                raise CutoutError("too-large", 413)
            image = ImageOps.exif_transpose(image).convert("RGBA")
        except CutoutError:
            raise
        except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
            raise CutoutError("bad-image", 415) from error
        source_alpha = image.getchannel("A")
        # L'image est aplatie avant l'analyse : la transparence d'origine est remise ensuite.
        flat = Image.new("RGB", image.size, "white")
        flat.paste(image, mask=source_alpha)
        with self.lock:
            self._load()
            from rembg import remove
            result = remove(flat, session=self.session, decontaminate=True).convert("RGBA")
        from PIL import ImageChops
        alpha = ImageChops.darker(result.getchannel("A"), source_alpha)
        result.putalpha(alpha)
        solid = alpha.point(lambda v: 255 if v > ALPHA_MIN else 0)
        box = solid.getbbox()
        if not box or solid.histogram()[255] < 0.005 * image.width * image.height:
            raise CutoutError("no-subject")
        margin = 2
        box = (max(0, box[0] - margin), max(0, box[1] - margin),
               min(result.width, box[2] + margin), min(result.height, box[3] + margin))
        out = io.BytesIO()
        result.crop(box).save(out, "WEBP", quality=92, method=4)
        return out.getvalue()


def local_hosts():
    hosts = {"localhost", "127.0.0.1", "::1", socket.gethostname().lower()}
    try:
        hosts |= {info[4][0].split("%")[0] for info in socket.getaddrinfo(socket.gethostname(), None)}
    except OSError:
        pass
    return hosts


class Handler(BaseHTTPRequestHandler):
    engine = None
    idle = None
    foundry_port = 30000
    hosts = set()
    extra = set()
    timeout = 60

    def allowed(self):
        origin = self.headers.get("Origin")
        if not origin:
            return None
        if origin.rstrip("/") in self.extra:
            return origin
        try:
            url = urlsplit(origin)
            if url.port == self.foundry_port and (url.hostname or "").lower() in self.hosts:
                return origin
        except ValueError:
            pass
        return None

    def reply(self, status, body=b"", kind="application/json; charset=utf-8", origin=None):
        if isinstance(body, dict):
            body = json.dumps(body).encode()
        self.send_response(status)
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def handle_request(self, method):
        origin = self.allowed()
        if not origin:
            self.close_connection = True
            return self.reply(403, {"ok": False, "error": "origin"})
        path = urlsplit(self.path).path
        if method == "OPTIONS":
            return self.reply(204, origin=origin)
        if method == "GET" and path == "/ping":
            return self.reply(200, {"ok": True, "ready": self.engine.session is not None}, origin=origin)
        if method != "POST" or path != "/cutout":
            self.close_connection = True
            return self.reply(404, {"ok": False, "error": "unknown"}, origin=origin)
        with self.idle:
            self.cutout(origin)

    def cutout(self, origin):
        try:
            try:
                length = int(self.headers.get("Content-Length", ""))
            except ValueError:
                raise CutoutError("bad-image", 411) from None
            if not 0 < length <= MAX_BYTES:
                raise CutoutError("too-large", 413)
            result = self.engine.cutout(self.rfile.read(length))
        except CutoutError as error:
            self.close_connection = True
            return self.reply(error.status, {"ok": False, "error": error.code}, origin=origin)
        except Exception:
            log.exception("Échec du détourage")
            self.close_connection = True
            return self.reply(500, {"ok": False, "error": "internal"}, origin=origin)
        self.reply(200, result, "image/webp", origin)

    def do_GET(self):
        self.handle_request("GET")

    def do_POST(self):
        self.handle_request("POST")

    def do_OPTIONS(self):
        self.handle_request("OPTIONS")

    def log_message(self, fmt, *args):
        log.info(fmt, *args)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # Sous Windows, la réutilisation d'adresse laisserait deux services écouter sur le même port.
    allow_reuse_address = False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=30111)
    parser.add_argument("--foundry-port", type=int, default=30000)
    parser.add_argument("--origin", action="append", default=[], help="adresse Foundry supplémentaire, ex. https://mon-foundry.fr")
    parser.add_argument("--idle", type=float, default=IDLE_SECONDS, help="secondes avant fermeture après le dernier détourage")
    parser.add_argument("--first", type=float, default=FIRST_SECONDS, help="secondes avant fermeture si rien n'est demandé")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", handlers=[
        RotatingFileHandler(HERE / "detourage.log", maxBytes=500_000, backupCount=1, encoding="utf-8")])
    Handler.engine = Engine()
    Handler.idle = Idle(args.idle, args.first)
    Handler.foundry_port = args.foundry_port
    Handler.hosts = local_hosts()
    Handler.extra = {o.rstrip("/") for o in args.origin}
    try:
        server = Server(("127.0.0.1", args.port), Handler)
    except OSError as error:
        log.error("Port %s indisponible (service déjà lancé ?) : %s", args.port, error)
        raise SystemExit(1)
    log.info("Service prêt sur http://127.0.0.1:%s", args.port)
    threading.Thread(target=Handler.engine.load, daemon=True).start()
    threading.Thread(target=Handler.idle.watch, daemon=True).start()
    server.serve_forever()


if __name__ == "__main__":
    main()
