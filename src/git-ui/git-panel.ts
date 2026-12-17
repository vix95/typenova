/** The view of the changes: what changed since the last version, a description, and one button that saves a version of the chosen files and sends it. Below it the last versions. The repository is the one the open document belongs to. */
import { $ } from "../app/dom";
import { openSidebarTab } from "../app/sidebar";
import { documentState } from "../documents/document-state";
import { showFileTab } from "../documents/file-navigation";
import { saveDocument } from "../documents/save-document";
import { button, el } from "../editor/bookmark-browser";
import { langText } from "../i18n/language";
import { appAlert } from "../ui/dialogs";
import { showToast } from "../ui/toast";
import { gitCommitStaged, gitLog, gitOverview, gitPush, gitStage, gitUnstage, gitWorkState, type GitCommit, type GitFileState, type GitOverview, type GitWorkState } from "./git-api";
import { branchChooser } from "./git-branch-chooser";
import { insideRepo, unsavedDocumentsInside } from "./git-documents";
import { relativeTime } from "./git-graph";
import { openGitHistory } from "./git-history";
import { defaultCommitMessage } from "./git-sync-model";
import { repositoryInUse } from "./repository-in-use";
import { writeFileName } from "../ui/quiet-name";

const VERSIONS_SHOWN = 6;

interface PanelState {
  repo: string | null;
  work: GitWorkState | null;
  overview: GitOverview | null;
  versions: readonly GitCommit[];
  /** The files that stay out of the next version; everything else that changed goes in. */
  left: Set<string>;
  description: string;
  choosing: boolean;
  busy: boolean;
}
const state: PanelState = { repo: null, work: null, overview: null, versions: [], left: new Set(), description: "", choosing: false, busy: false };
let asked = 0;

const host = (): HTMLElement => $("gitViewHost");
const visible = (): boolean => !$("gitView").hidden;
const chosenFiles = (): GitFileState[] => (state.work?.files ?? []).filter(file => !state.left.has(file.path));

/** Something in the repository changed: every part of the interface that shows it reads it again. */
const announceChange = (): void => { document.dispatchEvent(new CustomEvent("typenova:git-changed")); };

/** Runs an action on the repository: the buttons are off meanwhile, and a failure is shown with what git said. */
async function run(action: () => Promise<void>): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  render();
  try { await action(); } catch (error) { void appAlert(String(error)); } finally { state.busy = false; render(); }
  announceChange();
}

export async function loadGitPanel(): Promise<void> {
  const mine = ++asked;
  const repo = await repositoryInUse().catch(() => null);
  let work: GitWorkState | null = null, overview: GitOverview | null = null, versions: GitCommit[] = [];
  if (repo) {
    try {
      [work, overview] = await Promise.all([gitWorkState(repo), gitOverview(repo)]);
      if (work.hasCommits) versions = await gitLog(repo, "HEAD", 0, VERSIONS_SHOWN);
    } catch (error) { if (mine === asked) void appAlert(String(error)); }
  }
  // Another document was shown while git answered: its own answer is on the way.
  if (mine !== asked) return;
  if (repo !== state.repo) Object.assign(state, { left: new Set(), description: "", choosing: false });
  Object.assign(state, { repo, work, overview, versions });
  render();
}

// ---- Saving a version

/** What the version would be called when it is not described. */
function proposedDescription(): string {
  return defaultCommitMessage(chosenFiles().map(file => {
    const code = file.index || file.worktree;
    return { status: code === "?" || code === "C" ? "A" : ["A", "D", "R"].includes(code) ? code : "M", path: file.path };
  }));
}

/** Makes the index hold exactly the chosen files: the others are only taken out of it, their text on disk stays. */
async function stageChosen(repo: string, work: GitWorkState): Promise<void> {
  const out = work.files.filter(file => state.left.has(file.path) && file.index).flatMap(file => (file.oldPath ? [file.oldPath, file.path] : [file.path]));
  if (out.length) await gitUnstage(repo, out);
  const add = chosenFiles().filter(file => file.worktree).map(file => file.path);
  if (add.length) await gitStage(repo, add);
}

