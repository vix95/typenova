/** Aliases of the project folders in the tree: `CV-prep (my notes)`, the alias in italics. An alias is kept in the folder's `typenova.config.json`; nothing on disk is renamed. */
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { basename } from "../filesystem/path-utils";
import { normalizedFsPath } from "../filesystem/project-tree-operations";
import { langText } from "../i18n/language";
import { askForName } from "../ui/name-dialog";
import { showToast } from "../ui/toast";
import { ProjectConfigUnreadable, readProjectConfig, updateProjectConfig } from "./project-config";
import { aliasOfConfig, cleanAlias, MAX_ALIAS_LENGTH, withAlias } from "./root-alias-model";

/** The aliases as last read or written, by folder. */
const aliases = new Map<string, string>();
/** Grows with every alias the person sets, so that a reading that began before does not bring the old one back. */
let edits = 0;

export const rootAlias = (root: string): string => aliases.get(normalizedFsPath(root)) ?? "";

/** Writes the name of a project folder, and its alias after it, into an element of the tree. */
export function showRootName(element: HTMLElement, root: string): void {
  const alias = rootAlias(root);
  element.replaceChildren(basename(root));
  if (!alias) return;
  const note = document.createElement("em");
  note.className = "tree-root-alias";
  note.textContent = `(${alias})`;
  element.append(" ", note);
}

/** The tooltip of a project folder: its path, and the alias (the row may be too narrow to show it whole). */
export function rootTitle(root: string): string {
  const alias = rootAlias(root);
  return alias ? `${root} (${alias})` : root;
}

/** Writes the names again on what is drawn: the rows of the folders, or the heading of a tree with a single folder. */
function paintRootNames(): void {
  for (const row of Array.from($("projectFiles").querySelectorAll<HTMLElement>('.tree-entry[data-project-root="true"]'))) {
    const root = row.dataset.filePath ?? "", label = row.querySelector<HTMLElement>(".tree-entry-label");
    if (label) showRootName(label, root);
    row.title = rootTitle(root);
  }
  const roots = documentState.projectRoots;
  if (roots.length !== 1) return;
  showRootName($("projectName"), roots[0]);
  $("projectName").title = rootTitle(roots[0]);
}

/** Reads the aliases of the open folders from their config files (they may have changed outside the program) and shows what is new. A file that cannot be read now changes nothing. */
export async function refreshRootAliases(): Promise<void> {
  const before = edits;
  const roots = [...documentState.projectRoots];
  const reads = await Promise.all(roots.map(readProjectConfig));
  if (before !== edits) return;
  let changed = false;
  roots.forEach((root, index) => {
    const read = reads[index];
    if (read.kind === "unavailable") return;
    const alias = read.kind === "found" ? aliasOfConfig(read.config) : "";
    if (alias === rootAlias(root)) return;
    aliases.set(normalizedFsPath(root), alias);
    changed = true;
  });
  if (changed) paintRootNames();
}

/** Saves the alias of a folder ("" removes it) and shows it; when it cannot be saved the tree keeps the old one and a message says why. */
export async function setRootAlias(root: string, alias: string): Promise<void> {
  try { await updateProjectConfig(root, config => withAlias(config, alias)); }
  catch (error) {
    showToast(error instanceof ProjectConfigUnreadable
      ? langText("Plik typenova.config.json w tym folderze nie jest plikiem konfiguracji, więc aliasu nie zapisano.", "The typenova.config.json file in this folder is not a config file, so the alias was not saved.")
      : langText("Nie można zapisać aliasu w pliku typenova.config.json tego folderu.", "The alias could not be saved in the typenova.config.json file of this folder."));
    return;
  }
  edits++;
  aliases.set(normalizedFsPath(root), cleanAlias(alias));
  paintRootNames();
  const name = basename(root);
  showToast(alias ? langText(`Zapisano alias folderu ${name}`, `Saved the alias of the folder ${name}`) : langText(`Usunięto alias folderu ${name}`, `Removed the alias of the folder ${name}`));
}

/** Asks for the alias of a folder and saves it. */
export async function promptForRootAlias(root: string): Promise<void> {
  const current = rootAlias(root), name = basename(root);
  const alias = await askForName({
    title: current ? langText("Zmień alias", "Edit alias") : langText("Dodaj alias", "Add alias"),
    label: langText(`Alias folderu „${name}” (nazwa na dysku się nie zmieni)`, `Alias of the folder “${name}” (its name on disk stays the same)`),
    initialValue: current,
    confirmLabel: langText("Zapisz", "Save"),
    validate: text => {
      const clean = cleanAlias(text);
      if (!clean) return langText("Wpisz alias.", "Enter an alias.");
      return clean.length > MAX_ALIAS_LENGTH ? langText(`Alias może mieć najwyżej ${MAX_ALIAS_LENGTH} znaków.`, `An alias can have at most ${MAX_ALIAS_LENGTH} characters.`) : null;
    },
  });
  if (alias !== null && cleanAlias(alias) !== current) await setRootAlias(root, alias);
}

export function installRootAliases(): void {
  // Coming back to the program: a config file may have been changed by another window, by hand or by a pull.
  window.addEventListener("focus", () => void refreshRootAliases());
}
