/** Opening a project folder and rendering the project tree. */
import { open } from "@tauri-apps/plugin-dialog";
import { normalizedFsPath } from "../filesystem/project-tree-operations";
import { basename, isEditableTextFile, isViewableImageFile, isViewerFile } from "../filesystem/path-utils";
import { readVisibleDir } from "./own-files-setting";
import { $ } from "../app/dom";
import { activeSidebarTab } from "../app/sidebar";
import { documentState } from "../documents/document-state";
import { persistGraphFileSelection, renderGraphFilterTree, setGraphFilesPanelOpen } from "../graph-ui/filter-panel";
import { graphWorkspaceController, graphUi } from "../graph-ui/graph-state";
import { buildGraph } from "../graph-ui/indexing";
import { langText } from "../i18n/language";
import { addProjectRoot, removeProjectRoot } from "../filesystem/project-roots";
import { isFilesystemScopeError, markTreeClipboardState, projectTreeController, projectTreeState } from "./project-tree-ops";
import { setProjectRoots } from "./project-roots";
import { refreshRootAliases, rootTitle, showRootName } from "./root-alias";
import { captureTreeBaseline } from "./project-tree-sync";
import { restoreExpandedFolders, saveExpandedFolders } from "./expanded-folders";
import { openProjectTreeEntry, showTreeContextMenu } from "./tree-context-menu";
import { installTreeDragDrop } from "./tree-drag-drop";
import { appAlert, appConfirm } from "../ui/dialogs";
import { showToast } from "../ui/toast";

/** Applies a new set of tree folders: resets what depended on the old set, then refreshes the tree and (when shown) the graph. */
export async function applyProjectRoots(roots: readonly string[], options: { resetGraphSelection: boolean; resetTransient: boolean }) {
  graphWorkspaceController.cancel();
  setProjectRoots(roots);
  if (options.resetTransient) { projectTreeController.resetTransientState(); markTreeClipboardState(); }
  if (options.resetGraphSelection || !roots.length) {
    graphUi.graphSelectedFiles = null; graphUi.graphAvailableFiles = []; localStorage.removeItem("typenova.brain.selectedFiles");
    setGraphFilesPanelOpen(false, false); renderGraphFilterTree(); persistGraphFileSelection();
  }
  graphUi.graphSections = []; graphUi.graphSectionGraphModel = null; graphUi.selectedGraphSection = null;
  ($("brainPreview") as HTMLElement).hidden = true; ($("brainPreviewResizer") as HTMLElement).hidden = true; $("brainView").classList.remove("has-preview");
  await renderProjectTree();
  if (activeSidebarTab === "brain") void buildGraph();
}

function reportOpenError(error: unknown) {
  const message = isFilesystemScopeError(error)
    ? langText("TypeNova nie ma aktualnego dostępu do wybranego folderu. Wybierz folder projektu ponownie.", "TypeNova no longer has access to this folder. Choose the project folder again.")
    : `${langText("Nie udało się otworzyć projektu", "Could not open project")}: ${String(error)}`;
  return appAlert(message);
}

/** Opens a folder as the only one in the tree; with several folders open the user is asked first because they are replaced. */
export async function openProject() {
  try {
    const open_ = documentState.projectRoots.length;
    if (open_ > 1) {
      const confirmed = await appConfirm(
        langText(`Otwarcie folderu zastąpi obecne drzewo (otwarte foldery: ${open_}). Kontynuować?`, `Opening a folder will replace the current tree (${open_} open folders). Continue?`),
        { confirmLabel: langText("Zastąp drzewo", "Replace tree") });
      if (!confirmed) return;
    }
    const chosen = await open({ directory: true, multiple: false, recursive: true });
    if (typeof chosen !== "string") return;
    const same = documentState.projectRoots.length === 1 && normalizedFsPath(documentState.projectRoots[0]) === normalizedFsPath(chosen);
    await applyProjectRoots([chosen], { resetGraphSelection: !same, resetTransient: !same });
  } catch (error) { await reportOpenError(error); }
}

