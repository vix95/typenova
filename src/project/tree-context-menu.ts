/** Project tree context menu and its file operations (open, new file, delete, copy, cut, paste). */
import { chooseForComparing, chosenForComparing, compareWithChosen } from "../documents/compare-view";
import { addHidden, incognitoOn } from "../privacy/incognito";
import { aiEnabled } from "../ai/ai-enabled";
import { pasteSystemFiles, systemClipboardFiles, systemFilesAreNewer } from "./system-clipboard";
import { normalizedFsPath, pathIsInside, parentPath } from "../filesystem/project-tree-operations";
import { basename, isEditableTextFile, isMarkdownPath, isViewerFile } from "../filesystem/path-utils";
import { moveActiveTabBeside } from "../documents/groups";
import { openViewerFile } from "../preview/open-media";
import { exists, mkdir, writeTextFile } from "@tauri-apps/plugin-fs";
import { BinaryFileError, loadTextFile } from "../filesystem/text-io";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { copyTextToClipboard } from "../preview/code-blocks";
import { runFolderTask } from "../ai/chat-panel";
import { askForName, selectBaseName } from "../ui/name-dialog";
import { fileNameProblem } from "../editor/image-paste-dialog";
import { join } from "@tauri-apps/api/path";
import { $ } from "../app/dom";
import { graphShown } from "../app/sidebar";
import { documentState } from "../documents/document-state";
import { openTextInTab } from "../documents/file-actions";
import { isDataFile, openInDataViewer, openLargeDataFile } from "../data/data-open";
import { removeTabs, saveActiveTab } from "../documents/tabs";
import { buildGraph } from "../graph-ui/indexing";
import { langText } from "../i18n/language";
import { isFilesystemScopeError, markTreeClipboardState, performTreeMoveOrCopy, performTreeRename, projectTreeController, projectTreeState, setTreeClipboard } from "./project-tree-ops";
import { addProjectFolder, openProject, removeProjectFolder, updateProjectTree } from "./project-tree-view";
import { canMoveRoot, moveRoot, type RootMove } from "./root-order";
import { promptForRootAlias, rootAlias, setRootAlias } from "./root-alias";
import { isOpenProjectRoot, projectRootFor } from "./project-roots";
import { refreshProjectTree } from "./project-tree-sync";
import { appAlert, appConfirm } from "../ui/dialogs";
import { showToast } from "../ui/toast";
import { renameBookmarkPaths } from "../editor/bookmarks";
import { renameHighlightPaths } from "../editor/highlights";

export function treeContextMenuElement() {
  let menu = document.getElementById("treeContextMenu") as HTMLDivElement | null;
  if (menu) return menu;
  menu = document.createElement("div"); menu.id = "treeContextMenu"; menu.className = "context-menu tree-context-menu"; menu.hidden = true; menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", langText("Operacje na plikach", "File operations"));
  document.body.append(menu);
  return menu;
}
/** The entries that change the order of the folders of a tree with several of them. */
const ROOT_MOVES: readonly (readonly [RootMove, string, string, string])[] = [
  ["up", "Przenieś wyżej", "Move up", "Alt+↑"],
  ["down", "Przenieś niżej", "Move down", "Alt+↓"],
  ["top", "Przenieś na górę", "Move to the top", "Alt+Shift+↑"],
  ["bottom", "Przenieś na dół", "Move to the bottom", "Alt+Shift+↓"],
];

