/** The one switch between the three ways of working with a document: "Write" (the rendered text, edited in place), "Source" (its Markdown) and "Split" (the source beside the preview). Exactly one is on; a document that cannot be shown in the chosen one is shown in the nearest it has, and the choice stays for the others. */
import { $ } from "./dom";
import { documentState } from "../documents/document-state";
import { documentMode } from "../documents/document-stats";
import { langText } from "../i18n/language";
import { isMarkdownPath } from "../filesystem/path-utils";
import { sideModeActive } from "../terminal/terminal-side-mode";
import { groupsState } from "../documents/groups-state";

/** "read": the finished text alone, on the whole width, without the editor. */
export type ViewMode = "write" | "source" | "split" | "read";

const KEY = "typenova.viewMode";
const BUTTONS: readonly { id: string; mode: ViewMode }[] = [{ id: "modeWrite", mode: "write" }, { id: "modeSource", mode: "source" }, { id: "modeSplit", mode: "split" }, { id: "modeRead", mode: "read" }];

/** The choice of the last session; earlier versions kept two switches (Writer and Preview). */
function readMode(): ViewMode {
  const stored = localStorage.getItem(KEY);
  if (stored === "write" || stored === "source" || stored === "split" || stored === "read") return stored;
  if (localStorage.getItem("typenova.writer") === "true") return "write";
  const preview = localStorage.getItem("typenova.previewVisible");
  return preview === null ? "write" : preview === "true" ? "split" : "source";
}

let chosen = readMode();
/** A Jupyter notebook has a choice of its own: it opens as a notebook (cells and their outputs) until its source is asked for. */
export const isNotebookPath = (name: string): boolean => /\.ipynb$/i.test(name);
const NOTEBOOK_KEY = "typenova.viewMode.notebook";
let notebookChosen: ViewMode = ((stored: string | null) => (stored === "source" || stored === "split" || stored === "read" ? stored : "write"))(localStorage.getItem(NOTEBOOK_KEY));
/** The mode "Source" or "Split" that was used last: the shortcut of "Write" goes back to it. */
let sourceMode: ViewMode = chosen === "write" ? "source" : chosen;

const documentName = (): string => documentState.currentPath || documentState.untitledLabel;

/** With several editor groups each group shows its source or its page by its own switch (`group-page.ts`), so there is no preview beside them. */
const severalGroups = (): boolean => groupsState.groups.length > 1;

function canShow(mode: ViewMode, name: string): boolean {
  if (mode === "source") return true;
  if ((mode === "split" || mode === "read") && severalGroups()) return false;
  return mode === "write" ? isMarkdownPath(name) || isNotebookPath(name) : documentMode(name) !== "plain";
}

/** How a document is shown: a table or a page cannot be written in, so it is shown beside its source; a program has its source only. */
export function modeOf(name: string): ViewMode {
  if (isNotebookPath(name)) return canShow(notebookChosen, name) ? notebookChosen : "write";
  if (canShow(chosen, name)) return chosen;
  return canShow("split", name) ? "split" : "source";
}

/** The document is edited as rendered text (the editor of each document asks for its own). */
export const writesIn = (name: string): boolean => modeOf(name) === "write" && isMarkdownPath(name);

/** The document is shown as a notebook of cells (`src/notebook`). */
export const showsNotebook = (name: string): boolean => isNotebookPath(name) && modeOf(name) === "write";

/** The preview is on screen: in the split mode, and beside the terminals when they have the left half of the window. */
export const previewWanted = (): boolean => sideModeActive() || modeOf(documentName()) === "split" || readsOnly();

/** The document is shown as the finished text alone (the mode "Read"): the editor is out of sight. */
export const readsOnly = (): boolean => !sideModeActive() && modeOf(documentName()) === "read";

const changed: (() => void)[] = [];
/** Calls `listener` after the mode was changed (not when another document is shown). */
export function onViewModeChanged(listener: () => void): void { changed.push(listener); }

