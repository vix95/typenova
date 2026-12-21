/** Editor tabs: rendering, switching, creating, closing and the tab context menu. */
import { hiddenNow, INCOGNITO_EVENT } from "../privacy/incognito";
import { isDetachedWindow, type DetachedDocument } from "../app/detached-window";
import { deduplicateSessionPaths, sameSessionPath, serializeOpenSession } from "./session";
import { rememberViewPosition, restoreViewPosition, viewPositionsForSession } from "./view-position";
import { basename, isMarkdownPath } from "../filesystem/path-utils";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { dotenvDescription } from "../editor/dotenv-language";
import { highlightFilename } from "../filesystem/language-map";
import { EditorState } from "@codemirror/state";
import { editorTheme } from "../editor/themes";
import { lineNumbers, EditorView } from "@codemirror/view";
import { $ } from "../app/dom";
import { showGraph } from "../app/sidebar";
import { updateDirtyUi } from "./dirty-state";
import { writeFileName } from "../ui/quiet-name";
import { OPEN_SESSION_STORAGE_KEY, documentState, type DocumentTab } from "./document-state";
import { updateQuickStats, updateStats } from "./document-stats";
import { editorThemeCompartment, languageCompartment, lineNumbersCompartment, performanceCompartment, wrapping } from "../editor/compartments";
import { LARGE_SOURCE_THRESHOLD, editorExtensions, markdownSupportForSize, performanceExtensions } from "../editor/editor-extensions";
import { flushHeadingRename } from "../editor/heading-rename";
import { warmProject } from "./project-index";
import { view } from "../editor/editor-view";
import { queuePreviewAnchorRestore } from "../preview/preview-scroll-memory";
import { focusedGroup, groupOf, groupsState, noteTabInView, tabIdInView } from "./groups-state";
import { previewNote, settlePreview } from "./preview-tab";
import { applyEmptyWorkspace, settlePlaceholder } from "./empty-workspace";
import { detachTabsFromGroups, focusGroup, mergeGroups, noteTabShown, orderTabs, persistGroups, reconcileGroups, reorderInGroup, splitWithTab } from "./groups";
import { refreshGroupsUi } from "./groups-dom";
import { updateMargin } from "../editor/document-margin";
import { writesIn } from "../app/view-mode";
import { writerCompartment, writerExtensions } from "../writer/writer-extension";
import { langText } from "../i18n/language";
import { lineNumbersEnabled } from "../layout/appearance";
import { outlineState } from "../outline/outline";
import { clearPreviewCache, schedulePreview, syncPreviewForActiveDocument } from "../preview/preview-scheduler";
import { appConfirm } from "../ui/dialogs";
import { refreshDocumentMarks } from "../editor/document-marks";
import { FILE_ICONS, iconKind } from "../ui/file-kinds";

