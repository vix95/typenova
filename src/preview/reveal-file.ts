/** The button of the Preview heading that shows the file of the open document in the file explorer of the system. */
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";

function sync(): void {
  const button = $<HTMLButtonElement>("previewRevealButton");
  // A document that was never saved has no file to show.
  button.disabled = !documentState.currentPath;
  const label = langText("Pokaż plik w eksploratorze", "Show the file in the file explorer");
  button.dataset.tooltip = label;
  button.setAttribute("aria-label", label);
}

export function installRevealFile(): void {
  $("previewRevealButton").addEventListener("click", () => {
    const path = documentState.currentPath;
    if (path) void revealItemInDir(path).catch(() => showToast(langText("Nie można pokazać tego pliku w eksploratorze.", "That file could not be shown in the file explorer.")));
  });
  for (const event of ["typenova:document-shown", "typenova:tabs-rendered", "typenova:language-changed"]) document.addEventListener(event, sync);
  sync();
}