/** Adds a folder to the tree next to the ones already open: asks which one with the folder dialog. */
export async function addProjectFolder() {
  try {
    const chosen = await open({ directory: true, multiple: false, recursive: true });
    if (typeof chosen === "string") await addProjectFolderPath(chosen);
  } catch (error) { await reportOpenError(error); }
}

/** Adds a known folder (chosen in the dialog or dropped from the file explorer) to the tree. */
export async function addProjectFolderPath(chosen: string) {
  try {
    const previous = documentState.projectRoots;
    const result = addProjectRoot(previous, chosen);
    if (result.status === "duplicate") { showToast(langText("Ten folder jest już w drzewie.", "This folder is already in the tree.")); return; }
    if (result.status === "inside") { showToast(langText(`Ten folder jest już częścią otwartego folderu: ${basename(result.existing)}.`, `This folder is already part of an open folder: ${basename(result.existing)}.`)); return; }
    if (result.status === "contains") { showToast(langText(`Ten folder zawiera otwarty folder (${basename(result.existing)}). Najpierw usuń go z drzewa.`, `This folder contains an open folder (${basename(result.existing)}). Remove that one from the tree first.`)); return; }
    // The folder that was added starts open, and so does the one that was the only folder until now (its content was on show, and it becomes a row of its own). The others stay as the person left them, open or closed.
    projectTreeState.expandedFolders.add(result.roots.find(root => !previous.some(old => normalizedFsPath(old) === normalizedFsPath(root))) ?? chosen);
    if (previous.length === 1) projectTreeState.expandedFolders.add(previous[0]);
    const first = previous.length === 0;
    await applyProjectRoots(result.roots, { resetGraphSelection: first, resetTransient: first });
  } catch (error) { await reportOpenError(error); }
}

/** Removes one folder from the tree (its files stay on disk); removing the last one closes the project. */
export async function removeProjectFolder(path: string) {
  const roots = removeProjectRoot(documentState.projectRoots, path);
  await applyProjectRoots(roots, { resetGraphSelection: !roots.length, resetTransient: !roots.length });
}

/** Closes every folder in the tree. */
export async function closeProject() { await applyProjectRoots([], { resetGraphSelection: true, resetTransient: true }); }
const CHEVRON_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5.5 3.5 4.5 4.5-4.5 4.5"/></svg>';
const FOLDER_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.75 4.25a1.25 1.25 0 0 1 1.25-1.25h3l1.5 1.5h5a1.25 1.25 0 0 1 1.25 1.25v5.75A1.25 1.25 0 0 1 12.5 12.75h-9.5a1.25 1.25 0 0 1-1.25-1.25z"/><path d="M1.9 6h11.9"/></svg>';
const FILE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.75h6l4 4v8.5H3z"/><path d="M9 1.75v4h4M5.25 8.5h5.5M5.25 11h5.5"/></svg>';

/** Row shown in place of a folder's content when it cannot be read, with a retry (or re-pick) action. */
function createTreeLoadErrorRow(error: unknown, retryLoad: () => Promise<void>): HTMLElement {
  const errorRow = document.createElement("div");
  errorRow.className = "tree-load-error";
  const scopeDenied = isFilesystemScopeError(error);
  const message = document.createElement("span");
  message.textContent = scopeDenied
    ? langText("TypeNova nie ma dostępu do tego folderu. Wybierz folder projektu ponownie.", "TypeNova cannot access this folder. Choose the project folder again.")
    : langText("Nie udało się odczytać zawartości folderu.", "Could not read this folder.");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "tree-retry";
  retry.textContent = scopeDenied ? langText("Wybierz folder", "Choose folder") : langText("Ponów", "Retry");
  retry.addEventListener("click", async (event) => {
    event.stopPropagation();
    if (scopeDenied) { await openProject(); return; }
    await retryLoad();
  });
  errorRow.append(message, retry);
  return errorRow;
}

