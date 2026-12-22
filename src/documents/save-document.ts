/**
 * Saving: by hand, under another name, and automatically. A save is about one document and one text, both taken when it starts (`SaveJob`): writing a file takes
 * a while and the person may go to another tab meanwhile, so nothing here may ask again "which document is in use" after the first wait.
 */
import type { Text } from "@codemirror/state";
import { save } from "@tauri-apps/plugin-dialog";
import { $ } from "../app/dom";
import { view } from "../editor/editor-view";
import { flushHeadingRename } from "../editor/heading-rename";
import { basename } from "../filesystem/path-utils";
import { countUnmappable, DEFAULT_FORMAT } from "../filesystem/text-codec";
import { saveTextFile } from "../filesystem/text-io";
import { langText } from "../i18n/language";
import { clearPreviewCache, schedulePreview, syncPreviewForActiveDocument } from "../preview/preview-scheduler";
import { appAlert, appConfirm } from "../ui/dialogs";
import { showToast } from "../ui/toast";
import { setClean, setDirty } from "./dirty-state";
import { documentState, type DocumentTab } from "./document-state";
import { updateStats } from "./document-stats";
import { hasNoDocument } from "./empty-workspace";
import { rememberRecentFile } from "./file-actions";
import { hasUnsavedChanges, isActiveTab, savedTextOf, textOfTab } from "./open-documents";
import { settlePreview } from "./preview-tab";
import { noteFileSaved } from "./project-index";
import { saveDocumentVersion as saveVersion } from "./recovery-store";
import { changedOnDisk, confirmOverwriteOfChangedFile } from "./save-conflict";
import { sameSessionPath } from "./session";
import { flushNotebooks } from "../notebook/notebook-host";
import { activeTab, configureLanguageForTab, persistOpenSession, removeTabWithoutPrompt, renderTabs, repairEditorTabMismatch } from "./tabs";

interface SaveJob { tab: DocumentTab; path: string; doc: Text }

type Written = "saved" | "cancelled" | "unmappable" | "changed";

/** The document in use as it is now, or null (with a message) when the tab and the editor turned out to show different documents: then nothing is written, as it would go into the wrong file. */
function documentToSave(): Omit<SaveJob, "path"> | null {
  if (hasNoDocument()) return null;
  flushHeadingRename();
  const repaired = repairEditorTabMismatch();
  if (repaired) {
    showToast(langText(`Karta i edytor pokazywały różne dokumenty. Karta została dopasowana do tekstu w edytorze („${repaired}”) i nic nie zapisano. Zapisz ponownie.`, `The tab and the editor showed different documents. The tab was matched to the text in the editor (“${repaired}”) and nothing was saved. Save again.`));
    return null;
  }
  const tab = activeTab();
  return tab ? { tab, doc: view.state.doc } : null;
}

/** Writes the text of a job in the encoding and line endings its document was opened with. With `ask`, questions are put to the person; without it the write is left undone instead. */
async function writeJob({ tab, path, doc }: SaveJob, ask: boolean): Promise<Written> {
  const text = doc.toString();
  let format = tab.format ?? DEFAULT_FORMAT;
  const lost = countUnmappable(text, format.encoding);
  if (lost) {
    if (!ask) return "unmappable";
    const question = langText(`${lost} znaków nie da się zapisać w kodowaniu ${format.encoding}. Zapisać plik jako UTF-8?`, `${lost} characters cannot be stored in the ${format.encoding} encoding. Save the file as UTF-8?`);
    if (!await appConfirm(question, { confirmLabel: langText("Zapisz jako UTF-8", "Save as UTF-8"), primaryAction: "cancel" })) return "cancelled";
    format = { ...format, encoding: "utf-8" };
    tab.format = format;
  }
  // The file may have been changed from outside since this document read it; saving would destroy that.
  if (sameSessionPath(path, tab.path) && await changedOnDisk(path, savedTextOf(tab))) {
    if (!ask) return "changed";
    if (!await confirmOverwriteOfChangedFile(basename(path))) return "cancelled";
  }
  const before = savedTextOf(tab);
  if (before && before !== text) void saveVersion(before, tab.path, !ask);
  await saveTextFile(path, text, format);
  noteFileSaved(path, text);
  document.dispatchEvent(new CustomEvent("typenova:file-saved", { detail: { path } }));
  return "saved";
}

/** The file now holds the text of the job: its document (which may not be the one in use any more) has that path and is clean, unless it was changed since. */
function noteSaved({ tab, path, doc }: SaveJob): void {
  rememberRecentFile(path);
  if (!documentState.tabs.includes(tab)) return;
  const pathChanged = tab.path !== path, changedSince = !textOfTab(tab).eq(doc);
  tab.path = path; tab.label = basename(path); tab.savedText = doc.toString(); tab.dirty = changedSince;
  settlePreview(tab);
  if (!isActiveTab(tab)) { renderTabs(); return; }
  documentState.currentPath = path; documentState.untitledLabel = tab.label; documentState.savedText = tab.savedText;
  if (changedSince) setDirty(); else setClean();
  updateStats();
  persistOpenSession();
  syncPreviewForActiveDocument();
  if (pathChanged) { clearPreviewCache(); void configureLanguageForTab(tab); schedulePreview(); }
}

