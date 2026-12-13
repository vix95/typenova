/**
 * The window without a document: the last tab was closed, and instead of a new Untitled.md a short offer of what to do next is shown.
 * The editor still needs a document to work on, so an empty one that is not shown as a tab (`placeholder`) stands in for it. It goes away as soon as
 * a document is opened, and becomes an ordinary Untitled.md when something puts text into it (a command, a recovered text).
 */
import { $ } from "../app/dom";
import { isDetachedWindow } from "../app/detached-window";
import { showPage, shownPage } from "../app/pages";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";
import { documentState } from "./document-state";

const STORAGE_KEY = "typenova.emptyWorkspace";

/** Whether the window was left without a document, so that the next start shows none either. */
export const leftWithoutDocument = (): boolean => readPreferenceFlag(STORAGE_KEY, false);

export const hasNoDocument = (): boolean => documentState.tabs.find(tab => tab.id === documentState.activeTabId)?.placeholder === true;

/** The stand-in goes when there is another document, and is a document itself once it holds something. Called before the tabs are drawn. */
export function settlePlaceholder(): void {
  for (const tab of documentState.tabs) if (tab.placeholder && (tab.dirty || tab.path || tab.state.doc.length)) tab.placeholder = false;
  if (documentState.tabs.length > 1) documentState.tabs = documentState.tabs.filter(tab => !tab.placeholder || tab.id === documentState.activeTabId);
}

/** Shows or hides the offer. Returns whether that changed (the preview then has to follow). */
export function applyEmptyWorkspace(): boolean {
  const empty = hasNoDocument(), changed = document.body.classList.contains("no-document") !== empty;
  document.body.classList.toggle("no-document", empty);
  $("emptyWorkspace").hidden = !empty;
  // No file is in use any more, so none is marked in the project tree.
  if (empty && changed) for (const row of document.querySelectorAll("#projectFiles .tree-entry.active")) row.classList.remove("active");
  if (documentState.startupSessionReady && !isDetachedWindow) writePreferenceFlag(STORAGE_KEY, empty);
  // The start page offers the way on: the notes used most, the search, the tasks. When it is closed, the short offer is under it.
  if (empty && changed) showPage("start");
  else if (changed && shownPage() === "start") showPage(null);
  return changed;
}

export function installEmptyWorkspace(): void {
  for (const [id, menuItem] of [["emptyNew", "menuNew"], ["emptyOpen", "menuOpen"], ["emptyFolder", "openProject"]]) $(id).addEventListener("click", () => $(menuItem).click());
  document.addEventListener("typenova:language-changed", () => { applyEmptyWorkspace(); });
}
