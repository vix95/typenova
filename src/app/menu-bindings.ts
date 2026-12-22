/** The menu under the name of the program, the windows it opens, and the parts of the status bar that have no module of their own. */
import { $ } from "./dom";
import { openSettings } from "./settings-nav";
import { documentState } from "../documents/document-state";
import { openDocument } from "../documents/file-actions";
import { installVersionHistory, showVersionHistory } from "../documents/version-history";
import { saveDocumentAs } from "../documents/save-document";
import { createNewTab } from "../documents/tabs";
import { isMarkdownPath } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { toggleFocus } from "../layout/focus-mode";
import { exportDocx, exportHtml, printDocument } from "../preview/export-print";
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

/** The button of the status bar that shows the document as slides: there only while a Markdown document is open. */
function bindSlidesButton(): void {
  const button = $("slidesStart");
  const draw = (): void => {
    const label = langText("Pokaż jako slajdy (F5)", "Show as slides (F5)");
    button.hidden = document.body.classList.contains("no-document") || !isMarkdownPath(documentState.currentPath ?? documentState.untitledLabel);
    button.setAttribute("aria-label", label);
    button.dataset.tooltip = label;
  };
  // The caret stays in the text: the show begins with its slide.
  button.addEventListener("mousedown", event => event.preventDefault());
  button.addEventListener("click", () => $("menuSlides").click());
  for (const event of ["typenova:document-shown", "typenova:tabs-rendered", "typenova:language-changed"]) document.addEventListener(event, draw);
  draw();
}

export function initMenuBindings(): void {
  installPopMenu($("appMenuButton"), $("appMenu"));
  on("menuNew", () => createNewTab("# " + langText("Nowy dokument", "New document") + "\n\n", langText("Nowy dokument.md", "Untitled.md")));
  on("newTabButton", () => $("menuNew").click());
  on("menuOpen", () => void openDocument());
  on("menuSaveAs", () => void saveDocumentAs());
  on("menuSlides", () => void import("../preview/slides").then(module => module.startSlides()));
  bindSlidesButton();
  installVersionHistory();
  on("menuExport", () => dialog("exportDialog").showModal());
  on("menuHistory", () => void showVersionHistory());
  on("menuFocus", toggleFocus);
  on("menuSettingsOpen", () => openSettings());
  on("menuHelp", () => dialog("helpHubDialog").showModal());
  on("menuExportHtml", () => void exportHtml());
  on("menuExportDocx", () => void exportDocx());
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
