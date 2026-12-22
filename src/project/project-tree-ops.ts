/** Glue between the project tree controller and the UI: clipboard state, move/copy and open-tab path remapping. */
import { invoke } from "@tauri-apps/api/core";
import { noteInternalCopy } from "./system-clipboard";
import { createProjectTreeState } from "../filesystem/project-tree-state";
import { join } from "@tauri-apps/api/path";
import { exists, readDir, mkdir, copyFile, remove, rename } from "@tauri-apps/plugin-fs";
import { createProjectTreeController } from "../filesystem/project-tree-controller";
import { remapPathPrefix, normalizedFsPath } from "../filesystem/project-tree-operations";
import { basename } from "../filesystem/path-utils";
import { graphShown } from "../app/sidebar";
import { documentState } from "../documents/document-state";
import { markProjectTreeSelection } from "../documents/file-actions";
import { activeTab, renderTabs } from "../documents/tabs";
import { announceReferenceUpdate, openDocumentPaths, updateReferencesAfterMove } from "../documents/move-references";
import { buildGraph } from "../graph-ui/indexing";
import { langText } from "../i18n/language";
import { updateProjectTree } from "./project-tree-view";
import { showToast } from "../ui/toast";

export function isFilesystemScopeError(error: unknown) { return /forbidden path|not allowed|scope/i.test(String(error)); }
export const projectTreeState = createProjectTreeState();
const projectTreeFileSystem = { join, exists, readDir, mkdir, copyFile, remove, rename, trash: (path: string): Promise<void> => invoke("move_to_trash", { path }) };
export const projectTreeController = createProjectTreeController({
  state: projectTreeState,
  fs: projectTreeFileSystem,
  getProjectRoot: () => documentState.projectRoot,
  getProjectRoots: () => documentState.projectRoots,
  getCopyLabel: () => langText("kopia", "copy"),
  getAlreadyExistsMessage: () => langText("Element o tej nazwie już istnieje w folderze docelowym.", "An item with that name already exists in the destination folder."),
  getProjectRequiredMessage: () => langText("Najpierw otwórz projekt.", "Open a project first."),
  getOutsideProjectMessage: () => langText("Operacja musi pozostać w otwartych folderach projektu.", "The operation must stay within the open project folders."),
  getProjectRootMutationMessage: () => langText("Folderu projektu nie można stąd przenieść, zmienić mu nazwy ani usunąć. Możesz użyć „Usuń folder z drzewa”.", "A project folder cannot be moved, renamed or deleted from here. You can use “Remove folder from tree”."),
  getDescendantMoveMessage: () => langText("Nie można przenieść folderu do niego samego ani do jego podfolderu.", "A folder cannot be moved into itself or one of its descendants."),
  onPathMoved: (oldPath, newPath) => { remapOpenProjectPaths(oldPath, newPath); document.dispatchEvent(new CustomEvent("typenova:path-moved", { detail: { from: oldPath, to: newPath } })); },
});
function remapOpenProjectPaths(oldPath: string, newPath: string) {
  const mapPath = (path: string) => remapPathPrefix(path, oldPath, newPath);
  const openBefore = openDocumentPaths();
  for (const tab of documentState.tabs) { if (tab.path) { const next = mapPath(tab.path); if (next !== tab.path) { tab.path = next; tab.label = basename(next); } } }
  if (documentState.currentPath) documentState.currentPath = mapPath(documentState.currentPath);
  const active = activeTab(); if (active && active.path) { documentState.currentPath = active.path; documentState.untitledLabel = active.label; }
  renderTabs();
  // The links and images of the open documents that point at what moved (or that moved themselves) follow it.
  updateReferencesAfterMove(openBefore, { from: oldPath, to: newPath });
}
export function markTreeClipboardState() {
  document.querySelectorAll<HTMLElement>("#projectFiles .tree-entry").forEach(row => {
    row.classList.toggle("tree-cut-pending", !!projectTreeState.clipboard && projectTreeState.clipboard.operation === "cut" && normalizedFsPath(row.dataset.filePath || "") === normalizedFsPath(projectTreeState.clipboard.path));
    row.classList.toggle("tree-copy-pending", !!projectTreeState.clipboard && projectTreeState.clipboard.operation === "copy" && normalizedFsPath(row.dataset.filePath || "") === normalizedFsPath(projectTreeState.clipboard.path));
  });
}
export function setTreeClipboard(path: string, operation: "copy" | "cut", isDirectory: boolean) {
  projectTreeController.setClipboard(path, operation, isDirectory);
  void noteInternalCopy();
  markTreeClipboardState();
  const label = basename(path);
  showToast(operation === "copy"
    ? `${langText("Skopiowano do schowka TypeNova", "Copied to TypeNova's file clipboard")}: ${label}. ${langText("Kliknij prawym przyciskiem folder docelowy i wybierz Wklej.", "Right-click a destination folder and choose Paste.")}`
    : `${langText("Wycięto", "Cut")}: ${label}. ${langText("Kliknij prawym przyciskiem folder docelowy i wybierz Wklej.", "Right-click a destination folder and choose Paste.")}`);
}
/** Renames an entry in place (a document with its config file beside it), refreshes the tree and keeps open tabs pointing at the new path. */
export async function performTreeRename(path: string, newName: string, isDirectory: boolean): Promise<string> {
  const destination = await projectTreeController.renameEntry(path, newName, isDirectory);
  await updateProjectTree();
  markTreeClipboardState();
  markProjectTreeSelection(documentState.currentPath);
  if (graphShown()) void buildGraph();
  showToast(`${langText("Zmieniono nazwę", "Renamed")}: ${basename(destination)}`);
  announceReferenceUpdate();
  return destination;
}

export async function performTreeMoveOrCopy(source: string, destinationFolder: string, operation: "copy" | "cut", isDirectory: boolean, forceDuplicate = false) {
  const result = await projectTreeController.moveOrCopy(source, destinationFolder, operation, isDirectory, forceDuplicate);
  if (result.status === "same-folder") {
    showToast(langText("Element już znajduje się w tym folderze.", "This item is already in that folder."));
    return;
  }
  await updateProjectTree();
  markTreeClipboardState();
  markProjectTreeSelection(documentState.currentPath);
  if (graphShown()) void buildGraph();
  showToast(result.status === "moved"
    ? `${langText("Przeniesiono", "Moved")}: ${basename(result.destination)}`
    : `${langText("Utworzono kopię", "Created copy")}: ${basename(result.destination)}`);
  announceReferenceUpdate();
}
