// Icône en haut des fiches de personnage, seulement dans les mondes sans la galerie (Cyberpunk Alt Gallery), qui a
// déjà son bouton. Un clic détoure le portrait, un autre remet l'original : les deux fichiers sont conservés.
// Réservé au MJ : le service de détourage tourne sur son ordinateur.

import { ID, canCut, cutout, fail } from "./cutout.js";

const GALLERY = "cyberpunk-alt-gallery";
const FOLDER = "detourages";
const CLASS = "detourage-sheet";
const L = (key, data) => (data ? game.i18n.format(`DETOURAGE.${key}`, data) : game.i18n.localize(`DETOURAGE.${key}`));
const busy = new Set();

const hasGallery = () => !!game.modules.get(GALLERY)?.active;

function sheetActor(app) {
  const actor = app.actor ?? app.document;
  if (!game.user.isGM || hasGallery() || actor?.documentName !== "Actor" || actor.pack) return null;
  return actor;
}

const saved = actor => actor.flags?.[ID] ?? {};
const isCut = actor => !!saved(actor).original && saved(actor).cutout === actor.img;

function look(actor) {
  if (busy.has(actor.uuid)) return { icon: "fa-solid fa-spinner fa-spin", tooltip: L("Sheet.Busy") };
  if (isCut(actor)) return { icon: "fa-solid fa-rotate-left", tooltip: L("Sheet.Restore") };
  return { icon: "fa-solid fa-scissors", tooltip: L("Sheet.Cut") };
}

/* ----------------------------------------------------------- détourage */

async function save(file) {
  const FilePicker = foundry.applications.apps.FilePicker.implementation;
  try { await FilePicker.browse("data", FOLDER); }
  catch { await FilePicker.createDirectory("data", FOLDER); }
  const response = await FilePicker.upload("data", FOLDER, file, {}, { notify: false });
  if (!response?.path) throw fail("save");
  return response.path;
}

// Change le portrait, et le token s'il montrait la même image.
async function setImage(actor, img, flags) {
  const previous = actor.img;
  const changes = { img };
  for (const [key, value] of Object.entries(flags ?? {})) changes[`flags.${ID}.${key}`] = value;
  const proto = actor.prototypeToken;
  if (!actor.isToken && !proto.randomImg && proto.texture.src === previous) changes["prototypeToken.texture.src"] = img;
  const token = actor.isToken && actor.token?.texture.src === previous ? actor.token : null;
  await actor.update(changes);
  if (token) await token.update({ "texture.src": img });
}

async function toggle(app, actor) {
  if (busy.has(actor.uuid)) return;
  busy.add(actor.uuid);
  sync(app, actor);
  try {
    const source = actor.img, known = saved(actor);
    if (isCut(actor)) await setImage(actor, known.original);
    else if (known.original === source && known.cutout) await setImage(actor, known.cutout);   // déjà détouré
    else {
      if (!canCut(source)) throw fail("bad-image");
      const slug = actor.name.normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 48) || "portrait";
      const path = await save(await cutout(source, `${slug}-${foundry.utils.randomID()}`));
      if (actor.img !== source) throw fail("changed");   // portrait changé pendant le calcul : on n'y touche pas
      await setImage(actor, path, { original: source, cutout: path });
      ui.notifications.info(L("Sheet.Done", { name: actor.name }));
    }
  } catch (error) {
    console.error(`${ID} |`, error);
    ui.notifications.error(error?.message || String(error));
  } finally {
    busy.delete(actor.uuid);
    sync(app, actor);
  }
}

/* --------------------------------------------------------------- icône */

function sync(app, actor) {
  const root = app.element instanceof HTMLElement ? app.element : app.element?.[0];
  const button = root?.querySelector(`.window-header .${CLASS}`);
  if (!button) return;
  const { icon, tooltip } = look(actor);
  // Fiches V2 : l'icône est sur le bouton lui-même. V1 : dans une balise <i>.
  const holder = button.querySelector("i");
  if (holder) holder.className = icon;
  else button.className = `header-control icon ${icon} ${CLASS}`;
  button.dataset.tooltip = tooltip;
  button.setAttribute("aria-label", tooltip);
}

Hooks.on("getActorSheetHeaderButtons", (app, buttons) => {
  const actor = sheetActor(app);
  if (!actor || buttons.some(b => b.class === CLASS)) return;
  const { icon, tooltip } = look(actor);
  buttons.unshift({ label: "", tooltip, class: CLASS, icon, onclick: () => toggle(app, actor) });
});

Hooks.on("renderActorSheet", app => {
  const actor = sheetActor(app);
  if (actor) sync(app, actor);
});

Hooks.on("renderActorSheetV2", app => {
  const actor = sheetActor(app);
  const header = app.element?.querySelector(":scope > .window-header");
  if (!actor || !header) return;
  if (!header.querySelector(`.${CLASS}`)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = CLASS;
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      toggle(app, actor);
    });
    const next = header.querySelector("[data-action=toggleControls], [data-action=close]");
    if (next) next.before(button);
    else header.append(button);
  }
  sync(app, actor);
});