async function send(repo: string, saved: string): Promise<void> {
  const result = await gitPush(repo);
  if (result.pushed) { showToast(saved ? langText(`Zapisano wersję i wysłano do ${result.target}.`, `Version saved and sent to ${result.target}.`) : langText(`Wysłano do ${result.target}.`, `Sent to ${result.target}.`)); return; }
  const kept = saved ? langText("Wersja jest zapisana na tym komputerze, ale nie udało się jej wysłać:", "The version is saved on this computer, but it could not be sent:") : langText("Nie udało się wysłać:", "Could not send:");
  void appAlert(`${kept}\n\n${result.error ?? ""}`);
}

async function saveVersion(): Promise<void> {
  const { repo, work } = state;
  if (!repo || !work) return;
  await run(async () => {
    if (!chosenFiles().length) { await send(repo, ""); return; }
    const message = state.description.trim() || proposedDescription();
    // What was typed in the document in use is part of the version: it is written to its file first.
    if (documentState.dirty && documentState.currentPath && insideRepo(repo, documentState.currentPath)) await saveDocument();
    await stageChosen(repo, work);
    const saved = await gitCommitStaged(repo, message);
    state.description = "";
    state.left.clear();
    if (work.upstream || work.remote) await send(repo, saved.commit);
    else showToast(langText("Zapisano wersję na tym komputerze.", "Version saved on this computer."));
  });
}

function saveButton(work: GitWorkState): HTMLButtonElement {
  const canSend = !!(work.upstream || work.remote), chosen = chosenFiles().length;
  const waiting = canSend && work.hasCommits && (!work.upstream || work.ahead > 0);
  const label = state.busy ? langText("Chwileczkę…", "One moment…")
    : !work.files.length && waiting ? (work.upstream ? langText("Wyślij zapisane wersje", "Send the saved versions") : langText("Wyślij tę gałąź", "Send this branch"))
    : canSend ? langText("Zapisz wersję i wyślij", "Save a version and send it") : langText("Zapisz wersję", "Save a version");
  const control = el("button", "primary git-save", label);
  control.type = "button";
  control.disabled = state.busy || !!work.blocked || !(chosen || (!work.files.length && waiting));
  control.dataset.tooltip = canSend
    ? langText(`Zapisuje zaznaczone pliki jako wersję i wysyła ją do ${work.upstream ?? work.remote} (commit i push)`, `Saves the ticked files as a version and sends it to ${work.upstream ?? work.remote} (commit and push)`)
    : langText("Zapisuje zaznaczone pliki jako wersję na tym komputerze (commit). Repozytorium nie ma adresu do wysyłania.", "Saves the ticked files as a version on this computer (commit). The repository has no address to send to.");
  control.addEventListener("click", () => void saveVersion());
  return control;
}

function descriptionField(): HTMLElement {
  const field = el("textarea", "git-description");
  field.rows = 2;
  field.value = state.description;
  field.disabled = state.busy;
  field.placeholder = langText("Co się zmieniło?", "What changed?");
  field.setAttribute("aria-label", field.placeholder);
  const proposed = proposedDescription();
  if (proposed) field.dataset.tooltip = langText(`Bez opisu wersja nazwie się: ${proposed}`, `Without a description the version is called: ${proposed}`);
  field.addEventListener("input", () => { state.description = field.value; });
  field.addEventListener("keydown", event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void saveVersion(); } });
  return field;
}

// ---- The changed files