/** Builds the (not yet attached) explorer row for one directory entry. */
function createTreeEntryRow(entry: { name: string; isDirectory?: boolean }, full: string, depth: number): { row: HTMLButtonElement; disclosure: HTMLElement } {
  const editable = !entry.isDirectory && isEditableTextFile(entry.name);
  const viewable = !entry.isDirectory && !editable && isViewerFile(entry.name);
  const row = document.createElement("button");
  row.type = "button";
  row.className = `tree-entry ${entry.isDirectory ? "tree-folder" : "tree-file"}${!entry.isDirectory && !editable && !viewable ? " tree-file-unsupported" : ""}`;
  row.style.paddingLeft = `${9 + depth * 14}px`;
  row.title = entry.isDirectory ? full : (editable || viewable ? full : `${full}\n${langText("TypeNova nie może otworzyć tego pliku.", "TypeNova cannot open this file.")}`);
  row.dataset.filePath = full;
  // Hovering an image shows a thumbnail next to its path in the tooltip.
  if (viewable && isViewableImageFile(entry.name) && !/\.tiff?$/i.test(entry.name)) row.dataset.tooltipImage = full; // the webview shows a thumbnail of the pictures it can decode
  row.dataset.entryType = entry.isDirectory ? "directory" : (editable ? "editable-file" : viewable ? "image-file" : "other-file");
  // Internal Project moves use pointer-driven drag handling; native HTML DnD is unreliable in WebView2.
  row.draggable = false;
  row.classList.toggle("active", !!documentState.currentPath && documentState.currentPath.replace(/\\/g, "/").toLowerCase() === full.replace(/\\/g, "/").toLowerCase());
  row.addEventListener("contextmenu", event => showTreeContextMenu(event, row));

  const disclosure = document.createElement("span");
  disclosure.className = `tree-disclosure${entry.isDirectory ? " folder-disclosure" : ""}`;
  if (entry.isDirectory) disclosure.innerHTML = CHEVRON_SVG;

  const icon = document.createElement("span");
  icon.className = `tree-entry-icon ${entry.isDirectory ? "folder-kind-icon" : "file-glyph"}`;
  icon.innerHTML = entry.isDirectory ? FOLDER_SVG : FILE_SVG;
  const label = document.createElement("span");
  label.className = "tree-entry-label";
  label.textContent = entry.name;
  row.append(disclosure, icon, label);
  return { row, disclosure };
}

const REMOVE_ROOT_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75"/></svg>';

/** Small remove-from-tree control shown at the end of a root row (the row itself is a button, so this is a role=button span). */
function createRemoveRootControl(root: string): HTMLElement {
  const control = document.createElement("span");
  const label = langText("Usuń folder z drzewa", "Remove folder from tree");
  control.className = "tree-root-remove"; control.setAttribute("role", "button"); control.tabIndex = 0;
  control.setAttribute("aria-label", `${label}: ${basename(root)}`); control.dataset.tooltip = label;
  control.innerHTML = REMOVE_ROOT_SVG;
  const remove = (event: Event) => { event.preventDefault(); event.stopPropagation(); void removeProjectFolder(root); };
  control.addEventListener("click", remove);
  control.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") remove(event); });
  return control;
}

/** `folder` and `name` joined with the separator the folder uses. Done here, not by the host: a call to the host per entry made listing a folder of thousands of files take seconds. */
function joinPath(folder: string, name: string): string {
  const separator = folder.includes("\\") || !folder.includes("/") ? "\\" : "/";
  return folder.endsWith("/") || folder.endsWith("\\") ? folder + name : folder + separator + name;
}

/** One collator for sorting names: `localeCompare` with a locale builds a new one on every call, which dominates the time of sorting a big folder. */
const nameCollator = new Intl.Collator("pl");

