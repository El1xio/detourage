// Détourage d'une image, hors de la page pour ne pas figer Foundry.
// Reçoit { id, image: Blob } et répond { id, result: Blob } ou { id, error, detail }.

import * as ort from "../vendor/ort.webgpu.bundle.min.mjs";
import { readModel } from "./model.js";
import { estimateForeground } from "./foreground.js";

ort.env.wasm.wasmPaths = { wasm: new URL("../vendor/ort-wasm-simd-threaded.asyncify.wasm", import.meta.url).href };
ort.env.logLevel = "error";

const SIDE = 1024;                     // taille d'entrée du modèle
const MAX_SIDE = 4096;                 // au-delà, l'image est réduite (mémoire)
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
const ALPHA_MIN = 20;                  // en dessous, un pixel compte comme vide pour le rognage
const MARGIN = 2;

const fail = (code, cause) => Object.assign(new Error(code, { cause }), { code });

/* ---------------------------------------------------------------- modèle */

let session = null, backend = null;

// Certains serveurs annoncent « Content-Encoding: gzip » pour un .gz : le navigateur l'a alors déjà décompressé.
async function unzip(blob) {
  const [a, b] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (a === 0x1f && b === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
  return new Uint8Array(await blob.arrayBuffer());
}

async function load(kind) {
  const blob = await readModel();
  if (!blob) throw fail("not-installed");
  // Le graphe livré avec le module est celui du modèle officiel, simplifié (mêmes résultats) : l'original demande plus de
  // tampons que ce que permettent les cartes graphiques. Les poids sont lus dans le fichier officiel téléchargé.
  const graph = await fetch(new URL("../vendor/birefnet-lite-graph.onnx.gz", import.meta.url));
  if (!graph.ok) throw new Error(`Graphe : HTTP ${graph.status}`);
  session = await ort.InferenceSession.create(await unzip(await graph.blob()), {
    executionProviders: [kind], logSeverityLevel: 3,
    externalData: [{ path: "weights", data: new Uint8Array(await blob.arrayBuffer()) }]
  });
  backend = kind;
}

async function infer(input) {
  const run = async () => {
    const output = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, SIDE, SIDE]) });
    const tensor = output[session.outputNames[0]];
    const data = Float32Array.from(await tensor.getData());
    tensor.dispose();
    if (!Number.isFinite(data[0]) || !Number.isFinite(data[data.length >> 1])) throw new Error("Résultat invalide");
    return data;
  };
  if (backend !== "wasm" && await navigator.gpu?.requestAdapter().catch(() => null)) {
    try {
      if (!session) await load("webgpu");
      return await run();
    } catch (error) {
      if (error.code) throw error;
      console.warn("detourage | carte graphique inutilisable, calcul par le processeur", error);
      await session?.release().catch(() => {});
      session = null;
    }
  }
  if (backend !== "wasm" || !session) await load("wasm");
  return run();
}

/* ---------------------------------------------------------------- image */

function context(width, height) {
  const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

async function mask(flat, width, height) {
  const small = context(SIDE, SIDE);
  small.drawImage(flat, 0, 0, SIDE, SIDE);
  const pixels = small.getImageData(0, 0, SIDE, SIDE).data, count = SIDE * SIDE;
  const input = new Float32Array(3 * count);
  for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) input[c * count + i] = (pixels[4 * i + c] / 255 - MEAN[c]) / STD[c];

  const output = (await infer(input)).map(v => 1 / (1 + Math.exp(-v)));
  let min = Infinity, max = -Infinity;
  for (const v of output) { if (v < min) min = v; if (v > max) max = v; }
  const gray = small.createImageData(SIDE, SIDE);
  for (let i = 0; i < count; i++) {
    gray.data[4 * i] = 255 * (output[i] - min) / (max - min || 1);
    gray.data[4 * i + 3] = 255;
  }
  small.putImageData(gray, 0, 0);
  const full = context(width, height);
  full.drawImage(small.canvas, 0, 0, width, height);
  return full.getImageData(0, 0, width, height).data;   // le masque est dans le canal rouge
}

async function cutout(blob) {
  let bitmap;
  try { bitmap = await createImageBitmap(blob); }
  catch (error) { throw fail("bad-image", error); }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));

  // La transparence d'origine est mise de côté, puis remise à la fin : le modèle voit l'image sur fond blanc.
  const ctx = context(width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const source = ctx.getImageData(0, 0, width, height).data;
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  const image = ctx.getImageData(0, 0, width, height), pixels = image.data;

  const matte = await mask(ctx.canvas, width, height);
  const alpha = new Float32Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = matte[4 * i] / 255;
  estimateForeground(pixels, alpha, width, height);

  let left = width, top = height, right = -1, bottom = -1, solid = 0;
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
    const a = pixels[4 * i + 3] = Math.min(matte[4 * i], source[4 * i + 3]);
    if (a <= ALPHA_MIN) continue;
    solid++;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    bottom = y;
  }
  if (solid < 0.005 * width * height) throw fail("no-subject");
  left = Math.max(0, left - MARGIN); top = Math.max(0, top - MARGIN);
  right = Math.min(width, right + 1 + MARGIN); bottom = Math.min(height, bottom + 1 + MARGIN);
  const out = context(right - left, bottom - top);
  out.putImageData(image, -left, -top);
  return out.canvas.convertToBlob({ type: "image/webp", quality: 0.92 });   // PNG si le navigateur ne sait pas écrire le WebP
}

let queue = Promise.resolve();   // une image à la fois
self.onmessage = ({ data: { id, image } }) => {
  queue = queue.then(async () => {
    try { self.postMessage({ id, result: await cutout(image), backend }); }
    catch (error) { self.postMessage({ id, error: error.code ?? "internal", detail: String(error.cause ?? error) }); }
  });
};
