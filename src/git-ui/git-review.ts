/**
 * The review layout of the Git window: the changed files of the chosen commit and the change of each in the middle, the line of commits on the
 * right and the message of the chosen one under it. "Changes to commit" at the top of the line shows the work not yet committed the same way,
 * with a tick for each file and a form that commits the ticked ones (and sends them, when the repository has somewhere to send to).
 */
import { documentState } from "../documents/document-state";
import { saveDocument } from "../documents/save-document";
import { langText } from "../i18n/language";
import { ICONS } from "../ui/icons";
import { textButton } from "../ui/element";
import type { DetailPanel } from "./git-detail";
import { showToast } from "../ui/toast";
import { appAlert } from "../ui/dialogs";
import { gitCommitStaged, gitPush, gitWorkChange, gitStage, gitUnstage, gitWorkState, type GitFileState, type GitWorkState } from "./git-api";
import { changeLines } from "./git-review-model";
import { changeNotice, drawLines } from "./git-change-view";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node;
};

const STATUS: Record<string, [string, string, string]> = {
  A: ["Nowy", "New", ICONS.fileAdded], M: ["Zmieniony", "Modified", ICONS.fileModified], D: ["Usunięty", "Deleted", ICONS.fileDeleted], R: ["Przeniesiony", "Renamed", ICONS.fileRenamed],
};
const statusOf = (file: GitFileState): string => {
  const code = file.worktree === "?" ? "A" : file.index || file.worktree;
  return code === "C" ? "A" : ["A", "D", "R"].includes(code) ? code : "M";
};

/** One changed file of the work: a tick (committed or not) and a button that shows its change. */
function workRow(file: GitFileState, ticked: boolean, busy: boolean, tick: (ticked: boolean) => void, open: () => void): HTMLElement {
  const row = el("div", "git-file git-work-file"), box = el("input"), button = el("button", "git-file-open");
  row.dataset.path = file.path;
  box.type = "checkbox";
  box.checked = ticked;
  box.disabled = busy || file.conflicted;
  box.setAttribute("aria-label", langText(`Zatwierdź ${file.path}`, `Commit ${file.path}`));
  box.addEventListener("change", () => tick(box.checked));
  button.type = "button";
  const [pl, en, icon] = STATUS[statusOf(file)];
  const status = el("span", `git-status status-${statusOf(file)}`);
  status.innerHTML = icon;
  status.title = langText(pl, en);
  const stat = el("span", "git-file-stat");
  if (file.added !== null && file.deleted !== null) stat.append(el("span", "git-added", `+${file.added}`), " ", el("span", "git-deleted", `−${file.deleted}`));
  button.append(status, el("span", "git-file-name", file.oldPath ? `${file.oldPath} → ${file.path}` : file.path), stat);
  button.addEventListener("click", open);
  row.append(box, button);
  return row;
}

/** Commits the ticked files of the work (the others are only taken out of the index) and, when asked, pushes; the short hash of the commit. */
async function commitWork(repo: string, work: GitWorkState, left: ReadonlySet<string>, message: string, andSend: boolean): Promise<string> {
  // What is typed in the open document is part of the commit: it is saved to its file first.
  if (documentState.dirty && documentState.currentPath?.toLowerCase().startsWith(repo.toLowerCase())) await saveDocument();
  const out = work.files.filter(file => left.has(file.path) && file.index).flatMap(file => (file.oldPath ? [file.oldPath, file.path] : [file.path]));
  if (out.length) await gitUnstage(repo, out);
  const add = work.files.filter(file => !left.has(file.path) && file.worktree).map(file => file.path);
  if (add.length) await gitStage(repo, add);
  const saved = await gitCommitStaged(repo, message);
  showToast(langText(`Zatwierdzono ${saved.commit.slice(0, 7)}.`, `Committed ${saved.commit.slice(0, 7)}.`));
  if (andSend) {
    const result = await gitPush(repo);
    if (result.pushed) showToast(langText(`Zatwierdzono i wysłano do ${result.target}.`, `Committed and pushed to ${result.target}.`));
    else await appAlert(`${langText("Commit jest zapisany, ale nie udało się go wysłać:", "The commit is saved, but it could not be pushed:")}\n\n${result.error ?? ""}`);
  }
  return saved.commit;
}

export interface WorkReview {
  /** The files and the change of the chosen one (for the middle), and the form that commits (for the right). */
  files: HTMLElement;
  diff: HTMLElement;
  form: HTMLElement;
  /** Reads the work again; the number of changed files. */
  load(): Promise<number>;
}

