// Installation en un clic : une question à l'activation du module, puis le téléchargement du modèle.

import { ID, L, fail } from "./common.js";
import { hasModel, downloadModel } from "./model.js";

let installed = false, running = null;

// Vrai si le modèle est prêt. Sinon, propose de le télécharger ; une seule fenêtre pour plusieurs demandes.
export async function ensureInstalled() {
  if (installed) return true;
  return running ??= install().finally(() => { running = null; });
}

async function install() {
  try { if (await hasModel()) return installed = true; }
  catch (error) {
    console.error(`${ID} |`, error);
    throw fail("storage");
  }
  const yes = await foundry.applications.api.DialogV2.confirm({
    window: { title: L("Install.Title"), icon: "fa-solid fa-scissors" },
    content: `<p>${L("Install.Question")}</p><p class="hint">${L("Install.Hint")}</p>`,
    yes: { label: L("Install.Yes"), icon: "fa-solid fa-download", default: true },
    no: { label: L("Install.No") },
    rejectClose: false
  });
  await game.settings.set(ID, "declined", !yes);
  if (!yes) return false;

  const bar = ui.notifications.info(L("Install.Progress"), { progress: true });
  let shown = 0;
  try {
    await downloadModel(pct => {
      if (pct - shown < 0.01) return;
      shown = pct;
      bar.update({ pct: Math.min(pct, 0.99) });
    });
  } catch (error) {
    console.error(`${ID} |`, error);
    bar.remove();
    throw fail(error?.name === "QuotaExceededError" ? "storage" : "download");
  }
  bar.update({ pct: 1, message: L("Install.Done") });
  return installed = true;
}

// À l'ouverture du monde : la question n'est posée qu'au MJ, et plus après un refus (les ciseaux la reposent).
export async function offer() {
  if (!game.user.isGM || game.settings.get(ID, "declined")) return;
  try { await ensureInstalled(); }
  catch (error) { ui.notifications.error(error.message); }
}