/** What happened to a file, in a word or as the number of lines; added lines and new files in the colour of what was added, removed in the colour of what was removed. */
function changeNote(file: GitFileState): HTMLElement {
  const note = el("small", "git-file-note"), code = file.worktree === "?" ? "A" : file.index || file.worktree;
  if (file.conflicted) note.append(el("span", "git-deleted", langText("konflikt", "conflict")));
  else if (code === "A" || code === "C") note.append(el("span", "git-added", langText("nowy", "new")));
  else if (code === "D" || file.worktree === "D") note.append(el("span", "git-deleted", langText("usunięty", "deleted")));
  else if (file.added !== null && file.deleted !== null && file.added + file.deleted > 0) note.append(el("span", "git-added", `+${file.added}`), " ", el("span", "git-deleted", `−${file.deleted}`));
  else note.textContent = code === "R" ? langText("nowa nazwa", "renamed") : langText("zmieniony", "changed");
  return note;
}

function fileRow(repo: string, file: GitFileState): HTMLElement {
  const row = el("li", "git-file"), slash = file.path.lastIndexOf("/"), name = file.path.slice(slash + 1);
  const tick = el("input");
  tick.type = "checkbox";
  tick.checked = !state.left.has(file.path);
  tick.disabled = state.busy || file.conflicted;
  tick.setAttribute("aria-label", langText(`Dołącz ${file.path} do wersji`, `Include ${file.path} in the version`));
  tick.dataset.tooltip = langText("Zaznaczone pliki trafią do wersji", "Ticked files go into the version");
  tick.addEventListener("change", () => { if (tick.checked) state.left.delete(file.path); else state.left.add(file.path); render(); });
  const open = el("button", "side-row git-file-name");
  open.type = "button";
  const label = el("span", "git-file-base");
  writeFileName(label, name);
  open.append(label, changeNote(file));
  open.dataset.tooltip = file.oldPath ? `${file.oldPath} → ${file.path}` : file.path;
  open.disabled = file.worktree === "D" || file.index === "D";
  open.addEventListener("click", () => void showFileTab(`${repo.replace(/[\\/]+$/, "")}/${file.path}`));
  row.append(tick, open);
  return row;
}

function filesPart(repo: string, work: GitWorkState): HTMLElement {
  const part = el("section", "side-part");
  const head = el("div", "side-label", langText("Zmienione pliki", "Changed files"));
  part.append(head);
  if (!work.files.length) { part.append(el("p", "muted", langText("Nic się nie zmieniło od ostatniej wersji.", "Nothing changed since the last version."))); return part; }
  const all = el("input");
  all.type = "checkbox";
  all.checked = state.left.size === 0;
  all.indeterminate = !all.checked && chosenFiles().length > 0;
  all.disabled = state.busy;
  const label = langText("Zaznacz lub odznacz wszystkie pliki", "Tick or untick all files");
  all.setAttribute("aria-label", label);
  all.dataset.tooltip = label;
  all.addEventListener("change", () => { state.left = new Set(all.checked ? [] : work.files.map(file => file.path)); render(); });
  if (work.files.length > 1) head.prepend(all);
  const list = el("ul", "git-file-list");
  list.append(...work.files.map(file => fileRow(repo, file)));
  part.append(list);
  if (work.total > work.files.length) part.append(el("p", "muted", langText(`… i ${work.total - work.files.length} więcej`, `… and ${work.total - work.files.length} more`)));
  return part;
}

// ---- Earlier versions

function versionsPart(): HTMLElement {
  const part = el("section", "side-part");
  part.append(el("div", "side-label", langText("Wcześniejsze wersje", "Earlier versions")));
  const language = document.documentElement.lang || "en", now = Date.now();
  for (const version of state.versions) {
    const row = el("button", "side-row git-version");
    row.type = "button";
    row.append(el("span", "", version.subject), el("small", "", relativeTime(version.date, now, language)));
    row.dataset.tooltip = `${version.subject}\n${version.author}, ${new Date(version.date).toLocaleString(language)}`;
    row.addEventListener("click", () => void openGitHistory(version.hash));
    part.append(row);
  }
  return part;
}

function blockedText(reason: string): string {
  return reason === "detached HEAD"
    ? langText("Oglądasz starszą wersję, więc nie można zapisać nowej. Przejdź na gałąź (menu tego widoku).", "You are looking at an older version, so a new one cannot be saved. Switch to a branch (the menu of this view).")
    : langText(`W repozytorium trwa operacja (${reason}) albo są konflikty. Dokończ ją, a potem zapisz wersję.`, `An operation is in progress in the repository (${reason}) or there are conflicts. Finish it, then save a version.`);
}

