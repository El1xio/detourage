import { ID, canCut, cutout } from "./cutout.js";
import "./sheet.js";

Hooks.once("init", () => {
  game.settings.register(ID, "url", {
    name: "DETOURAGE.Settings.Url.Name",
    hint: "DETOURAGE.Settings.Url.Hint",
    scope: "client", config: true, type: String, default: "http://127.0.0.1:30111"
  });
  game.modules.get(ID).api = { canCut, cutout };
});