/** The work not yet committed, reviewed and committed from the Git window. `committed` is called after a commit (the window reads the history again). */
export function createWorkReview(repo: () => string, committed: () => Promise<void>): WorkReview {
  const files = el("div", "git-files git-work-files"), diff = el("pre", "git-diff"), form = el("form", "git-commit-form");
  const message = el("textarea"), commit = el("button", "primary git-commit-button"), send = el("button", "plain-button git-commit-send"), note = el("p", "git-hint");
  message.rows = 4;
  message.spellcheck = true;
  commit.type = "submit";
  send.type = "button";
  let work: GitWorkState | null = null, chosen = "", token = 0, busy = false;
  const left = new Set<string>();

  const label = (): void => {
    message.placeholder = langText("Opis zmian (pierwszy wiersz to tytuł)", "Describe the changes (the first line is the title)");
    message.setAttribute("aria-label", langText("Opis commita", "Commit message"));
    const count = work ? work.files.filter(file => !left.has(file.path)).length : 0;
    commit.textContent = busy ? langText("Chwileczkę…", "One moment…") : langText(`Zatwierdź (${count})`, `Commit (${count})`);
    send.textContent = langText("Zatwierdź i wyślij", "Commit and push");
    commit.disabled = send.disabled = busy || !count;
    send.hidden = !(work?.upstream || work?.remote);
  };

  const showDiff = async (file: GitFileState, force = false): Promise<void> => {
    chosen = file.path;
    files.querySelectorAll(".git-file.selected").forEach(row => row.classList.remove("selected"));
    files.querySelector(`.git-file[data-path="${CSS.escape(file.path)}"]`)?.classList.add("selected");
    const mine = ++token;
    diff.hidden = false;
    diff.replaceChildren(el("div", "git-hint", langText("Wczytywanie zmian…", "Loading changes…")));
    try {
      // The host checks the sizes and looks for a binary file first: such a file never comes here whole.
      const change = await gitWorkChange(repo(), file.path, file.oldPath, force);
      if (mine !== token) return;
      if (change.kind !== "text") {
        diff.replaceChildren(changeNotice(change.kind, { before: change.beforeSize, after: change.afterSize }, change.kind === "large" ? () => void showDiff(file, true) : undefined));
        return;
      }
      // The lines of a text: the newline that ends the last one is not a line of its own.
      const linesOf = (text: string): string[] => (text ? text.replace(/\r?\n$/, "").split(/\r?\n/) : []);
      drawLines(diff, changeLines(linesOf(change.before), linesOf(change.after)), line => {
        const text = line.kind === "hunk" ? (line.folded ? langText(`⋯ ${line.folded} wierszy bez zmian`, `⋯ ${line.folded} unchanged lines`) : langText("Za dużo zmian, aby je porównać wiersz po wierszu.", "Too many changes to compare line by line.")) : `${line.kind === "add" ? "+ " : line.kind === "del" ? "− " : "  "}${line.text}`;
        return el("div", `git-diff-line ${line.kind}`, text || " ");
      });
    } catch (error) { if (mine === token) diff.replaceChildren(el("div", "git-hint", String(error))); }
  };

  const draw = (): void => {
    if (!work) return;
    const summary = el("div", "git-files-summary"), list = el("div", "git-file-list");
    const added = work.files.reduce((sum, file) => sum + (file.added ?? 0), 0), deleted = work.files.reduce((sum, file) => sum + (file.deleted ?? 0), 0);
    summary.append(langText(`Zmiany do zatwierdzenia: ${work.files.length} `, `Changes to commit: ${work.files.length} `), el("span", "git-added", `+${added}`), " ", el("span", "git-deleted", `−${deleted}`));
    for (const file of work.files) list.append(workRow(file, !left.has(file.path), busy, ticked => { if (ticked) left.delete(file.path); else left.add(file.path); label(); }, () => void showDiff(file)));
    if (!work.files.length) list.append(el("div", "git-hint", langText("Nie ma zmian do zatwierdzenia.", "There is nothing to commit.")));
    files.replaceChildren(summary, list);
    label();
    const keep = work.files.find(file => file.path === chosen) ?? work.files[0];
    if (keep) void showDiff(keep); else { diff.hidden = true; diff.replaceChildren(); }
  };

  const save = async (andSend: boolean): Promise<void> => {
    if (!work || busy) return;
    const ticked = work.files.filter(file => !left.has(file.path));
    if (!ticked.length) return;
    const text = message.value.trim();
    if (!text) { note.textContent = langText("Opisz zmiany, zanim je zatwierdzisz.", "Describe the changes before you commit them."); message.focus(); return; }
    busy = true; note.textContent = ""; label();
    try {
      await commitWork(repo(), work, left, text, andSend);
      message.value = "";
      left.clear();
      await committed();
    } catch (error) { note.textContent = String(error); }
    finally { busy = false; await load(); }
  };

  form.addEventListener("submit", event => { event.preventDefault(); void save(false); });
  send.addEventListener("click", () => void save(true));
  message.addEventListener("keydown", event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save(false); } });
  const buttons = el("div", "git-commit-buttons");
  buttons.append(send, commit);
  form.append(el("div", "git-detail-title", langText("Nowy commit", "A new commit")), message, note, buttons);

  async function load(): Promise<number> {
    try { work = await gitWorkState(repo()); } catch (error) { files.replaceChildren(el("div", "git-hint", String(error))); return 0; }
    for (const path of [...left]) if (!work.files.some(file => file.path === path)) left.delete(path);
    draw();
    return work.files.length;
  }
  label();
  return { files, diff, form, load };
}

