import { ID } from "./common.js";
import { canCut, cutout } from "./cutout.js";
import { offer } from "./install.js";
import "./sheet.js";

Hooks.once("init", () => {
  game.settings.register(ID, "declined", { scope: "client", config: false, type: Boolean, default: false });
  game.modules.get(ID).api = { canCut, cutout };
});

Hooks.once("ready", offer);
