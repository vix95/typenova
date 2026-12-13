/** Opening files in tabs, and the recent files. Saving is in `save-document.ts`. */
import { basename } from "../filesystem/path-utils";
import { writeRecoverySnapshot as recoveryWrite } from "./recovery-store";
import { open } from "@tauri-apps/plugin-dialog";
import { BinaryFileError, loadTextFile } from "../filesystem/text-io";
import type { TextFormat } from "../filesystem/text-codec";
import { readPreferenceJson, isStringArray } from "../settings/storage";
import { $ } from "../app/dom";
import { previousSidebarTab, setSidebarTab } from "../app/sidebar";
import { updateDirtyUi } from "./dirty-state";
import { documentState, type DocumentTab } from "./document-state";
import { focusedGroup } from "./groups-state";
import { tabForPath } from "./open-documents";
import { previewTabInUse } from "./preview-tab";
import { updateStats } from "./document-stats";
import { createEditorState, keepTab, removeTabWithoutPrompt, switchToTab } from "./tabs";
import { view } from "../editor/editor-view";
import { graphPreviewOwnsPreview } from "../graph-ui/preview-host";
import { langText } from "../i18n/language";
import { schedulePreview, syncPreviewForActiveDocument } from "../preview/preview-scheduler";
import { isFilesystemScopeError } from "../project/project-tree-ops";
import { appAlert } from "../ui/dialogs";
import { showToast } from "../ui/toast";
import { openLargeDataFile } from "../data/data-open";

export function markProjectTreeSelection(path: string | null) {
  const selected = path ? path.replace(/\\/g, "/").toLowerCase() : "";
  document.querySelectorAll<HTMLButtonElement>("#projectFiles .tree-file[data-file-path]").forEach(row => row.classList.toggle("active", !!selected && (row.dataset.filePath || "").replace(/\\/g, "/").toLowerCase() === selected));
}
/** Adds a tab for a file and shows it; with `replacePreview` in the place of the preview tab of the group in use, if there is one. */
function addFileTab(tab: DocumentTab, replacePreview: boolean): void {
  const replaced = replacePreview ? previewTabInUse() : undefined;
  const ids = replaced ? focusedGroup().tabIds : null;
  documentState.tabs.push(tab);
  if (replaced && ids) ids.splice(ids.indexOf(replaced.id) + 1, 0, tab.id);
  switchToTab(tab.id);
  if (replaced) removeTabWithoutPrompt(replaced.id);
}

/** Shows a file in a tab: the one that has it already (its unsaved text is kept), else a new one. With `preview` the new tab is only for looking at the file (see `preview-tab.ts`); without it an existing preview tab of the file becomes an ordinary one. */
export function openTextInTab(path: string, text: string, format?: TextFormat, { preview = false, replacePreview = preview }: { preview?: boolean; replacePreview?: boolean } = {}): void {
  if (graphPreviewOwnsPreview && document.body.classList.contains("graph-mode")) setSidebarTab(previousSidebarTab);
  const existing = tabForPath(path);
  if (existing) switchToTab(existing.id);
  else addFileTab({ id: `tab-${documentState.tabSequence++}`, path, label: basename(path), state: createEditorState(text), savedText: text, dirty: false, format, preview }, replacePreview);
  if (!preview) keepTab(documentState.activeTabId);
  markProjectTreeSelection(path);
  rememberRecentFile(path);
  updateDirtyUi();
  updateStats();
  syncPreviewForActiveDocument();
  if (!documentState.dirty) void recoveryWrite({ text: "", path, updated: Date.now() }).catch(() => { });
  localStorage.removeItem("typenova.recoveryHandled");
  $("statusText").textContent = `${langText("Otwarto", "Opened")}: ${basename(path)}`;
  schedulePreview();
  view.focus();
}
/** The message for a file that could not be opened as text. */
export function openErrorText(error: unknown): string {
  if (error instanceof BinaryFileError) return langText("Ten plik nie jest tekstowy (wygląda na binarny), więc nie można go otworzyć w edytorze.", "This file is not text (it looks binary), so it cannot be opened in the editor.");
  return `${langText("Nie udało się otworzyć pliku", "Could not open file")}:\n${String(error)}`;
}

export async function openDocument() {
  try {
    // No extension filter: this is a text editor and must open code/text files too.
    const chosen = await open({ multiple: false });
    if (typeof chosen !== "string") return;
    if (await openLargeDataFile(chosen)) return;
    const loaded = await loadTextFile(chosen);
    openTextInTab(chosen, loaded.text, loaded);
  } catch (error) { await appAlert(openErrorText(error)); }
}
export function recentFiles(): string[] { return readPreferenceJson("typenova.recentFiles", isStringArray, []).slice(0, 8); }
export function renderRecentFiles() { const root = $("recentFiles"); if (!root) return; root.replaceChildren(); const title = document.createElement("span"); title.className = "recent-files-title"; title.textContent = langText("Ostatnie pliki", "Recent files"); root.append(title); const paths = recentFiles(); if (!paths.length) { const empty = document.createElement("span"); empty.className = "recent-empty"; empty.textContent = langText("Brak ostatnich plików", "No recent files"); root.append(empty); return; } for (const path of paths) { const b = document.createElement("button"); b.type = "button"; b.className = "recent-file-button"; b.textContent = basename(path); b.title = path; b.addEventListener("click", () => void openRecentFile(path)); root.append(b); } }
export function rememberRecentFile(path: string) { const paths = [path, ...recentFiles().filter(x => x !== path)].slice(0, 8); localStorage.setItem("typenova.recentFiles", JSON.stringify(paths)); renderRecentFiles(); }
async function openRecentFile(path: string) { try { const existing = documentState.tabs.find(tab => tab.path && tab.path.replace(/\\/g, "/").toLowerCase() === path.replace(/\\/g, "/").toLowerCase()); if (existing) { switchToTab(existing.id); return; } const loaded = await loadTextFile(path); openTextInTab(path, loaded.text, loaded); } catch (error) { if (isFilesystemScopeError(error)) { showToast(langText("Dostęp do tego pliku wygasł. Otwórz go ponownie przez wybór pliku lub folderu projektu.", "Access to this file has expired. Reopen it using the file picker or project folder picker.")); return; } const paths = recentFiles().filter(x => x !== path); localStorage.setItem("typenova.recentFiles", JSON.stringify(paths)); renderRecentFiles(); showToast(`${langText("Nie można otworzyć pliku. Mógł zostać przeniesiony lub usunięty", "Could not open file. It may have been moved or deleted")}: ${String(error)}`); } }