/** Saves run one after another: a second one started during the first would take the file just written for a change from outside. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

async function saveByHand(job: SaveJob): Promise<void> {
  if (await inTurn(() => writeJob(job, true)) !== "saved") return;
  noteSaved(job);
  $("statusText").textContent = `${langText("Zapisano", "Saved")}: ${basename(job.path)}`;
}

/** Saves a document that the program itself has changed, in use or not; one that cannot be written without a question stays unsaved. */
export async function saveTabQuietly(tab: DocumentTab): Promise<void> {
  if (!tab.path) return;
  const job = { tab, path: tab.path, doc: textOfTab(tab) };
  if (await inTurn(() => writeJob(job, false)) === "saved") noteSaved(job); else renderTabs();
}

/** A document may not be saved over a file that is open in another tab with changes of its own: the two would overwrite each other from then on. Another tab without changes gives way. */
function pathIsFree(path: string, tab: DocumentTab): boolean {
  const other = documentState.tabs.find(item => item !== tab && sameSessionPath(item.path, path));
  if (!other) return true;
  if (!hasUnsavedChanges(other)) { removeTabWithoutPrompt(other.id); return true; }
  showToast(langText(`„${other.label}” jest otwarty w innej karcie i ma niezapisane zmiany. Zapisz go albo zamknij, albo wybierz inną nazwę.`, `“${other.label}” is open in another tab and has unsaved changes. Save or close it, or choose another name.`));
  return false;
}

export async function saveDocument(): Promise<void> {
  // What was typed a moment ago in a cell of a notebook goes into its document first.
  flushNotebooks();
  const current = documentToSave();
  if (!current) return;
  try {
    const path = current.tab.path ?? await save({ defaultPath: current.tab.label });
    if (!path || (!current.tab.path && !pathIsFree(path, current.tab))) return;
    await saveByHand({ ...current, path });
  } catch (error) { await appAlert(`${langText("Nie udało się zapisać pliku", "Could not save file")}:\n${String(error)}`); }
}

export async function saveDocumentAs(): Promise<void> {
  flushNotebooks();
  const current = documentToSave();
  if (!current) return;
  try {
    const path = await save({ defaultPath: current.tab.path ? basename(current.tab.path) : current.tab.label });
    if (path && pathIsFree(path, current.tab)) await saveByHand({ ...current, path });
  } catch (error) { await appAlert(`${langText("Nie udało się zapisać pliku", "Could not save file")}:\n${String(error)}`); }
}

// ---- Automatic saving

const AUTO_SAVE_DELAY_MS = 650;
let autoSaveTimer = 0;
/** The documents edited since the last automatic save: one that was left for another tab before its turn is still saved. */
const waiting = new Set<string>();
const autoSaveEnabled = (): boolean => (localStorage.getItem("typenova.autoSave") || "false") === "true";

export function cancelAutoSave(): void { window.clearTimeout(autoSaveTimer); waiting.clear(); }

/** Called after every edit of the document in use. */
export function scheduleAutoSave(): void {
  window.clearTimeout(autoSaveTimer);
  if (!autoSaveEnabled()) return;
  const tab = activeTab();
  if (tab?.path) waiting.add(tab.id);
  // A new document has no destination yet; recovery remains active until the first manual save.
  else $("statusText").textContent = langText("Automatyczny zapis: najpierw zapisz dokument, aby wybrać lokalizację", "Auto-save: save the document once to choose a location");
  if (waiting.size) autoSaveTimer = window.setTimeout(() => { void runAutoSave(); }, AUTO_SAVE_DELAY_MS);
}

async function runAutoSave(): Promise<void> {
  const ids = [...waiting];
  waiting.clear();
  for (const id of ids) await inTurn(() => autoSaveTab(id));
}

async function autoSaveTab(id: string): Promise<void> {
  if (!autoSaveEnabled()) return;
  if (id === documentState.activeTabId) repairEditorTabMismatch();
  const tab = documentState.tabs.find(item => item.id === id);
  if (!tab?.path || !hasUnsavedChanges(tab)) return;
  const status = $("statusText"), job: SaveJob = { tab, path: tab.path, doc: textOfTab(tab) };
  try {
    const written = await writeJob(job, false);
    if (written === "changed") status.textContent = langText("Automatyczny zapis wstrzymany: plik zmienił się na dysku", "Auto-save paused: the file changed on disk");
    else if (written === "unmappable") status.textContent = langText("Automatyczny zapis wstrzymany: w tym kodowaniu nie da się zapisać wszystkich znaków", "Auto-save paused: not every character fits this encoding");
    else if (written === "saved") { noteSaved(job); status.textContent = `${langText("Zapisano automatycznie", "Auto-saved")}: ${basename(job.path)}`; }
  } catch (error) {
    status.textContent = langText("Błąd automatycznego zapisu", "Auto-save error");
    showToast(`${langText("Automatyczny zapis nie powiódł się", "Auto-save failed")}: ${String(error)}`);
  }
}