export function showTreeContextMenu(event: MouseEvent, row: HTMLElement | null, isRoot = false) {
  event.preventDefault(); event.stopPropagation();
  const menu = treeContextMenuElement();
  // A top-level folder of a multi-folder tree is a normal directory row flagged as a project root.
  const rootRow = row?.dataset.projectRoot === "true";
  isRoot = isRoot || rootRow;
  // Blank area of a tree with several folders: no single folder is meant, so the menu only offers the refresh.
  const refreshOnly = !row && isRoot && documentState.projectRoots.length > 1;
  const path = refreshOnly ? "" : (row?.dataset.filePath || (isRoot ? (documentState.projectRoot || "") : ""));
  const isDirectory = isRoot || row?.dataset.entryType === "directory";
  if (!path && !refreshOnly) return;
  projectTreeState.contextTarget = path ? { path, isDirectory, isRoot } : null;
  menu.replaceChildren();
  const add = (label: string, action: string, opts: { disabled?: boolean; danger?: boolean; shortcut?: string } = {}) => {
    const b = document.createElement("button"); b.type = "button"; b.role = "menuitem"; b.dataset.treeContext = action; b.textContent = label; b.disabled = !!opts.disabled; if (opts.danger) b.classList.add("danger-action"); if (action === "delete") b.dataset.tooltipDisabled = "true";
    if (opts.shortcut) { const k = document.createElement("kbd"); k.textContent = opts.shortcut; b.append(k); }
    menu.append(b); return b;
  };
  if (!refreshOnly) {
    if (!isRoot) add(langText("Otwórz", "Open"), "open");
    if (!isRoot && !isDirectory && isEditableTextFile(path)) add(langText("Otwórz obok", "Open beside"), "open-beside");
    if (!isRoot && !isDirectory && isMarkdownPath(path)) add(langText("Otwórz podgląd obok", "Open the preview beside"), "preview-beside");
    if (!isRoot && !isDirectory && isDataFile(path)) add(langText("Podgląd danych…", "Data view…"), "data-view");
    if (!isRoot && !isDirectory && isEditableTextFile(path)) {
      const other = chosenForComparing();
      if (other && normalizedFsPath(other) !== normalizedFsPath(path)) add(langText(`Porównaj z ${basename(other)}`, `Compare with ${basename(other)}`), "compare-with");
      add(langText("Wybierz do porównania", "Choose for comparing"), "compare-choose");
    }
    add(langText("Nowy plik…", "New file…"), "new-file");
  add(langText("Nowy folder…", "New folder…"), "new-folder");
    if (isDirectory && aiEnabled()) {
      add(langText("Podsumuj folder (AI)", "Summarize folder (AI)"), "ai-summary");
      add(langText("Znajdź sprzeczności (AI)", "Find contradictions (AI)"), "ai-contradictions");
    }
    {
      const hr = document.createElement("hr"); menu.append(hr);
    }
    if (!isRoot) {
      add(langText("Kopiuj", "Copy"), "copy", { shortcut: "Ctrl+C" });
      add(langText("Wytnij", "Cut"), "cut", { shortcut: "Ctrl+X" });
      add(langText("Duplikuj", "Duplicate"), "duplicate");
      add(langText("Zmień nazwę…", "Rename…"), "rename", { shortcut: "F2" });
      const hr = document.createElement("hr"); menu.append(hr);
    }
    const paste = add(langText("Wklej", "Paste"), "paste", { disabled: !projectTreeState.clipboard, shortcut: "Ctrl+V" });
    // Files copied in the system file manager can be pasted too; whether there are any is only known asynchronously.
    if (paste.disabled) void systemClipboardFiles().then(files => { if (files.names.length && menu && !menu.hidden) paste.disabled = false; });
    if (!isRoot) { const hr = document.createElement("hr"); menu.append(hr); add(langText("Usuń", "Delete"), "delete", { danger: true, shortcut: "Delete" }); }
    if (isRoot) {
      const hr = document.createElement("hr"); menu.append(hr);
      add(rootAlias(path) ? langText("Zmień alias…", "Edit alias…") : langText("Dodaj alias…", "Add alias…"), "root-alias");
      if (rootAlias(path)) add(langText("Usuń alias", "Remove alias"), "root-alias-remove");
    }
    if (rootRow) {
      const hr = document.createElement("hr"); menu.append(hr);
      for (const [move, pl, en, shortcut] of ROOT_MOVES) add(langText(pl, en), `root-${move}`, { disabled: !canMoveRoot(path, move), shortcut });
    }
    if (rootRow) { const hr = document.createElement("hr"); menu.append(hr); add(langText("Usuń folder z drzewa", "Remove folder from tree"), "remove-root"); }
    { const hr = document.createElement("hr"); menu.append(hr); add(langText("Pokaż w eksploratorze", "Show in file explorer"), "reveal"); add(langText("Kopiuj pełną ścieżkę", "Copy full path"), "copy-path"); add(langText("Ukrywaj w trybie incognito", "Hide in the incognito mode"), "incognito-hide"); }
  }
  { if (!refreshOnly) { const hr = document.createElement("hr"); menu.append(hr); } add(langText("Dodaj folder do obszaru roboczego…", "Add folder to workspace…"), "add-folder"); add(langText("Odśwież", "Refresh"), "refresh", { shortcut: "F5" }); }
  menu.hidden = false; menu.style.visibility = "hidden"; menu.style.left = "0px"; menu.style.top = "0px";
  requestAnimationFrame(() => {
    const rect = menu!.getBoundingClientRect();
    menu!.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8))}px`;
    menu!.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8))}px`;
    menu!.style.visibility = "visible";
    (menu!.querySelector("button:not(:disabled)") as HTMLButtonElement | null)?.focus({ preventScroll: true });
  });
}
/** Asks, moves a file or a folder of an open project to the trash of the system and closes its documents. Where the trash does not take it, deleting it for good is asked about on its own. */
export async function deleteProjectEntry(path: string, isDirectory: boolean) {
  if (!documentState.projectRoots.length || !path || isOpenProjectRoot(path)) return;
  saveActiveTab();
  const affected = documentState.tabs.filter(tab => !!tab.path && (normalizedFsPath(tab.path) === normalizedFsPath(path) || (isDirectory && pathIsInside(path, tab.path))));
  const unsaved = affected.filter(tab => tab.id === documentState.activeTabId ? documentState.dirty : tab.dirty);
  const itemName = basename(path);
  const itemDescription = isDirectory ? langText("folder wraz z całą zawartością", "folder and all of its contents") : langText("plik", "file");
  const warning = unsaved.length ? `

${langText(`Zamknięte zostaną też otwarte dokumenty (${unsaved.length}) z niezapisanymi zmianami.`, `This will also close ${unsaved.length} open document(s) with unsaved changes.`)}` : "";
  if (!await appConfirm(langText(`Przenieść do kosza ${itemDescription} „${itemName}”?`, `Move the ${itemDescription} “${itemName}” to the trash?`) + warning, { confirmLabel: langText("Przenieś do kosza", "Move to the trash"), primaryAction: "cancel" })) return;
  let forGood = false;
  try { await projectTreeController.remove(path, isDirectory); }
  catch (error) {
    if (!await appConfirm(langText(`Nie można przenieść „${itemName}” do kosza: ${String(error)}\n\nUsunąć na stałe? Tego nie można cofnąć.`, `“${itemName}” cannot be moved to the trash: ${String(error)}\n\nDelete it for good? This cannot be undone.`), { confirmLabel: langText("Usuń na stałe", "Delete for good"), primaryAction: "cancel" })) return;
    await projectTreeController.remove(path, isDirectory, true);
    forGood = true;
  }
  removeTabs(new Set(affected.map(tab => tab.id)));
  await updateProjectTree(); markTreeClipboardState();
  if (graphShown()) void buildGraph();
  showToast(`${forGood ? langText("Usunięto na stałe", "Deleted for good") : langText("Przeniesiono do kosza", "Moved to the trash")}: ${itemName}`);
}
/** Asks for a name and creates a folder inside `directoryPath` (which must be inside an open project folder). */
/** Asks for a new name and renames the entry; a document takes its config file along. */
async function promptAndRenameProjectEntry(path: string, isDirectory: boolean): Promise<void> {
  const current = basename(path);
  const name = await askForName({
    title: langText("Zmień nazwę", "Rename"),
    label: langText(`Nowa nazwa dla „${current}”`, `New name for “${current}”`),
    initialValue: current,
    confirmLabel: langText("Zmień", "Rename"),
    isFileName: !isDirectory,
    validate: async candidate => {
      const problem = fileNameProblem(candidate);
      if (problem) return problem;
      if (candidate === current) return null;
      const target = await join(parentPath(path), candidate);
      const caseOnly = candidate.toLowerCase() === current.toLowerCase();
      return !caseOnly && await exists(target) ? langText("Element o tej nazwie już istnieje.", "An item with this name already exists.") : null;
    },
  });
  if (!name || name === current) return;
  // The controller renames the document's config file (and a former bookmarks file) with it.
  const renamed = await performTreeRename(path, name, isDirectory);
  // After the files moved: the bookmarks follow the new path and read their file from its new place.
  renameBookmarkPaths(path, renamed);
  renameHighlightPaths(path, renamed);
}

