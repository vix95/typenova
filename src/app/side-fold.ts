/** The bar over the pages of the sidebar (Start, Tasks, Code…): it folds them down out of sight to give the files the room, and back; remembered. */
import { $ } from "./dom";
import { langText } from "../i18n/language";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";

const KEY = "typenova.sidebar.footFolded";

function draw(): void {
  const folded = readPreferenceFlag(KEY, false), button = $("sideFootFold");
  $("sideFootRows").hidden = folded;
  $("sideFoot").classList.toggle("is-folded", folded);
  button.setAttribute("aria-expanded", String(!folded));
  const words = folded ? langText("Pokaż strony: Start, Zadania, Kod…", "Show the pages: Start, Tasks, Code…") : langText("Zwiń strony w dół", "Fold the pages down");
  button.setAttribute("aria-label", words);
  button.dataset.tooltip = words;
}

export function installSideFold(): void {
  $("sideFootFold").addEventListener("click", () => { writePreferenceFlag(KEY, !readPreferenceFlag(KEY, false)); draw(); });
  document.addEventListener("typenova:language-changed", draw);
  draw();
}