const languageLoadSequences = new WeakMap<EditorView, number>();
export function activeTab(): DocumentTab | undefined { return documentState.tabs.find(tab => tab.id === documentState.activeTabId); }
export function persistOpenSession(): void {
  // A torn-off document window must not overwrite the session saved by the main window.
  if (isDetachedWindow || !documentState.startupSessionReady) return;
  try {
    const paths = deduplicateSessionPaths(documentState.tabs.flatMap(tab => tab.path ? [tab.path] : []));
    const previews = documentState.tabs.flatMap(tab => tab.path && tab.preview ? [tab.path] : []);
    const selectedPath = activeTab()?.path || null;
    localStorage.setItem(OPEN_SESSION_STORAGE_KEY, serializeOpenSession(paths, selectedPath, viewPositionsForSession(), previews));
    persistGroups();
  } catch (error) {
    console.warn("Could not persist the open-document session", error);
  }
}
function updateEditorTabScrollButtons() {
  const root = $("editorTabList") as HTMLElement | null;
  const left = $("editorTabsScrollLeft") as HTMLButtonElement | null;
  const right = $("editorTabsScrollRight") as HTMLButtonElement | null;
  if (!root || !left || !right) return;
  const hasOverflow = root.scrollWidth > root.clientWidth + 2;
  left.disabled = !hasOverflow || root.scrollLeft <= 2;
  right.disabled = !hasOverflow || root.scrollLeft + root.clientWidth >= root.scrollWidth - 2;
  left.setAttribute("aria-disabled", String(left.disabled));
  right.setAttribute("aria-disabled", String(right.disabled));
}
function revealActiveEditorTab() {
  for (const group of groupsState.groups) {
    const root = group.list;
    const active = root ? Array.from(root.querySelectorAll<HTMLElement>("[data-tab-id]")).find(el => el.dataset.tabId === group.activeTabId) : undefined;
    if (!root || !active) continue;
    const rootRect = root.getBoundingClientRect();
    const tabRect = active.getBoundingClientRect();
    if (tabRect.left < rootRect.left) root.scrollLeft -= rootRect.left - tabRect.left + 8;
    else if (tabRect.right > rootRect.right) root.scrollLeft += tabRect.right - rootRect.right + 8;
  }
  updateEditorTabScrollButtons();
}
/** The button of one tab (with its close button) in a strip; `active` is the tab its group shows. */
function createTabElement(tab: DocumentTab, active: boolean): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = `editor-tab${active ? " active" : ""}${tab.dirty ? " dirty" : ""}${tab.preview ? " preview" : ""}`;
  wrapper.setAttribute("role", "presentation");
  wrapper.dataset.tabId = tab.id;
  const activate = document.createElement("button");
  activate.type = "button";
  activate.className = "editor-tab-main";
  activate.setAttribute("role", "tab");
  activate.setAttribute("aria-selected", String(active));
  activate.dataset.tabId = tab.id;
  activate.title = `${tab.path || tab.label}${tab.preview ? `\n(${previewNote()})` : ""}`;
  // The kind of the file, with the icon and colour it has in the tree; a new document without a file is a note.
  const kind = tab.path ? iconKind(basename(tab.path)) : "note";
  const icon = document.createElement("span");
  icon.className = `editor-tab-icon tree-entry-icon kind-${kind}`;
  icon.innerHTML = FILE_ICONS[kind];
  const label = document.createElement("span");
  label.className = "editor-tab-label";
  writeFileName(label, tab.label);
  const dirtyMark = document.createElement("span");
  dirtyMark.className = "tab-dirty-mark";
  dirtyMark.hidden = !tab.dirty;
  dirtyMark.setAttribute("aria-hidden", "true");
  activate.setAttribute("aria-label", `${tab.label}${tab.dirty ? ` — ${langText("niezapisane zmiany", "unsaved changes")}` : ""}${tab.preview ? ` (${previewNote()})` : ""}`);
  activate.append(icon, label, dirtyMark);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "tab-close-button";
  close.dataset.closeTab = tab.id;
  close.title = langText("Zamknij kartę", "Close tab");
  close.setAttribute("aria-label", `${langText("Zamknij kartę", "Close tab")}: ${tab.label}`);
  close.innerHTML = '<svg class="tab-close-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" /></svg>';
  wrapper.append(activate, close);
  return wrapper;
}
/** Draws the strip of every group (the tabs of that group, in its order). */
export function renderTabs() {
  if (!groupsState.groups.length) return;
  settlePlaceholder();
  reconcileGroups();
  orderTabs();
  for (const group of groupsState.groups) {
    const list = group.list;
    if (!list) continue;
    list.dataset.group = group.id;
    const fragment = document.createDocumentFragment();
    for (const id of group.tabIds) {
      const tab = documentState.tabs.find(item => item.id === id);
      if (tab && !tab.placeholder && !hiddenNow(tab.path)) fragment.append(createTabElement(tab, id === group.activeTabId));
    }
    list.replaceChildren(fragment);
  }
  refreshGroupsUi();
  // With the first document (or without the last one) the preview comes back or goes away.
  if (applyEmptyWorkspace()) { syncPreviewForActiveDocument(); schedulePreview(); }
  persistOpenSession();
  requestAnimationFrame(revealActiveEditorTab);
  document.dispatchEvent(new CustomEvent("typenova:tabs-rendered"));
}
const editorTabList = $("editorTabList") as HTMLElement;
// Right-click tab operations mirror the conventions used by desktop code editors.
let editorTabContextTargetId = "";
const editorTabContextMenu = $("editorTabContextMenu") as HTMLElement;
function hideEditorTabContextMenu() { editorTabContextMenu.hidden = true; editorTabContextTargetId = ""; }
function showEditorTabContextMenu(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>(".editor-tab[data-tab-id]") : null;
  if (!target?.dataset.tabId) return;
  event.preventDefault(); event.stopPropagation();
  editorTabContextTargetId = target.dataset.tabId;
  editorTabContextMenu.hidden = false;
  editorTabContextMenu.style.visibility = "hidden";
  editorTabContextMenu.style.left = "0px"; editorTabContextMenu.style.top = "0px";
  const targetIsActive = editorTabContextTargetId === documentState.activeTabId;
  const closeOthers = editorTabContextMenu.querySelector<HTMLButtonElement>('[data-tab-action="close-others"]');
  if (closeOthers) closeOthers.disabled = documentState.tabs.length <= 1;
  const closeAll = editorTabContextMenu.querySelector<HTMLButtonElement>('[data-tab-action="close-all"]');
  if (closeAll) closeAll.disabled = documentState.tabs.length === 0;
  editorTabContextMenu.dataset.contextActive = String(targetIsActive);
  // Merging the groups is offered only when there are several.
  const keep = editorTabContextMenu.querySelector<HTMLButtonElement>('[data-tab-action="keep"]');
  if (keep) keep.hidden = !documentState.tabs.find(tab => tab.id === editorTabContextTargetId)?.preview;
  const merge = editorTabContextMenu.querySelector<HTMLButtonElement>('[data-tab-action="merge-groups"]');
  if (merge) merge.hidden = groupsState.groups.length < 2;
  requestAnimationFrame(() => {
    if (editorTabContextMenu.hidden) return;
    const w = editorTabContextMenu.offsetWidth, h = editorTabContextMenu.offsetHeight;
    editorTabContextMenu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - w - 8))}px`;
    editorTabContextMenu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - h - 8))}px`;
    editorTabContextMenu.style.visibility = "visible";
  });
}
async function closeTabsInBatch(ids: string[], desiredActiveId: string | null = null) {
  const closeIds = new Set(ids.filter(id => documentState.tabs.some(tab => tab.id === id && !tab.placeholder)));
  if (!closeIds.size) return;
  const current = activeTab();
  if (current) rememberViewPosition(current);
  saveActiveTab();
  const dirtyCount = documentState.tabs.filter(tab => closeIds.has(tab.id) && tab.dirty).length;
  if (dirtyCount > 0) {
    const message = dirtyCount === 1
      ? langText("Odrzucić niezapisane zmiany w jednej karcie?", "Discard unsaved changes in one tab?")
      : langText(`Odrzucić niezapisane zmiany w ${dirtyCount} kartach?`, `Discard unsaved changes in ${dirtyCount} tabs?`);
    if (!await appConfirm(message, { confirmLabel: langText("Odrzuć", "Discard"), primaryAction: "cancel" })) return;
  }
  removeTabs(closeIds, desiredActiveId);
}
/** Takes tabs out of their groups and out of the list without asking, and shows a tab that is left (`wantedId` when it is among them) or the window without a document. Every way of closing a document ends here, so that the groups, the editors and the list always agree. */
export function removeTabs(ids: ReadonlySet<string>, wantedId: string | null = null): void {
  if (!documentState.tabs.some(tab => ids.has(tab.id))) return;
  detachTabsFromGroups(ids);
  const oldIndex = Math.max(0, documentState.tabs.findIndex(tab => tab.id === documentState.activeTabId));
  const removedActive = ids.has(documentState.activeTabId);
  documentState.tabs = documentState.tabs.filter(tab => !ids.has(tab.id));
  if (!documentState.tabs.length) { documentState.activeTabId = ""; showNoDocument(); return; }
  const nextId = wantedId && documentState.tabs.some(tab => tab.id === wantedId)
    ? wantedId
    : removedActive ? documentState.tabs[Math.min(oldIndex, documentState.tabs.length - 1)].id : documentState.activeTabId;
  if (nextId && nextId !== documentState.activeTabId) switchToTab(nextId);
  else renderTabs();
}
/** Remembers what the editor in use holds (text, selection, undo history, saved state) on the tab of the document it shows. */
export function saveActiveTab(): void {
  // The document is about to be swapped or closed: a heading rename that is still pending is taken as finished.
  flushHeadingRename();
  const current = activeTab();
  if (!current) return;
  const held = tabIdInView(view);
  if (!held || held === current.id) current.state = view.state;
  current.path = documentState.currentPath; current.savedText = documentState.savedText; current.dirty = documentState.dirty; current.label = documentState.currentPath ? basename(documentState.currentPath) : documentState.untitledLabel;
}
/** Makes a preview tab stay open and draws the tabs again. */
export function keepTab(id: string): void { if (settlePreview(documentState.tabs.find(tab => tab.id === id))) renderTabs(); }
/** An empty document added as a tab without switching to it (for the right pane of a split editor). */
export function addTabInBackground(label: string): DocumentTab {
  const tab: DocumentTab = { id: `tab-${documentState.tabSequence++}`, path: null, label, state: createEditorState(""), savedText: "", dirty: false };
  documentState.tabs.push(tab);
  return tab;
}
/** Puts a tab's state into an editor and remembers that the editor now holds that tab. */
export function loadTabIntoView(target: EditorView, tab: DocumentTab): void {
  // The way the document is shown depends on its kind, which may have changed since it was on screen (the mode, a new name).
  tab.state = tab.state.update({ effects: writerCompartment.reconfigure(writerExtensions(writesIn(tab.path || tab.label))) }).state;
  target.setState(tab.state);
  noteTabInView(target, tab.id);
}