let renderChain: Promise<void> = Promise.resolve();

/** Draws the tree. Calls run one after another: a render clears the container and then appends rows after awaiting the folder listings, so two at once (quick clicks on expand/collapse, a refresh during one) would both append and duplicate every row. */
export function renderProjectTree(): Promise<void> {
  const run = renderChain.then(renderProjectTreeNow, renderProjectTreeNow);
  renderChain = run.catch(() => undefined);
  return run;
}

/** A drawn folder: its row and the element that holds its content (`data-path`, `data-depth`; `data-loaded` once read). */
function folderRow(parent: HTMLElement, name: string, full: string, depth: number, isProjectRoot: boolean, before: Node | null): { row: HTMLElement; child: HTMLElement; disclosure: HTMLElement } {
  const { row, disclosure } = createTreeEntryRow({ name, isDirectory: true }, full, depth);
  if (isProjectRoot) { row.dataset.projectRoot = "true"; row.classList.add("tree-project-root"); row.title = rootTitle(full); showRootName(row.querySelector<HTMLElement>(".tree-entry-label")!, full); row.append(createRemoveRootControl(full)); }
  const child = document.createElement("div");
  child.hidden = true;
  child.dataset.path = full;
  child.dataset.depth = String(depth + 1);
  parent.insertBefore(row, before); parent.insertBefore(child, before);
  row.addEventListener("click", async () => {
    if (child.hidden) {
      child.hidden = false;
      projectTreeState.expandedFolders.add(full);
      saveExpandedFolders();
      disclosure.classList.add("expanded");
      if (!child.dataset.loaded && await fillFolder(full, depth + 1, child)) child.dataset.loaded = "true";
    } else {
      child.hidden = true;
      projectTreeState.expandedFolders.delete(full);
      saveExpandedFolders();
      disclosure.classList.remove("expanded");
    }
  });
  return { row, child, disclosure };
}

/** Adds one folder row with its lazily loaded content (read at once when the folder was left open); `isProjectRoot` marks a top-level folder of a multi-folder tree. */
async function addDirectory(parent: HTMLElement, name: string, full: string, depth: number, isProjectRoot = false, before: Node | null = null): Promise<void> {
  const { child, disclosure } = folderRow(parent, name, full, depth, isProjectRoot, before);
  if (!projectTreeState.expandedFolders.has(full)) return;
  child.hidden = false; disclosure.classList.add("expanded");
  if (await fillFolder(full, depth + 1, child)) child.dataset.loaded = "true";
}

function addFile(parent: HTMLElement, entry: { name: string }, full: string, depth: number, before: Node | null): void {
  const { row } = createTreeEntryRow(entry, full, depth);
  parent.insertBefore(row, before);
  // One click shows the file as a preview, the second click of a double click makes it stay. Enter on a focused row has no click count and opens it to stay.
  row.addEventListener("click", event => void openProjectTreeEntry(full, false, event.detail));
}

const emptyRow = (depth: number): HTMLElement => {
  const empty = document.createElement("div");
  empty.className = "tree-empty";
  empty.style.paddingLeft = `${23 + depth * 14}px`;
  empty.textContent = langText("Pusty folder", "Empty folder");
  return empty;
};

/** The entries of a folder as the tree lists them: folders first, then by name. */
async function listFolder(path: string): Promise<{ name: string; isDirectory?: boolean }[]> {
  const entries: { name: string; isDirectory?: boolean }[] = await readVisibleDir(path);
  return entries.sort((a, b) => Number(!!b.isDirectory) - Number(!!a.isDirectory) || nameCollator.compare(a.name, b.name));
}

