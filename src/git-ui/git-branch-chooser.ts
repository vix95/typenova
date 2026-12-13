/** The chooser of branches in the view of the changes: switch to another branch, or make a new one. Opened from the menu of the view. */
import { showToast } from "../ui/toast";
import { button, el } from "../editor/bookmark-browser";
import { langText } from "../i18n/language";
import { refreshProjectTree } from "../project/project-tree-sync";
import { appAlert } from "../ui/dialogs";
import { ICONS } from "../ui/icons";
import { askForName } from "../ui/name-dialog";
import { gitSwitch, type GitBranch } from "./git-api";
import { reloadOpenDocumentsInside, unsavedDocumentsInside } from "./git-documents";

export interface BranchChooserOptions {
  repo: string;
  branches: readonly GitBranch[];
  busy: boolean;
  /** Runs an action on the repository with the buttons off, and shows its failure. */
  run: (action: () => Promise<void>) => Promise<void>;
  onClose: () => void;
}

async function switchBranch(options: BranchChooserOptions, target: string, mode: "local" | "new" | "track"): Promise<void> {
  const unsaved = unsavedDocumentsInside(options.repo);
  if (unsaved.length) {
    void appAlert(langText(`Zapisz albo zamknij najpierw niezapisane dokumenty tego repozytorium: ${unsaved.join(", ")}. Przełączenie gałęzi zmienia pliki na dysku.`, `Save or close the unsaved documents of this repository first: ${unsaved.join(", ")}. Switching branches changes the files on disk.`));
    return;
  }
  await options.run(async () => {
    const now = await gitSwitch(options.repo, target, mode);
    options.onClose();
    const reload = await reloadOpenDocumentsInside(options.repo);
    await refreshProjectTree();
    const notes = [langText(`Gałąź: ${now}.`, `Branch: ${now}.`)];
    if (reload.reloaded) notes.push(langText(`Otwarte dokumenty wczytano ponownie: ${reload.reloaded}.`, `Open documents read again: ${reload.reloaded}.`));
    if (reload.missing.length) notes.push(langText(`Nie ma ich na tej gałęzi: ${reload.missing.join(", ")}.`, `Not on this branch: ${reload.missing.join(", ")}.`));
    showToast(notes.join(" "));
  });
}

function nameProblem(value: string): string | null {
  if (!value) return langText("Podaj nazwę.", "Enter a name.");
  return /[\s~^:?*[\\]|\.\.|^-|\/$|\.lock$/.test(value) ? langText("Ta nazwa nie jest dozwolona w Git.", "Git does not allow this name.") : null;
}

async function newBranch(options: BranchChooserOptions): Promise<void> {
  const name = await askForName({
    title: langText("Nowa gałąź", "New branch"), label: langText("Nazwa gałęzi (powstaje z bieżącej wersji)", "Branch name (created from the current version)"),
    confirmLabel: langText("Utwórz i przełącz", "Create and switch"), validate: nameProblem,
  });
  if (name) await switchBranch(options, name, "new");
}

/** The branches to offer: a remote one only when there is no local one of the same name. */
function offered(branches: readonly GitBranch[]): GitBranch[] {
  const local = new Set(branches.filter(branch => !branch.remote).map(branch => branch.name));
  return branches.filter(branch => !(branch.remote && (branch.name.endsWith("/HEAD") || local.has(branch.name.slice(branch.name.indexOf("/") + 1)))));
}

function branchRow(options: BranchChooserOptions, branch: GitBranch): HTMLElement {
  const choose = el("button", "side-row git-chooser-choice");
  choose.type = "button";
  choose.disabled = branch.current || options.busy;
  if (branch.current) choose.setAttribute("aria-current", "true");
  choose.insertAdjacentHTML("afterbegin", branch.current ? ICONS.check : ICONS.currentBranch);
  choose.append(el("span", "git-chooser-name", branch.name));
  if (branch.remote) choose.append(el("small", "", langText("zdalna", "remote")));
  choose.addEventListener("click", () => void switchBranch(options, branch.name, branch.remote ? "track" : "local"));
  return choose;
}

export function branchChooser(options: BranchChooserOptions): HTMLElement {
  const box = el("div", "git-chooser");
  const head = el("div", "side-label git-chooser-head", langText("Gałęzie", "Branches"));
  head.append(button("icon-button", "close", langText("Zamknij listę gałęzi", "Close the list of branches"), options.onClose));
  const filter = el("input", "git-chooser-filter");
  filter.type = "search";
  filter.placeholder = langText("Szukaj gałęzi", "Find a branch");
  filter.setAttribute("aria-label", filter.placeholder);
  const list = el("div", "git-chooser-list");
  const draw = (): void => {
    const wanted = filter.value.trim().toLocaleLowerCase();
    const rows = offered(options.branches).filter(branch => branch.name.toLocaleLowerCase().includes(wanted)).map(branch => branchRow(options, branch));
    list.replaceChildren(...(rows.length ? rows : [el("p", "muted", langText("Nie ma takiej gałęzi.", "No such branch."))]));
  };
  filter.addEventListener("input", draw);
  draw();
  const create = button("side-row git-chooser-new", "plus", langText("Nowa gałąź…", "New branch…"), () => void newBranch(options), true);
  create.disabled = options.busy;
  box.append(head, filter, list, create);
  return box;
}