const LAYOUT_KEY = "typenova.git.layout";

export interface Layouts {
  review: HTMLElement;
  layoutSwitch: HTMLElement;
  commitButton: HTMLButtonElement;
  /** The number of changed files is known (the window read the repository): shown on the entry of the work, and the work read again while shown. */
  counted(count: number): void;
}

/** The two layouts of the Git window and the switch between them; the review one places the commit list and the parts of the commit apart. */
export function createLayouts(host: { dialog: HTMLElement; columns: HTMLElement; branches: HTMLElement; list: HTMLElement; detail: DetailPanel; repo: () => string; reload: () => Promise<void> }): Layouts {
  const work = createWorkReview(host.repo, host.reload);
  const workButton = el("button", "git-work-entry"); workButton.type = "button";
  const review = el("div", "git-review"), middle = el("div", "git-review-middle"), side = el("div", "git-review-side"), line = el("div", "git-review-line"), about = el("div", "git-review-about");
  side.append(line, about);
  review.append(middle, side);
  let layout: "branches" | "review" = localStorage.getItem(LAYOUT_KEY) === "review" ? "review" : "branches";
  let showingWork = false;
  const layoutSwitch = el("div", "mode-switch git-layouts");
  layoutSwitch.setAttribute("role", "group");
  const place = (): void => {
    const { head, files, diff } = host.detail.parts;
    if (layout === "branches") {
      host.detail.element.replaceChildren(head, files, diff);
      host.columns.replaceChildren(host.branches, host.list, host.detail.element);
    } else {
      line.replaceChildren(workButton, host.list);
      middle.replaceChildren(...(showingWork ? [work.files, work.diff] : [files, diff]));
      about.replaceChildren(showingWork ? work.form : head);
    }
    review.hidden = layout !== "review";
    host.columns.hidden = layout === "review";
    workButton.setAttribute("aria-pressed", String(showingWork));
    host.dialog.classList.toggle("is-review", layout === "review");
  };
  const choose = (next: "branches" | "review", withWork = false): void => {
    layout = next;
    showingWork = next === "review" && withWork;
    try { localStorage.setItem(LAYOUT_KEY, next); } catch { /* not remembered */ }
    drawSwitch(); place();
    if (showingWork) void work.load().then(counted);
  };
  const drawSwitch = (): void => {
    layoutSwitch.setAttribute("aria-label", langText("Układ okna", "Layout of the window"));
    layoutSwitch.replaceChildren(...([["branches", langText("Gałęzie", "Branches"), langText("Gałęzie i tagi, lista commitów i wybrany commit", "Branches and tags, the list of commits and the chosen one")], ["review", langText("Przegląd zmian", "Review"), langText("Zmienione pliki z treścią na środku, commity i ich opis z prawej", "The changed files with their changes in the middle, the commits and their message on the right")]] as const).map(([name, words, tip]) => {
      const button = textButton("", words, () => choose(name, name === "review" && showingWork));
      button.setAttribute("aria-pressed", String(layout === name));
      button.dataset.layout = name;
      button.dataset.tooltip = tip;
      return button;
    }));
  };
  // A commit chosen while the work is shown: the middle and the right show that commit again.
  host.list.addEventListener("click", event => {
    if (layout === "review" && showingWork && (event.target as HTMLElement).closest(".git-row")) { showingWork = false; place(); }
  }, true);
  function counted(count: number): void {
    workButton.replaceChildren(el("span", "git-work-dot"), el("span", "", langText(`Zmiany do zatwierdzenia · ${count}`, `Changes to commit · ${count}`)));
    workButton.dataset.tooltip = langText("Przejrzyj bieżące zmiany i zatwierdź je", "Review the current changes and commit them");
  }
  workButton.addEventListener("click", () => choose("review", !showingWork));
  const commitButton = textButton("git-small-btn git-commit-open", langText("Zatwierdź zmiany…", "Commit changes…"), () => choose("review", true), "commit");
  drawSwitch(); place(); counted(0);
  return { review, layoutSwitch, commitButton, counted: count => { counted(count); if (showingWork) void work.load().then(counted); } };
}