/** Draws the content of a folder that is empty on screen. False when it could not be read (a row says so, with a retry). */
async function fillFolder(path: string, depth: number, parent: HTMLElement): Promise<boolean> {
  let entries;
  try { entries = await listFolder(path); } catch (error) {
    parent.replaceChildren(createTreeLoadErrorRow(error, async () => { parent.replaceChildren(); if (await fillFolder(path, depth, parent)) parent.dataset.loaded = "true"; }));
    return false;
  }
  // Show every filesystem entry (including dotfiles and non-text formats), except TypeNova's own files while "Hide TypeNova's files" is on.
  parent.replaceChildren();
  if (!entries.length) { parent.append(emptyRow(depth)); return true; }
  // Every row is added at once, in order; the folders that were open are then read at the same time, not one after another.
  const expanding: Promise<void>[] = [];
  for (const entry of entries) {
    const full = joinPath(path, entry.name);
    if (entry.isDirectory) expanding.push(addDirectory(parent, entry.name, full, depth)); else addFile(parent, entry, full, depth, null);
  }
  await Promise.all(expanding);
  return true;
}

/**
 * Brings a drawn folder in line with the disk without drawing it again: the rows that stay are kept (with their open folders, the selection and the focus), new
 * entries are put in their place and the ones that are gone are taken out, so nothing on screen moves except what changed. A folder that cannot be read is left as it is.
 */
async function updateFolder(path: string, depth: number, parent: HTMLElement): Promise<void> {
  let entries;
  try { entries = await listFolder(path); } catch { return; }
  for (const note of Array.from(parent.querySelectorAll(":scope > .tree-empty, :scope > .tree-load-error"))) note.remove();
  const existing = new Map<string, { row: HTMLElement; child: HTMLElement | null }>();
  for (const row of Array.from(parent.querySelectorAll<HTMLElement>(":scope > .tree-entry"))) {
    const next = row.nextElementSibling as HTMLElement | null;
    const child = row.dataset.entryType === "directory" && next?.dataset.path !== undefined ? next : null;
    existing.set(`${row.dataset.entryType === "directory" ? "d" : "f"}:${normalizedFsPath(row.dataset.filePath ?? "")}`, { row, child });
  }
  // What is gone leaves first: otherwise every row after it would be moved (and a moved row loses the focus).
  const wanted = new Set(entries.map(entry => `${entry.isDirectory ? "d" : "f"}:${normalizedFsPath(joinPath(path, entry.name))}`));
  for (const [key, { row, child }] of existing) if (!wanted.has(key)) { row.remove(); child?.remove(); existing.delete(key); }
  let cursor: Node | null = parent.firstChild;
  const added: Promise<void>[] = [];
  for (const entry of entries) {
    const full = joinPath(path, entry.name);
    const key = `${entry.isDirectory ? "d" : "f"}:${normalizedFsPath(full)}`;
    const kept = existing.get(key);
    if (!kept) { if (entry.isDirectory) added.push(addDirectory(parent, entry.name, full, depth, false, cursor)); else addFile(parent, entry, full, depth, cursor); continue; }
    existing.delete(key);
    if (kept.row !== cursor) { parent.insertBefore(kept.row, cursor); if (kept.child) parent.insertBefore(kept.child, cursor); }
    cursor = (kept.child ?? kept.row).nextSibling;
    if (kept.child) added.push(applyOpenState(full, depth, kept.row, kept.child));
  }
  await Promise.all(added);
  if (!entries.length && !parent.firstChild) parent.append(emptyRow(depth));
}

/** Opens or closes a drawn folder as `expandedFolders` says (expand all, collapse all, the folders above the document in use), reading its content the first time. */
async function applyOpenState(full: string, depth: number, row: HTMLElement, child: HTMLElement): Promise<void> {
  const open = projectTreeState.expandedFolders.has(full);
  if (open === !child.hidden) return;
  child.hidden = !open;
  row.querySelector(".folder-disclosure")?.classList.toggle("expanded", open);
  if (open && !child.dataset.loaded && await fillFolder(full, depth + 1, child)) child.dataset.loaded = "true";
}

