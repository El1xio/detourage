// Détourage : envoie une image au service local (rembg) et rend un fichier WebP transparent.
// Le module ne modifie aucune image : l'appelant décide quoi faire du nouveau fichier.
// API : game.modules.get("detourage").api.{ canCut(src), cutout(src, name) }

export const ID = "detourage";
const TIMEOUT_MS = 180000;   // le premier détourage attend le chargement du modèle
const ERRORS = new Set(["origin", "bad-image", "too-large", "no-subject", "internal"]);

export const fail = code => Object.assign(new Error(game.i18n.localize(`DETOURAGE.Error.${code}`)), { detourage: code });

/* ---------------------------------------------------- lancement du service */

// Le service se ferme seul une minute après le dernier détourage. Une page web ne peut pas lancer un programme :
// on passe par le lien « detourage: », que Windows associe à demarrer-detourage.vbs (voir installer-lancement.bat).
const LAUNCH_URL = "detourage:start";
const START_MS = 60000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function ping(base) {
  try { return (await fetch(`${base}/ping`, { signal: AbortSignal.timeout(3000) })).ok; }
  catch { return false; }
}

// Le service tourne mais refuse cette adresse de Foundry : sa réponse n'est pas lisible, on sait juste qu'il est là.
async function refused(base) {
  try { await fetch(`${base}/ping`, { mode: "no-cors", signal: AbortSignal.timeout(3000) }); return true; }
  catch { return false; }
}

function launch() {
  const frame = document.createElement("iframe");   // cadre caché : la page de Foundry n'est pas quittée
  frame.style.display = "none";
  frame.src = LAUNCH_URL;
  document.body.append(frame);
  setTimeout(() => frame.remove(), START_MS);
}

let starting = null;   // un seul lancement pour plusieurs détourages demandés en même temps
function ensureService(base) {
  return starting ??= startService(base).finally(() => { starting = null; });
}

async function startService(base) {
  if (await ping(base)) return;
  if (await refused(base)) {
    if (await ping(base)) return;   // il finissait de démarrer
    throw fail("origin");
  }
  launch();
  const end = Date.now() + START_MS;
  while (Date.now() < end) {
    await sleep(500);
    if (await ping(base)) return;
  }
  throw fail("offline");
}

/* -------------------------------------------------------------- détourage */

// Images fixes seulement : pas de SVG ni de vidéo.
export function canCut(src) {
  try { return /\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(decodeURIComponent(new URL(src, window.location.href).pathname)); }
  catch { return false; }
}

export async function cutout(src, name = "image") {
  if (!canCut(src)) throw fail("bad-image");
  const base = String(game.settings.get(ID, "url")).trim().replace(/\/+$/, "");
  await ensureService(base);   // en premier : le lien de lancement doit suivre le clic de près
  let blob;
  try {
    const response = await fetch(new URL(src, window.location.href));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    blob = await response.blob();
  } catch (error) {
    console.warn(`${ID} |`, error);
    throw fail("fetch");
  }

  const post = () => fetch(`${base}/cutout`, { method: "POST", body: blob, signal: AbortSignal.timeout(TIMEOUT_MS) });
  let response, result;
  try {
    try { response = await post(); }
    catch (error) {
      // Le service a pu se fermer juste avant l'envoi : on le relance une fois.
      if (error?.name === "TimeoutError" || await ping(base)) throw error;
      await ensureService(base);
      response = await post();
    }
    if (response.ok) result = await response.blob();
  } catch (error) {
    console.warn(`${ID} |`, error);
    throw error?.detourage ? error : fail(error?.name === "TimeoutError" ? "timeout" : "offline");
  }
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    throw fail(ERRORS.has(error) ? error : "internal");
  }
  return new File([result], `${name}.webp`, { type: "image/webp" });
}