async function promptAndCreateProjectFolder(directoryPath: string): Promise<void> {
  if (!directoryPath || !projectRootFor(directoryPath)) {
    showToast(langText("Folder docelowy musi znajdować się w otwartym projekcie.", "The destination folder must be inside the open project."));
    return;
  }
  const name = await askForName({
    title: langText("Nowy folder", "New folder"),
    label: langText(`Nazwa folderu w „${basename(directoryPath)}”`, `Folder name in “${basename(directoryPath)}”`),
    validate: async candidate => fileNameProblem(candidate) ?? (await exists(await join(directoryPath, candidate)) ? langText("Element o tej nazwie już istnieje.", "An item with this name already exists.") : null),
  });
  if (!name) return;
  const created = await join(directoryPath, name);
  if (!projectRootFor(created)) throw new Error(langText("Ścieżka folderu wychodzi poza projekt.", "The folder path escapes the project folder."));
  await mkdir(created);
  projectTreeState.expandedFolders.add(directoryPath);
  await refreshProjectTree();
  showToast(`${langText("Utworzono folder", "Created folder")}: ${name}`);
}
async function promptAndCreateProjectFile(directoryPath: string): Promise<string | null> {
  if (!directoryPath || !projectRootFor(directoryPath)) {
    showToast(langText("Folder docelowy musi znajdować się w otwartym projekcie.", "The destination folder must be inside the open project."));
    return null;
  }
  const dialog = $("newProjectFileDialog") as HTMLDialogElement;
  const form = $("newProjectFileForm") as HTMLFormElement;
  const input = $("newProjectFileName") as HTMLInputElement;
  const location = $("newProjectFileLocation") as HTMLElement;
  const errorMessage = $("newProjectFileError") as HTMLElement;
  const cancel = $("newProjectFileCancel") as HTMLButtonElement;
  const createButton = $("newProjectFileCreate") as HTMLButtonElement;
  input.value = "Untitled.md";
  input.removeAttribute("aria-invalid");
  errorMessage.hidden = true;
  errorMessage.textContent = "";
  location.textContent = `${langText("Folder docelowy:", "Destination folder:")} ${directoryPath}`;
  createButton.disabled = false;
  let createdPath: string | null = null;

  return await new Promise<string | null>(resolve => {
    let busy = false;
    const showValidation = (message: string) => {
      errorMessage.textContent = message;
      errorMessage.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.focus(); selectBaseName(input);
    };
    const cleanup = () => {
      form.removeEventListener("submit", onSubmit);
      cancel.removeEventListener("click", onCancel);
      dialog.removeEventListener("close", onClose);
    };
    const onClose = () => { cleanup(); resolve(createdPath); };
    const onCancel = () => dialog.close("cancel");
    const onSubmit = async (event: SubmitEvent) => {
      event.preventDefault();
      if (busy) return;
      const name = input.value.trim();
      const invalidWindowsName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(name);
      if (!name || name === "." || name === ".." || name.length > 255 || /[<>:"\/\\|?*\u0000-\u001f]/.test(name) || /[ .]$/.test(name) || invalidWindowsName) {
        showValidation(langText("Podaj prawidłową nazwę pliku. Nie używaj separatorów ścieżki ani znaków <> : \" / \\ | ? *. ", "Enter a valid filename. Do not use path separators or the characters <> : \" / \\ | ? *. "));
        return;
      }
      if (!isEditableTextFile(name)) {
        showValidation(langText("Podaj rozszerzenie pliku tekstowego obsługiwane przez TypeNova (np. .md, .txt, .ts).", "Use a text-file extension supported by TypeNova (for example .md, .txt, .ts)."));
        return;
      }
      busy = true; createButton.disabled = true; input.removeAttribute("aria-invalid"); errorMessage.hidden = true;
      try {
        if (!projectRootFor(directoryPath)) throw new Error(langText("Folder docelowy znajduje się poza projektem.", "The destination folder is outside the project."));
        if (!await exists(directoryPath)) throw new Error(langText("Folder docelowy już nie istnieje.", "The destination folder no longer exists."));
        const candidate = await join(directoryPath, name);
        if (!projectRootFor(candidate)) throw new Error(langText("Ścieżka pliku wychodzi poza projekt.", "The file path escapes the project folder."));
        if (await exists(candidate)) {
          showValidation(langText("Plik o tej nazwie już istnieje. Wybierz inną nazwę.", "A file with that name already exists. Choose another name."));
          return;
        }
        await writeTextFile(candidate, "");
        createdPath = candidate;
        dialog.close("created");
      } catch (cause) {
        const message = isFilesystemScopeError(cause)
          ? langText("Brak dostępu do folderu projektu. Otwórz folder projektu ponownie, aby przywrócić uprawnienia.", "Project folder access is unavailable. Reopen the project folder to restore permissions.")
          : `${langText("Nie udało się utworzyć pliku", "Could not create file")}: ${String(cause)}`;
        showValidation(message);
      } finally {
        busy = false;
        if (dialog.open) createButton.disabled = false;
      }
    };
    form.addEventListener("submit", onSubmit);
    cancel.addEventListener("click", onCancel);
    dialog.addEventListener("close", onClose);
    dialog.showModal();
    requestAnimationFrame(() => { input.focus(); selectBaseName(input); });
  });
}
/** Counts the requests to open a file, so that of several files clicked quickly the last one is shown, however long each takes to read. */
let openRequests = 0;

/** Opens an entry of the project tree. `clicks` is the number of mouse clicks in a row (0 for the keyboard and the menu): one only shows a text file (see `preview-tab.ts`), two open it to stay, in both cases in the place of the file looked at before. */
export async function openProjectTreeEntry(path: string, isDirectory: boolean, clicks = 0) {
  if (isDirectory) {
    const row = Array.from(document.querySelectorAll<HTMLElement>("#projectFiles .tree-entry"))
      .find(candidate => normalizedFsPath(candidate.dataset.filePath || "") === normalizedFsPath(path));
    if (!row) { showToast(langText("Nie znaleziono folderu w drzewie projektu.", "Could not find the folder in the project tree.")); return; }
    const child = row.nextElementSibling as HTMLElement | null;
    // Opening a folder means ensuring it is expanded; do not collapse an already-open folder.
    if (child?.hidden) row.click();
    row.focus({ preventScroll: true });
    return;
  }
  if (isViewerFile(basename(path))) { await openViewerFile(path); return; }
  if (!isEditableTextFile(basename(path))) {
    showToast(langText("TypeNova nie może otworzyć tego pliku.", "TypeNova cannot open this file."));
    return;
  }
  if (await openLargeDataFile(path)) return;
  const request = ++openRequests, preview = clicks === 1;
  try {
    const loaded = await loadTextFile(path);
    if (preview && request !== openRequests) return;
    openTextInTab(path, loaded.text, loaded, { preview, replacePreview: clicks > 0 });
  } catch (error) {
    if (error instanceof BinaryFileError) {
      showToast(langText("Ten plik nie jest tekstowy, więc nie można go otworzyć w edytorze.", "This file is not text, so it cannot be opened in the editor."));
    } else if (isFilesystemScopeError(error)) {
      await appAlert(langText("TypeNova nie ma aktualnego dostępu do folderu projektu. Wybierz folder projektu ponownie, aby przywrócić dostęp.", "TypeNova no longer has access to the project folder. Choose the project folder again to restore access."));
      await openProject();
    } else {
      await appAlert(`${langText("Nie udało się otworzyć pliku", "Could not open file")}: ${String(error)}`);
    }
  }
}
/** Pastes into a folder what was copied last: files from the system file manager, or what was copied inside the tree. */
async function pasteIntoFolder(folder: string): Promise<void> {
  const system = await systemClipboardFiles();
  if (systemFilesAreNewer(system, !!projectTreeState.clipboard)) {
    if (!projectRootFor(folder)) { showToast(langText("Folder docelowy musi znajdować się w otwartym projekcie.", "The destination folder must be inside the open project.")); return; }
    const created = await pasteSystemFiles(folder);
    projectTreeState.expandedFolders.add(folder);
    await refreshProjectTree();
    showToast(created.length === 1 ? `${langText("Wklejono", "Pasted")}: ${basename(created[0])}` : `${langText("Wklejono elementów", "Items pasted")}: ${created.length}`);
    return;
  }
  if (projectTreeState.clipboard) await handleTreeContextAction("paste-internal");
  else showToast(langText("W schowku nie ma plików do wklejenia.", "There are no files on the clipboard to paste."));
}

export async function handleTreeContextAction(action: string) {
  const target = projectTreeState.contextTarget;
  const menu = treeContextMenuElement(); menu.hidden = true;
  if (action === "refresh") { await refreshProjectTree(); return; }
  if (action === "add-folder") { await addProjectFolder(); return; }
  if (!target) return;
  const { path, isDirectory, isRoot } = target;
  const destinationFolder = isRoot ? path : (isDirectory ? path : parentPath(path));
  try {
    const rootMove = ROOT_MOVES.find(([move]) => action === `root-${move}`)?.[0];
    if (action === "remove-root") await removeProjectFolder(path);
    else if (action === "root-alias" && isRoot) await promptForRootAlias(path);
    else if (action === "root-alias-remove" && isRoot) await setRootAlias(path, "");
    else if (rootMove) await moveRoot(path, rootMove);
    else if (action === "open" && !isRoot) await openProjectTreeEntry(path, isDirectory);
    else if ((action === "open-beside" || action === "preview-beside") && !isRoot && !isDirectory) { await openProjectTreeEntry(path, false); moveActiveTabBeside(action === "preview-beside"); }
    else if (action === "data-view" && !isRoot) await openInDataViewer(path);
    else if (action === "compare-choose" && !isDirectory) chooseForComparing(path);
    else if (action === "compare-with" && !isDirectory) await compareWithChosen(path);
    else if (action === "ai-summary" && isDirectory) runFolderTask("summary", path);
    else if (action === "ai-contradictions" && isDirectory) runFolderTask("contradictions", path);
    else if (action === "new-file") {
      const createdPath = await promptAndCreateProjectFile(destinationFolder);
      if (!createdPath) return;
      projectTreeState.expandedFolders.add(destinationFolder);
      try { await updateProjectTree(); }
      catch (error) { showToast(`${langText("Plik utworzono, ale nie udało się odświeżyć drzewa", "File created, but the project tree could not refresh")}: ${String(error)}`); }
      openTextInTab(createdPath, "");
      if (graphShown()) void buildGraph();
      showToast(`${langText("Utworzono plik", "Created file")}: ${basename(createdPath)}`);
    }
    else if (action === "new-folder") await promptAndCreateProjectFolder(destinationFolder);
    else if (action === "copy" || action === "cut") setTreeClipboard(path, action, isDirectory);
    else if (action === "duplicate") await performTreeMoveOrCopy(path, parentPath(path), "copy", isDirectory, true);
    else if (action === "delete" && !isRoot) await deleteProjectEntry(path, isDirectory);
    else if (action === "rename" && !isRoot) await promptAndRenameProjectEntry(path, isDirectory);
    else if (action === "reveal") await revealItemInDir(path);
    else if (action === "incognito-hide") { addHidden(path); showToast(incognitoOn() ? langText("Ukryto. Tryb incognito jest włączony.", "Hidden. The incognito mode is on.") : langText("Dodano do ukrywanych. Pokaże się dopiero w trybie incognito.", "Added to the hidden ones. It is hidden once the incognito mode is on.")); }
    else if (action === "copy-path") showToast(await copyTextToClipboard(path) ? `${langText("Skopiowano ścieżkę", "Path copied")}: ${path}` : langText("Nie udało się skopiować ścieżki.", "Could not copy the path."));
    else if (action === "paste") await pasteIntoFolder(destinationFolder);
    else if (action === "paste-internal" && projectTreeState.clipboard) {
      const clipboard = { ...projectTreeState.clipboard };
      await performTreeMoveOrCopy(clipboard.path, destinationFolder, clipboard.operation, clipboard.isDirectory, false);
      if (clipboard.operation === "cut") projectTreeController.clearClipboard();
      markTreeClipboardState();
    }
  } catch (error) {
    const raw = String(error);
    const friendly = isFilesystemScopeError(error)
      ? langText("Brak dostępu do folderu. Wybierz ponownie folder projektu, aby przywrócić uprawnienia.", "Folder access is no longer available. Choose the project folder again to restore permissions.")
      : raw.includes("already exists") || raw.includes("już istnieje")
        ? langText("Element o tej nazwie już istnieje.", "An item with this name already exists.")
        : raw.includes("descendants") || raw.includes("podfolderu")
          ? langText("Nie można przenieść folderu do jego własnego podfolderu.", "A folder cannot be moved into one of its descendants.")
          : `${langText("Nie udało się wykonać operacji na pliku", "File operation failed")}: ${raw}`;
    showToast(friendly);
  }
}