function notices(repo: string, work: GitWorkState): HTMLElement[] {
  const texts: string[] = [];
  if (work.blocked) texts.push(blockedText(work.blocked));
  if (work.behind) texts.push(langText(`Inni wysłali nowe wersje (${work.behind}). Pobierz je, zanim wyślesz swoją.`, `Others have sent new versions (${work.behind}). Get them before you send yours.`));
  // The document in use is saved together with the version; the others are not touched.
  const unsaved = unsavedDocumentsInside(repo).filter(name => name !== documentState.tabs.find(tab => tab.id === documentState.activeTabId)?.label);
  if (unsaved.length) texts.push(langText(`Niezapisane dokumenty nie trafią do wersji: ${unsaved.join(", ")}.`, `Unsaved documents are not part of the version: ${unsaved.join(", ")}.`));
  return texts.map(text => el("p", "git-notice", text));
}

/** The view is drawn again after each change: the field that was typed in, or the box that was ticked, keeps the focus. */
function focusedAgain(root: HTMLElement): () => void {
  const fields = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>("textarea, input, button"));
  const at = fields().indexOf(document.activeElement as HTMLElement);
  return () => { if (at >= 0) fields()[at]?.focus({ preventScroll: true }); };
}

function render(): void {
  const root = host(), { repo, work } = state, focusAgain = focusedAgain(root);
  if (!repo || !work) {
    const text = repo ? langText("Nie można odczytać repozytorium.", "The repository could not be read.") : langText("Ten folder nie zapisuje jeszcze wersji. Utwórz w nim repozytorium, a zobaczysz tu zmiany.", "This folder does not keep versions yet. Create a repository in it to see the changes here.");
    const create = button("primary", null, langText("Utwórz repozytorium…", "Create a repository…"), () => $("gitInitButton").click(), true);
    root.replaceChildren(el("p", "muted", text), ...(repo ? [] : [create]));
    return;
  }
  const parts: HTMLElement[] = [];
  if (state.choosing) parts.push(branchChooser({ repo, branches: state.overview?.branches ?? [], busy: state.busy, run, onClose: () => { state.choosing = false; render(); } }));
  parts.push(...notices(repo, work), descriptionField(), saveButton(work), filesPart(repo, work));
  if (state.versions.length) parts.push(versionsPart());
  root.replaceChildren(...parts);
  focusAgain();
}

/** Opens the view of the changes, with the caret in the description when a version is to be saved. */
export function showGitPanel(describe = false): void {
  openSidebarTab("git");
  void loadGitPanel().then(() => { if (describe) host().querySelector<HTMLElement>(".git-description")?.focus(); });
}

export function showBranchChooser(): void {
  openSidebarTab("git");
  state.choosing = true;
  void loadGitPanel().then(() => { state.choosing = true; render(); host().querySelector<HTMLElement>(".git-chooser-filter")?.focus(); });
}

export function installGitPanel(): void {
  $("gitViewRefresh").addEventListener("click", () => void loadGitPanel());
  $("gitBranchButton").addEventListener("click", () => showBranchChooser());
  for (const id of ["gitHistoryButton", "sidebarGitHistory"]) $(id).addEventListener("click", () => void openGitHistory());
  $("sidebarChangesTab").addEventListener("click", () => void loadGitPanel());
  let timer = 0;
  const later = (): void => { window.clearTimeout(timer); timer = window.setTimeout(() => { if (visible() && !state.busy) void loadGitPanel(); }, 300); };
  for (const event of ["typenova:git-changed", "typenova:file-saved", "typenova:document-shown"]) document.addEventListener(event, later);
  document.addEventListener("typenova:language-changed", () => { if (visible()) render(); });
  window.addEventListener("focus", later);
  later();
}