/** The drawn folders, as the tree shows them: the content of a single project folder, or of the folders below the rows. */
function drawnFolders(): { path: string; depth: number; parent: HTMLElement }[] {
  const root = $("projectFiles") as HTMLElement, roots = documentState.projectRoots;
  const found = Array.from(root.querySelectorAll<HTMLElement>("div[data-path][data-loaded]")).map(parent => ({ path: parent.dataset.path!, depth: Number(parent.dataset.depth ?? 0), parent }));
  return roots.length === 1 ? [{ path: roots[0], depth: 0, parent: root }, ...found] : found;
}

/** Whether the folder rows at the top of the tree are the open project folders, in their order (otherwise the tree is drawn again). */
function topRowsMatch(): boolean {
  const root = $("projectFiles") as HTMLElement, roots = documentState.projectRoots;
  if (!root.firstElementChild) return false;
  if (roots.length === 1) return root.dataset.single === normalizedFsPath(roots[0]);
  const shown = Array.from(root.querySelectorAll<HTMLElement>(":scope > .tree-entry")).map(row => normalizedFsPath(row.dataset.filePath ?? ""));
  return root.dataset.single === "" && shown.length === roots.length && shown.every((path, index) => path === normalizedFsPath(roots[index]));
}

async function updateProjectTreeNow(folders?: readonly string[]): Promise<void> {
  if (!topRowsMatch()) { await renderProjectTreeNow(); return; }
  // The top rows of a tree with several folders are opened or closed too.
  if (documentState.projectRoots.length > 1) {
    const root = $("projectFiles") as HTMLElement;
    for (const row of Array.from(root.querySelectorAll<HTMLElement>(":scope > .tree-entry"))) {
      const child = row.nextElementSibling as HTMLElement | null;
      if (child?.dataset.path !== undefined) await applyOpenState(row.dataset.filePath ?? "", 0, row, child);
    }
  }
  const wanted = folders ? new Set(folders.map(normalizedFsPath)) : null;
  // Top first: a folder that is gone takes its open sub-folders with it, and they are not read.
  for (const folder of drawnFolders()) if (folder.parent.isConnected && (!wanted || wanted.has(normalizedFsPath(folder.path)))) await updateFolder(folder.path, folder.depth, folder.parent);
  saveExpandedFolders();
  void captureTreeBaseline();
  void refreshRootAliases();
}

/** Brings the tree in line with the disk where it changed (all drawn folders, or only `folders`), without drawing it again; it is drawn again only when the project folders themselves changed. */
export function updateProjectTree(folders?: readonly string[]): Promise<void> {
  const run = renderChain.then(() => updateProjectTreeNow(folders), () => updateProjectTreeNow(folders));
  renderChain = run.catch(() => undefined);
  return run;
}

async function renderProjectTreeNow(): Promise<void> {
  const root = $("projectFiles") as HTMLElement;
  root.replaceChildren();
  const roots = documentState.projectRoots;
  const multiple = roots.length > 1;
  root.dataset.single = roots.length === 1 ? normalizedFsPath(roots[0]) : "";
  if (roots.length === 1) showRootName($("projectName"), roots[0]);
  else $("projectName").textContent = multiple ? langText(`Foldery (${roots.length})`, `Folders (${roots.length})`) : langText("Brak otwartego projektu", "No project open");
  $("projectName").title = roots.length === 1 ? rootTitle(roots[0]) : roots.join("\n");
  $("projectTree").hidden = !roots.length;
  $("fileEmptyState").hidden = !!roots.length;
  $("recentFiles").hidden = !!roots.length;
  if (!roots.length) return;
  restoreExpandedFolders();
  installTreeDragDrop();
  if (multiple) for (const folder of roots) await addDirectory(root, basename(folder), folder, 0, true);
  else await fillFolder(roots[0], 0, root);
  saveExpandedFolders();
  void captureTreeBaseline();
  void refreshRootAliases();
}
