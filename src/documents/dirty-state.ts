/** File-type icons and dirty/clean tracking with its UI feedback. */
import { basename } from "../filesystem/path-utils";
import { documentState } from "./document-state";
import type { ViewUpdate } from "@codemirror/view";
import { tabIdInView } from "./groups-state";
import { settlePreview } from "./preview-tab";
import { activeTab, renderTabs } from "./tabs";
import { view } from "../editor/editor-view";

const dirtyListeners: Array<() => void> = [];
/** Calls `listener` whenever the dirty indicator is refreshed (after a change, a save or a tab switch). */
export function onDirtyUiUpdate(listener: () => void): void { dirtyListeners.push(listener); }
export function updateDirtyUi() {
  const label = documentState.currentPath ? basename(documentState.currentPath) : documentState.untitledLabel;
  const tab = activeTab();
  if (tab) { tab.label = label; tab.path = documentState.currentPath; tab.dirty = documentState.dirty; tab.savedText = documentState.savedText; }
  renderTabs();
  for (const listener of dirtyListeners) listener();
}
/** Brings the tab of the document in use up to date with the shared state and the editor (only when the editor really holds that document). */
function syncTab(dirty: boolean): void {
  const tab = activeTab();
  if (!tab) return;
  const held = tabIdInView(view);
  if (!held || held === tab.id) tab.state = view.state;
  tab.dirty = dirty;
  if (dirty) settlePreview(tab);
  tab.path = documentState.currentPath;
  tab.label = documentState.currentPath ? basename(documentState.currentPath) : documentState.untitledLabel;
}
export function setDirty() {
  documentState.dirty = true;
  syncTab(true);
  updateDirtyUi();
}
export function markDirty() {
  // Do not stringify or compare the full document on every keystroke.
  syncTab(true);
  if (!documentState.dirty) { documentState.dirty = true; updateDirtyUi(); }
}
export function setClean() {
  documentState.dirty = false;
  syncTab(false);
  updateDirtyUi();
}
/** Something happened in an editor that is not the one in use (its file changed on disk, links in it were rewritten): that concerns the document it holds and never the document in use. */
export function noteOtherEditorUpdate(update: ViewUpdate): void {
  const tab = documentState.tabs.find(item => item.id === tabIdInView(update.view));
  if (!tab) return;
  tab.state = update.state;
  if (!update.docChanged) return;
  documentState.docRevision++;
  settlePreview(tab);
  if (!tab.dirty) { tab.dirty = true; renderTabs(); }
}