export function setViewMode(mode: ViewMode): void {
  if (!canShow(mode, documentName())) return;
  if (isNotebookPath(documentName())) {
    notebookChosen = mode;
    localStorage.setItem(NOTEBOOK_KEY, mode);
    for (const listener of changed) listener();
    syncModeSwitch();
    return;
  }
  chosen = mode;
  if (mode !== "write") sourceMode = mode;
  localStorage.setItem(KEY, mode);
  for (const listener of changed) listener();
  syncModeSwitch();
}

/** Ctrl+/: from the written text to its source and back. */
export const toggleWriting = (): void => setViewMode(modeOf(documentName()) === "write" ? sourceMode : "write");

const TEXTS: Record<ViewMode, { label: () => string; tooltip: () => string; unavailable: () => string }> = {
  write: {
    label: () => langText("Pisanie", "Write"),
    tooltip: () => langText("Pisz w gotowym wyglądzie (Ctrl+/)", "Write in the finished look (Ctrl+/)"),
    unavailable: () => langText("Pisanie działa w dokumentach Markdown", "Writing works in Markdown documents"),
  },
  source: {
    label: () => langText("Źródło", "Source"),
    tooltip: () => langText("Pokaż sam zapis dokumentu", "Show the source of the document only"),
    unavailable: () => "",
  },
  split: {
    label: () => langText("Podział", "Split"),
    tooltip: () => langText("Źródło po lewej, podgląd po prawej", "The source on the left, the preview on the right"),
    unavailable: () => severalGroups()
      ? langText("Przy kilku grupach edytora każda ma własny przycisk podglądu", "With several editor groups each has its own preview button")
      : langText("Ten rodzaj pliku nie ma podglądu", "This kind of file has no preview"),
  },
  read: {
    label: () => langText("Podgląd", "Read"),
    tooltip: () => langText("Tylko gotowy tekst, bez edytora", "Only the finished text, without the editor"),
    unavailable: () => severalGroups()
      ? langText("Przy kilku grupach edytora każda ma własny przycisk podglądu", "With several editor groups each has its own preview button")
      : langText("Ten rodzaj pliku nie ma podglądu", "This kind of file has no preview"),
  },
};

/** Draws the switch for the document in use. */
export function syncModeSwitch(): void {
  const name = documentName(), shown = modeOf(name), empty = document.body.classList.contains("no-document");
  $("modeSwitch").setAttribute("aria-label", langText("Sposób pracy z dokumentem", "How the document is shown"));
  $("modeSwitch").hidden = empty;
  document.body.classList.toggle("writer-mode", shown === "write" && !empty && !isNotebookPath(name));
  document.body.classList.toggle("notebook-mode", shown === "write" && !empty && isNotebookPath(name));
  const reading = shown === "read" && !empty && !sideModeActive();
  document.body.classList.toggle("reading-mode", reading);
  // The editor is out of sight: it takes no keys, and the keyboard goes to the text that is read.
  const editor = $("editorPane");
  if (reading && editor.contains(document.activeElement)) { const text = $("preview"); if (!text.hasAttribute("tabindex")) text.tabIndex = -1; text.focus({ preventScroll: true }); }
  editor.inert = reading;
  for (const { id, mode } of BUTTONS) {
    const button = $<HTMLButtonElement>(id), text = TEXTS[mode], available = canShow(mode, name);
    // Not `disabled`: such a button would not say why it cannot be used.
    button.setAttribute("aria-disabled", String(!available));
    button.setAttribute("aria-pressed", String(mode === shown && !document.body.classList.contains("page-mode")));
    button.dataset.tooltip = available ? (mode === "write" && isNotebookPath(name) ? langText("Notatnik: komórki z kodem i ich wyniki", "Notebook: cells of code and their outputs") : text.tooltip()) : text.unavailable();
    button.setAttribute("aria-label", available ? text.label() : `${text.label()}: ${text.unavailable()}`);
  }
}

export function initViewMode(): void {
  for (const { id, mode } of BUTTONS) $(id).addEventListener("click", () => setViewMode(mode));
  document.addEventListener("typenova:language-changed", syncModeSwitch);
  syncModeSwitch();
}
