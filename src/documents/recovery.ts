/** Startup: the documents of the last session, and the unsaved text a crash left behind. */
import { installDrafts, session, writeDrafts } from "./drafts";
import { tabForPath } from "./open-documents";
import { draftsToOffer, type Draft } from "./recovery-model";
import { changeDrafts, readDrafts, saveDocumentVersion } from "./recovery-store";
import { basename } from "../filesystem/path-utils";
import { detachToken, isDetachedWindow, takeDetachedDocument } from "../app/detached-window";
import { parseOpenSession, deduplicateSessionPaths, findViewPosition, sameSessionPath, type ViewPositions } from "./session";
import { restoreViewPosition } from "./view-position";
import { loadTextFile } from "../filesystem/text-io";
import type { TextFormat } from "../filesystem/text-codec";
import { updateDirtyUi } from "./dirty-state";
import { OPEN_SESSION_STORAGE_KEY, documentState, showWelcomeWhenNoSession, type DocumentTab } from "./document-state";
import { updateQuickStats, updateStats } from "./document-stats";
import { recentFiles, rememberRecentFile } from "./file-actions";
import { startText } from "./start-text";
import { activeTab, configureLanguageForTab, createEditorState, loadTabIntoView, persistOpenSession, renderTabs, showTab } from "./tabs";
import { performanceCompartment } from "../editor/compartments";
import { performanceExtensions } from "../editor/editor-extensions";
import { view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { leftWithoutDocument } from "./empty-workspace";
import { clearPreviewCache, schedulePreview, syncPreviewForActiveDocument } from "../preview/preview-scheduler";
import { appConfirm } from "../ui/dialogs";
import { showToast } from "../ui/toast";
import { refreshDocumentMarks } from "../editor/document-marks";

type SessionFileResult = { path: string; text: string; error: unknown; format?: TextFormat };

/** Paths to reopen and the tab to activate, derived from the saved session (or the most recent file on first run). */
function resolveSessionCandidates(): { paths: string[]; activePath: string | null; positions: ViewPositions; previews: string[] } {
  const rawSession = localStorage.getItem(OPEN_SESSION_STORAGE_KEY);
  const savedSession = parseOpenSession(rawSession);
  if (rawSession && !savedSession) localStorage.removeItem(OPEN_SESSION_STORAGE_KEY);
  const sessionWasMissing = rawSession === null;
  const candidates = savedSession?.paths.length
    ? savedSession.paths
    : sessionWasMissing ? recentFiles().slice(0, 1) : [];
  const activePath = savedSession?.activePath ?? (sessionWasMissing ? (recentFiles()[0] || null) : null);
  return { paths: deduplicateSessionPaths(candidates), activePath, positions: savedSession?.positions ?? {}, previews: savedSession?.previews ?? [] };
}

async function readSessionFiles(paths: readonly string[]): Promise<SessionFileResult[]> {
  return Promise.all(paths.map(async (path): Promise<SessionFileResult> => {
    try { const loaded = await loadTextFile(path); return { path, text: loaded.text, error: null, format: loaded }; }
    catch (error) { return { path, text: "", error }; }
  }));
}

/** Makes `tab` the document shown in the editor and mirrors its state into the shared document state. */
function activateRestoredTab(tab: DocumentTab): void {
  documentState.activeTabId = tab.id;
  documentState.currentPath = tab.path;
  documentState.untitledLabel = tab.label;
  documentState.savedText = tab.savedText;
  documentState.dirty = false;
  loadTabIntoView(view, tab);
  // What the preview worker answers about the text that was here before is out of date from now on.
  documentState.docRevision++;
  refreshDocumentMarks();
  documentState.performanceMode = tab.state.doc.length >= 1_000_000;
  view.dispatch({ effects: [performanceCompartment.reconfigure(performanceExtensions(tab.state.doc.length))] });
}

/** Refreshes every panel after the open documents were replaced during startup. */
function refreshAfterSessionRestore(active: DocumentTab): void {
  documentState.startupSessionReady = true;
  renderTabs();
  clearPreviewCache();
  updateDirtyUi();
  updateStats();
  updateQuickStats();
  syncPreviewForActiveDocument();
  void configureLanguageForTab(active);
  schedulePreview();
  // The tree marks the file, the margin and the status bar read the document, as after any other change of the document in use.
  document.dispatchEvent(new CustomEvent("typenova:document-shown"));
}

/**
 * No file-backed tabs were open, or none could be reopened. Startup stays a single
 * unsaved document; Welcome is shown only when explicitly enabled in Settings.
 */
function restoreStarterDocument(failedCount: number): void {
  const label = showWelcomeWhenNoSession ? "Welcome.md" : "Untitled.md";
  const text = showWelcomeWhenNoSession ? startText : "";
  const starter = documentState.tabs[0];
  if (starter) {
    starter.path = null;
    starter.label = label;
    starter.state = createEditorState(text);
    starter.savedText = text;
    starter.dirty = false;
    // The window was left without a document: it comes back without one (a welcome asked for in the settings goes first).
    starter.placeholder = !isDetachedWindow && !showWelcomeWhenNoSession && !failedCount && leftWithoutDocument();
    documentState.tabs = [starter];
    activateRestoredTab(starter);
  }
  refreshAfterSessionRestore(activeTab()!);
  if (failedCount) showToast(langText(
    `Nie udało się przywrócić ${failedCount} wcześniej otwart${failedCount === 1 ? "ego pliku" : "ych plików"}. Otworzono ${label}.`,
    `Could not restore ${failedCount} previously open file(s). Opened ${label} instead.`
  ));
}

/** Polish plural of "plik" for the given count. */
function polishFileNoun(count: number): string {
  if (count === 1) return "plik";
  return count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? "pliki" : "plików";
}

function restoreFileTabs(restored: readonly { path: string; text: string; format?: TextFormat }[], activePath: string | null, positions: ViewPositions, previews: readonly string[], failedCount: number): void {
  // Reuse the initial tab ID for the first restored document and replace the startup
  // placeholder so no extra Welcome.md / Untitled.md appears beside restored files.
  const starter = documentState.tabs[0];
  const restoredTabs: DocumentTab[] = restored.map((entry, index) => {
    const tab = index === 0 && starter ? starter : null;
    return {
      id: tab?.id || `tab-${documentState.tabSequence++}`,
      path: entry.path,
      label: basename(entry.path),
      state: createEditorState(entry.text),
      savedText: entry.text,
      dirty: false,
      viewPosition: findViewPosition(positions, entry.path),
      format: entry.format,
      preview: previews.some(path => sameSessionPath(path, entry.path)),
    };
  });
  documentState.tabs = restoredTabs;
  const selected = restoredTabs.find(tab => activePath && sameSessionPath(tab.path, activePath)) || restoredTabs[0];
  activateRestoredTab(selected);
  for (const tab of restoredTabs) {
    if (tab.path) rememberRecentFile(tab.path);
  }
  restoreViewPosition(selected.viewPosition);
  refreshAfterSessionRestore(selected);
  if (failedCount) {
    const count = restoredTabs.length;
    showToast(langText(
      `Przywrócono ${count} ${polishFileNoun(count)}; ${failedCount} nie udało się otworzyć.`,
      `Restored ${count} file(s); ${failedCount} could not be opened.`
    ));
  }
}

/** Startup of a window created for a torn-off document: it shows just that document and leaves the saved session alone. */
function openDetachedDocument(): void {
  const doc = detachToken ? takeDetachedDocument(detachToken) : null;
  if (!doc) { restoreStarterDocument(0); return; }
  const starter = documentState.tabs[0];
  const tab: DocumentTab = {
    id: starter?.id || `tab-${documentState.tabSequence++}`,
    path: doc.path,
    label: doc.label,
    state: createEditorState(doc.text),
    savedText: doc.savedText,
    dirty: doc.dirty,
    viewPosition: doc.position,
    format: doc.format,
  };
  documentState.tabs = [tab];
  activateRestoredTab(tab);
  documentState.dirty = doc.dirty;
  if (doc.path) rememberRecentFile(doc.path);
  restoreViewPosition(doc.position);
  refreshAfterSessionRestore(tab);
}

export async function restoreOpenSessionAtStartup(): Promise<void> {
  if (isDetachedWindow) { openDetachedDocument(); return; }
  const { paths, activePath, positions, previews } = resolveSessionCandidates();
  const results = await readSessionFiles(paths);
  const restored = results.filter((item): item is SessionFileResult & { error: null } => item.error === null);
  const failedCount = results.length - restored.length;
  if (!restored.length) restoreStarterDocument(failedCount);
  else restoreFileTabs(restored, activePath, positions, previews, failedCount);
}
const NAMES_SHOWN = 12;

/** The name of a draft as the person knows its document. */
const nameOf = (draft: Draft): string => draft.path ? basename(draft.path) : draft.label || langText("Odzyskany dokument.md", "Recovered document.md");

/** Puts a draft into its document: the one that is open, the untouched one the program starts with, or a new one. It stays unsaved; what the file holds is still known as the saved text. */
async function restoreDraft(draft: Draft): Promise<DocumentTab> {
  const open = draft.path ? tabForPath(draft.path) : undefined, first = documentState.tabs[0];
  let tab = open;
  if (!tab && documentState.tabs.length === 1 && !first.path && !first.dirty && first.state.doc.length === 0) tab = first;
  if (!tab) {
    tab = { id: `tab-${documentState.tabSequence++}`, path: null, label: "", state: createEditorState(""), savedText: "", dirty: true };
    documentState.tabs.push(tab);
  }
  if (!open) {
    const saved = draft.path ? await loadTextFile(draft.path).catch(() => null) : null;
    tab.path = draft.path; tab.savedText = saved?.text ?? ""; tab.format = saved ?? undefined;
    tab.label = nameOf(draft);
    tab.placeholder = false;
  }
  tab.state = createEditorState(draft.text);
  tab.dirty = true;
  tab.preview = false;
  return tab;
}

/** After a crash: the unsaved text of every document that had some is offered back, all at once. What is declined goes to the version history, so that a wrong answer loses nothing. */
export async function offerRecovery(): Promise<void> {
  if (isDetachedWindow) return;
  try {
    const drafts = await readDrafts(), left = drafts.filter(draft => draft.session !== session);
    const offered = draftsToOffer(drafts, session, path => tabForPath(path)?.savedText);
    if (offered.length) {
      const when = new Date(offered[0].updated).toLocaleString(langText("pl-PL", "en-US")), more = offered.length - NAMES_SHOWN;
      const names = offered.slice(0, NAMES_SHOWN).map(draft => `• ${nameOf(draft)}`).concat(more > 0 ? langText(`• i jeszcze ${more}`, `• and ${more} more`) : []).join("\n");
      const message = langText(`Znaleziono niezapisane zmiany z ${when}:\n\n${names}\n\nOdzyskać je? Jeśli nie, zostaną w historii wersji.`, `Unsaved changes of ${when} were found:\n\n${names}\n\nRestore them? If not, they stay in the version history.`);
      if (await appConfirm(message, { confirmLabel: langText("Odzyskaj", "Restore") })) {
        const tabs: DocumentTab[] = [];
        // The oldest first, so that the document worked on last is the one in view.
        for (const draft of [...offered].reverse()) tabs.push(await restoreDraft(draft));
        showTab(tabs[tabs.length - 1], true);
        persistOpenSession();
        // Kept again under this run before the old ones go.
        await writeDrafts();
      } else for (const draft of [...offered].reverse()) await saveDocumentVersion(draft.text, draft.path);
    }
    if (left.length) await changeDrafts([], left.map(draft => draft.key));
  } catch (error) { console.warn("The unsaved changes of the last run could not be offered", error); }
  finally { installDrafts(); }
}