/**
 * If the editor in use holds another tab than the one marked as in use (the strip then shows one document and the editor another), marks the tab whose text the editor holds as in use, so that nothing is saved into the wrong file.
 * Returns the name of that tab when it had to be repaired, else null.
 */
export function repairEditorTabMismatch(): string | null {
  const holds = tabIdInView(view);
  if (!holds || holds === documentState.activeTabId) return null;
  const owner = documentState.tabs.find(tab => tab.id === holds);
  if (!owner) return null;
  showTab(owner, false);
  return owner.label;
}

export function switchToTab(id: string) {
  showGraph(false);
  const target = documentState.tabs.find(tab => tab.id === id);
  if (!target) return;
  // The text in the editor goes to the document it belongs to before anything else is shown.
  repairEditorTabMismatch();
  if (target.id === documentState.activeTabId && focusedGroup().activeTabId === target.id) return;
  // A document belongs to one group and is shown only there: the group that holds it becomes the one in use.
  const owner = groupOf(target.id);
  if (owner && owner.id !== groupsState.focusId) { focusGroup(owner.id); if (owner.activeTabId === target.id) return; }
  saveActiveTab();
  showTab(target, true);
}
/** Makes a tab the document in use and refreshes everything that follows it. With `loadState` its state is put into the editor in use; without it the editor already shows it (a pane of a split editor got the focus). */
export function showTab(target: DocumentTab, loadState: boolean): void {
  documentState.activeTabId = target.id;
  noteTabShown(target.id);
  if (isMarkdownPath(target.path || target.label)) warmProject();
  outlineState.outlineTabId = "";
  documentState.currentPath = target.path;
  documentState.untitledLabel = target.label;
  documentState.savedText = target.savedText;
  documentState.dirty = target.dirty;
  if (loadState) loadTabIntoView(view, target);
  refreshDocumentMarks();
  if (loadState) restoreViewPosition(target.viewPosition); else queuePreviewAnchorRestore(target.viewPosition?.preview ?? null);
  updateMargin();
  documentState.performanceMode = view.state.doc.length >= 1_000_000;
  view.dispatch({ effects: [performanceCompartment.reconfigure(performanceExtensions(view.state.doc.length))] });
  clearPreviewCache();
  updateDirtyUi();
  updateStats();
  updateQuickStats();
  renderTabs();
  if (loadState) void configureLanguageForTab(target);
  syncPreviewForActiveDocument();
  documentState.docRevision++;
  schedulePreview();
  requestAnimationFrame(() => view.requestMeasure());
  document.dispatchEvent(new CustomEvent("typenova:document-shown"));
}
/** Puts a document's state into an editor (the editor of a group that is not in use, for instance) with its size profile and syntax mode. */
export function loadStateIntoView(target: EditorView, tab: DocumentTab): void {
  loadTabIntoView(target, tab);
  target.dispatch({ effects: [performanceCompartment.reconfigure(performanceExtensions(tab.state.doc.length))] });
  void configureLanguageForTab(tab, target);
}
/** Sets the syntax mode of the editor `target` (the one in use by default) for the document of `tab`. A newer request for the same editor, or another document having taken its place, cancels it. */
export async function configureLanguageForTab(tab: DocumentTab, target: EditorView = view) {
  const requestId = (languageLoadSequences.get(target) ?? 0) + 1;
  languageLoadSequences.set(target, requestId);
  const ext = (tab.path || tab.label).split(".").pop()?.toLowerCase() || "md";
  const size = tab.state.doc.length;
  const wanted = () => requestId === languageLoadSequences.get(target) && tab.id === tabIdInView(target);
  try {
    if (isMarkdownPath(tab.path || tab.label)) {
      const extension = markdownSupportForSize(size);
      if (wanted()) target.dispatch({ effects: languageCompartment.reconfigure(extension) });
      return;
    }
    const filename = highlightFilename(tab.path || tab.label);
    if (!filename || size >= LARGE_SOURCE_THRESHOLD) {
      if (wanted()) target.dispatch({ effects: languageCompartment.reconfigure([]) });
      return;
    }
    const description = LanguageDescription.matchFilename([dotenvDescription, ...languages], filename);
    const support = description ? await description.load() : null;
    if (wanted()) target.dispatch({ effects: languageCompartment.reconfigure(support || []) });
  } catch (error) {
    console.warn("Could not load syntax mode for", ext, error);
    if (wanted()) target.dispatch({ effects: languageCompartment.reconfigure([]) });
  }
}
export function createEditorState(doc: string) {
  let state = EditorState.create({ doc, extensions: editorExtensions });
  state = state.update({
    effects: [
      editorThemeCompartment.reconfigure(editorTheme()),
      performanceCompartment.reconfigure(performanceExtensions(doc.length)),
      lineNumbersCompartment.reconfigure(lineNumbersEnabled ? lineNumbers() : []),
      wrapping.reconfigure(localStorage.getItem("typenova.wrap") === "true" ? EditorView.lineWrapping : []),
      languageCompartment.reconfigure([])
    ]
  }).state;
  return state;
}
export function createNewTab(initialText = "", label = "Untitled.md") {
  showGraph(false);
  const newState = createEditorState(initialText);
  const tab: DocumentTab = { id: `tab-${documentState.tabSequence++}`, path: null, label, state: newState, savedText: initialText, dirty: false };
  const previous = activeTab();
  if (previous) rememberViewPosition(previous);
  repairEditorTabMismatch();
  saveActiveTab();
  documentState.tabs.push(tab);
  const previousId = documentState.activeTabId;
  documentState.activeTabId = tab.id;
  noteTabShown(tab.id);
  outlineState.outlineTabId = "";
  documentState.currentPath = null;
  documentState.untitledLabel = label;
  documentState.savedText = initialText;
  documentState.dirty = false;
  loadTabIntoView(view, tab);
  restoreViewPosition(null);
  updateMargin();
  documentState.performanceMode = newState.doc.length >= 1_000_000;
  view.dispatch({ effects: [performanceCompartment.reconfigure(performanceExtensions(newState.doc.length))] });
  clearPreviewCache();
  updateDirtyUi();
  updateStats();
  renderTabs();
  void configureLanguageForTab(tab);
  syncPreviewForActiveDocument();
  documentState.docRevision++;
  schedulePreview();
  view.focus();
  if (previousId) requestAnimationFrame(() => view.requestMeasure());
  return tab;
}
/** The last document was closed: the window shows none (see `empty-workspace.ts`). */
export function showNoDocument(): void {
  const tab = createNewTab("", "Untitled.md");
  tab.placeholder = true;
  updateDirtyUi();
}
/** Opens a document that arrived from another window as a new tab here, keeping its unsaved edits and scroll position. */
export function adoptDocumentTab(doc: DetachedDocument, index?: number): void {
  const existing = doc.path ? documentState.tabs.find(tab => sameSessionPath(tab.path, doc.path)) : undefined;
  // The same file is already open here and the incoming copy has no unsaved edits: just show that tab.
  if (existing && !doc.dirty) { switchToTab(existing.id); return; }
  const tab = createNewTab(doc.text, doc.label);
  tab.path = doc.path; tab.savedText = doc.savedText; tab.dirty = doc.dirty; tab.viewPosition = doc.position; tab.format = doc.format;
  documentState.currentPath = doc.path; documentState.savedText = doc.savedText; documentState.dirty = doc.dirty;
  refreshDocumentMarks();
  // Dropped on the strip: open at the drop position instead of at the end.
  if (index !== undefined) reorderInGroup(focusedGroup().id, tab.id, index);
  updateDirtyUi(); renderTabs(); updateStats();
  void configureLanguageForTab(tab);
  restoreViewPosition(doc.position);
}
/** Takes a tab out of the strip without asking, for a document that now lives elsewhere (another window). */
export function removeTabWithoutPrompt(id: string): void { removeTabs(new Set([id])); }
export async function closeTab(id: string) {
  const tab = documentState.tabs.find(item => item.id === id);
  if (!tab || tab.placeholder) return;
  if (tab.id === documentState.activeTabId) saveActiveTab();
  if (tab.dirty && !await appConfirm(langText(`Odrzucić niezapisane zmiany w „${tab.label}”?`, `Discard unsaved changes in “${tab.label}”?`), {
    confirmLabel: langText("Odrzuć", "Discard"),
    primaryAction: "cancel"
  })) return;
  removeTabs(new Set([id]));
}

