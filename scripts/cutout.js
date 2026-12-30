// Détourage : donne une image au modèle (worker.js) et rend un fichier transparent. Tout se passe dans le navigateur.
// Le module ne modifie aucune image : l'appelant décide quoi faire du nouveau fichier.
// API : game.modules.get("detourage").api.{ canCut(src), cutout(src, name) }

import { ensureInstalled } from "./install.js";
import { fail } from "./common.js";

const IDLE_MS = 60000;   // sans nouveau détourage, le modèle est retiré de la mémoire
const ERRORS = new Set(["bad-image", "no-subject", "not-installed"]);

/* ---------------------------------------------------------------- worker */

let worker = null, nextId = 0, idle = null;
const waiting = new Map();

function stop() {
  worker?.terminate();
  worker = null;
}

function settle(id, action) {
  const request = waiting.get(id);
  if (!request) return;
  waiting.delete(id);
  action(request);
  if (!waiting.size) idle = setTimeout(stop, IDLE_MS);
}

function start() {
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => settle(data.id, ({ resolve, reject }) => {
    if (data.result) return resolve(data.result);
    console.warn("detourage |", data.error, data.detail);
    reject(fail(ERRORS.has(data.error) ? data.error : "internal"));
  });
  worker.onerror = event => {
    console.error("detourage |", event.message);
    stop();
    for (const id of [...waiting.keys()]) settle(id, ({ reject }) => reject(fail("internal")));
  };
}

function process(image) {
  clearTimeout(idle);
  if (!worker) start();
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, image });
  });
}

/* -------------------------------------------------------------- détourage */

// Images fixes seulement : pas de SVG ni de vidéo.
export function canCut(src) {
  try { return /\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(decodeURIComponent(new URL(src, window.location.href).pathname)); }
  catch { return false; }
}

export async function cutout(src, name = "image") {
  if (!canCut(src)) throw fail("bad-image");
  if (!await ensureInstalled()) throw fail("not-installed");
  let image;
  try {
    const response = await fetch(new URL(src, window.location.href));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    image = await response.blob();
  } catch (error) {
    console.warn("detourage |", error);
    throw fail("fetch");
  }
  const result = await process(image);
  return new File([result], `${name}.${result.type === "image/webp" ? "webp" : "png"}`, { type: result.type });
}
