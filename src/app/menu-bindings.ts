/** The menu under the name of the program, the windows it opens, and the parts of the status bar that have no module of their own. */
import { $ } from "./dom";
import { openSettings } from "./settings-nav";
import { openDocument } from "../documents/file-actions";
import { showVersionHistory } from "../documents/recovery";
import { saveDocumentAs } from "../documents/save-document";
import { createNewTab } from "../documents/tabs";
import { langText } from "../i18n/language";
import { toggleFocus } from "../layout/focus-mode";
import { exportHtml, printDocument } from "../preview/export-print";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";
import { installPopMenu } from "../ui/pop-menu";

const DETAILS_KEY = "typenova.statusDetails";

const on = (id: string, run: () => void): void => $(id).addEventListener("click", run);
const dialog = (id: string): HTMLDialogElement => $<HTMLDialogElement>(id);

/** A window with a list of commands closes before the one that was chosen runs. */
function commandList(id: string): void {
  dialog(id).addEventListener("click", event => { if (event.target instanceof Element && event.target.closest(".dialog-rows button")) dialog(id).close(); }, true);
}

function labels(): void {
  const menu = langText("Menu programu", "Program menu");
  $("appMenuButton").dataset.tooltip = menu;
  $("appMenuButton").setAttribute("aria-label", `TypeNova: ${menu}`);
  $("appMenu").setAttribute("aria-label", menu);
  const tab = langText("Nowy dokument (Ctrl+N)", "New document (Ctrl+N)");
  $("newTabButton").dataset.tooltip = tab;
  $("newTabButton").setAttribute("aria-label", tab);
}

export function initMenuBindings(): void {
  installPopMenu($("appMenuButton"), $("appMenu"));
  on("menuNew", () => createNewTab("# " + langText("Nowy dokument", "New document") + "\n\n", langText("Nowy dokument.md", "Untitled.md")));
  on("newTabButton", () => $("menuNew").click());
  on("menuOpen", () => void openDocument());
  on("menuSaveAs", () => void saveDocumentAs());
  on("menuSlides", () => void import("../preview/slides").then(module => module.startSlides()));
  on("menuExport", () => dialog("exportDialog").showModal());
  on("menuHistory", () => void showVersionHistory());
  on("menuFocus", toggleFocus);
  on("menuSettingsOpen", () => openSettings());
  on("menuHelp", () => dialog("helpHubDialog").showModal());
  on("menuExportHtml", () => void exportHtml());
  on("menuPrint", () => void printDocument());
  for (const name of ["history", "export", "helpHub"]) on(`${name}Close`, () => dialog(`${name}Dialog`).close());
  commandList("exportDialog");
  commandList("helpHubDialog");
  labels();
  document.addEventListener("typenova:language-changed", labels);
}

/** The status bar shows the place and the number of words; the rest (encoding, line ends, kind of file, spelling) comes with a click on them, and stays until the next one. */
export function initStatusDetails(): void {
  let shown = readPreferenceFlag(DETAILS_KEY, false);
  const sync = (): void => {
    $("statusDetails").hidden = !shown;
    const label = shown ? langText("Ukryj szczegóły dokumentu", "Hide the details of the document") : langText("Pokaż kodowanie, końce wierszy, język i pisownię", "Show the encoding, line ends, language and spelling");
    for (const id of ["cursorStatus", "wordCount"]) {
      $(id).setAttribute("aria-expanded", String(shown));
      $(id).dataset.tooltip = label;
    }
  };
  for (const id of ["cursorStatus", "wordCount"]) on(id, () => { shown = !shown; writePreferenceFlag(DETAILS_KEY, shown); sync(); });
  document.addEventListener("typenova:language-changed", sync);
  sync();
}