/** The incognito mode was turned on or its list changed: a group whose document is hidden shows another of its documents (or none). */
function hideIncognitoTabs(): void {
  const before = groupsState.focusId;
  for (const group of groupsState.groups) {
    const active = documentState.tabs.find(tab => tab.id === group.activeTabId);
    if (!active || !hiddenNow(active.path)) continue;
    const other = group.tabIds.map(id => documentState.tabs.find(tab => tab.id === id)).find(tab => tab && !tab.placeholder && !hiddenNow(tab.path));
    focusGroup(group.id);
    if (other) switchToTab(other.id); else showNoDocument();
  }
  if (before && groupsState.groups.some(group => group.id === before)) focusGroup(before);
  renderTabs();
}

export function initTabs(): void {
  document.addEventListener(INCOGNITO_EVENT, hideIncognitoTabs);
  editorTabList.addEventListener("scroll", updateEditorTabScrollButtons, { passive: true });
  window.addEventListener("resize", updateEditorTabScrollButtons);
  $("editorTabsScrollLeft").addEventListener("click", () => {
    editorTabList.scrollBy({ left: -Math.max(150, editorTabList.clientWidth * .7), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  $("editorTabsScrollRight").addEventListener("click", () => {
    editorTabList.scrollBy({ left: Math.max(150, editorTabList.clientWidth * .7), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  // The tab context menu closes like the other menus: on a press anywhere outside it, on Escape, and when the window
  // loses focus or changes size (pressing inside it is handled by its own click handler below).
  document.addEventListener("pointerdown", event => {
    if (!editorTabContextMenu.hidden && !(event.target instanceof Element && event.target.closest("#editorTabContextMenu"))) hideEditorTabContextMenu();
  }, true);
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !editorTabContextMenu.hidden) { event.preventDefault(); hideEditorTabContextMenu(); } }, true);
  window.addEventListener("blur", hideEditorTabContextMenu);
  window.addEventListener("resize", hideEditorTabContextMenu);
  editorTabContextMenu.addEventListener("click", event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-tab-action]");
    const targetId = editorTabContextTargetId;
    if (!button || !targetId) return;
    const action = button.dataset.tabAction || "";
    hideEditorTabContextMenu();
    if (action === "split-right" || action === "split-down") { const group = groupOf(targetId); if (group) splitWithTab(targetId, group.id, action === "split-right" ? "right" : "bottom"); return; }
    if (action === "keep") { keepTab(targetId); return; }
    if (action === "merge-groups") { mergeGroups(); return; }
    if (action === "close") { void closeTab(targetId); return; }
    if (action === "close-all") { void closeTabsInBatch(documentState.tabs.map(tab => tab.id)); return; }
    if (action === "close-others") { void closeTabsInBatch(documentState.tabs.filter(tab => tab.id !== targetId).map(tab => tab.id), targetId); }
  });
  installTabStrip(editorTabList);
}

/** Clicking and right-clicking the tabs of a strip: activating, closing and the tab menu. The page's strip and the strip of every group use it. Tabs keep independent EditorState instances, including selection and undo history. */
export function installTabStrip(list: HTMLElement): void {
  list.addEventListener("contextmenu", showEditorTabContextMenu);
  list.addEventListener("click", (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    const close = target.closest<HTMLElement>("[data-close-tab]");
    if (close) { event.stopPropagation(); void closeTab(close.dataset.closeTab || ""); return; }
    const activate = target.closest<HTMLElement>("[data-tab-id]");
    if (!activate?.dataset.tabId) return;
    switchToTab(activate.dataset.tabId);
    // The second click of a double click: the strip may have been drawn again after the first one, so its count is used instead of the dblclick event.
    if (event.detail >= 2) keepTab(activate.dataset.tabId);
  });
}
