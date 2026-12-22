/** The start page: the notes used most, the search in all of them, what to take up now, where the work stopped, and the sticky notes. It also shows by itself when no document is open. */
import { INCOGNITO_EVENT, shown } from "../privacy/incognito";
import { installServersPage } from "../servers/servers-page";
import { exists } from "@tauri-apps/plugin-fs";
import { displayPath } from "../ai/project-reader";
import { $ } from "../app/dom";
import { isDetachedWindow } from "../app/detached-window";
import { registerPage, shownPage, showPage } from "../app/pages";
import { showFileTab } from "../documents/file-navigation";
import { documentState } from "../documents/document-state";
import { basename } from "../filesystem/path-utils";
import { parentPath } from "../filesystem/project-tree-operations";
import { langText } from "../i18n/language";
import { openGitHistory } from "../git-ui/git-history";
import { relativeTime } from "../git-ui/git-graph";
import { rootContaining } from "../filesystem/project-roots";
import { installNotesSearch } from "../search/notes-search";
import { createNoteSearch, searchHint, withoutEnding, type NoteSearchView } from "../search/search-view";
import { dayOf, mostUrgent } from "../tasks/board-model";
import { installNoteTasks, NOTE_TASKS_EVENT, noteTasks, openNoteTask, refreshNoteTasks } from "../tasks/note-tasks";
import { openTasks, type NoteTask } from "../tasks/note-tasks-model";
import { boardById, boardData, onTasksChanged, tasksReady } from "../tasks/board-store";
import { openTask } from "../tasks/task-dialog";
import { dueText, waitingText } from "../tasks/task-texts";
import { installTasksPage } from "../tasks/tasks-page";
import { el, skeleton, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { showToast } from "../ui/toast";
import { dailyPart, readNotedDays } from "./daily-calendar";
import { installQuickNote } from "./quick-note";
import { installDailyNotes } from "./daily-notes";
import { installNoteTemplates } from "../project/note-templates";
import { mottoPart, mottosReady, nextMotto } from "./mottos";
import { recentCommits, type ProjectCommits } from "./recent-commits";
import { onStickyChanged, openStickyNotes, stickyCount, stickyReady, stickyStack } from "./sticky-notes";
import { forgetUse, installUsage, mostUsedNotes, usageReady } from "./usage";
import type { Usage } from "./usage-model";

const NOTES = 8, TASKS = 5;

let search: NoteSearchView;
let field: HTMLInputElement;
/** What the disk and git said last: shown at once, while they are asked again. */
let notes: Usage[] = [];
let projects: ProjectCommits[] = [];
let asked = 0;
/** What has come once is drawn at once the next time; until then its place is held by a skeleton. */
const loaded = { own: false, notes: false, commits: false };

function waiting(section: HTMLElement, rows: number, widths: readonly number[]): HTMLElement {
  section.setAttribute("aria-busy", "true");
  section.append(skeleton(rows, widths));
  return section;
}

const language = (): string => document.documentElement.lang || "en";
const when = (time: number | string): string => relativeTime(typeof time === "number" ? new Date(time).toISOString() : time, Date.now(), language());

function part(title: string, className: string, beside?: HTMLElement): HTMLElement {
  const section = el("section", `start-part ${className}`), head = el("header");
  head.append(el("h2", "", title));
  if (beside) head.append(beside);
  section.append(head);
  return section;
}

function row(name: string, from: string, beside: string, run: () => void, late = false): HTMLButtonElement {
  const button = el("button", "start-row");
  button.type = "button";
  button.append(el("b", "", name), el("small", "", from), el("small", late ? "start-beside is-late" : "start-beside", beside));
  button.addEventListener("click", run);
  return button;
}

// ---- The parts of the page

async function openNote(path: string): Promise<void> {
  if (await showFileTab(path) === "shown") return;
  showToast(langText("Nie można otworzyć tej notatki.", "This note could not be opened."));
}

function notesPart(): HTMLElement {
  const section = part(langText("Najczęściej używane", "Used most"), "start-notes");
  if (!loaded.notes) return waiting(section, 5, [34, 16]);
  for (const note of notes) {
    const inProject = rootContaining(documentState.projectRoots, note.path), folder = inProject ? displayPath(note.path).split("/").slice(0, -1).join(" › ") || basename(inProject) : basename(parentPath(note.path));
    const button = row(withoutEnding(basename(note.path)), folder, when(note.last), () => void openNote(note.path));
    button.dataset.tooltip = note.path;
    section.append(button);
  }
  if (!notes.length) section.append(el("p", "muted", langText("Pojawią się tu notatki, które otwierasz najczęściej.", "The notes you open most often will appear here.")));
  return section;
}

function commitsPart(): HTMLElement | null {
  if (!projects.length && (loaded.commits || !documentState.projectRoots.length)) return null;
  const section = part(langText("Gdzie skończyłem", "Where I stopped"), "start-commits");
  if (!projects.length) return waiting(section, Math.min(9, documentState.projectRoots.length * 3), [14, 52, 12]);
  for (const { repo, name, commits } of projects) {
    const project = el("div", "start-project"), list = el("div");
    for (const commit of commits) {
      const button = row(commit.subject, "", when(commit.date), () => void openGitHistory(commit.hash, repo));
      button.dataset.tooltip = `${commit.subject}\n${commit.author}, ${new Date(commit.date).toLocaleString(language())}`;
      list.append(button);
    }
    project.append(el("h3", "", name), list);
    section.append(project);
  }
  return section;
}

/** A task of a note, with the name of its note and a sign that tells it from the tasks of the board. */
function noteTaskRow(task: NoteTask, now: number): HTMLButtonElement {
  const due = dueText(task, now), button = row(task.title, withoutEnding(basename(task.path)), `${due?.text ?? ""}${task.time ? ` ${task.time}` : ""}`, () => void openNoteTask(task), due?.late);
  const sign = el("span", "start-priority start-note-task");
  sign.innerHTML = ICONS.note;
  button.prepend(sign);
  button.dataset.tooltip = `${task.path}:${task.line}`;
  return button;
}

function tasksPart(): HTMLElement {
  const section = part(langText("Do zajęcia się", "To take up"), "start-tasks", textButton("quiet-button", langText("Wszystkie zadania", "All tasks"), () => showPage("tasks"))), now = Date.now();
  if (!loaded.own) return waiting(section, TASKS, [8, 56, 18]);
  const tasks = mostUrgent(boardData(), now, TASKS), several = boardData().boards.length > 1;
  // The tasks of the notes due within a week come in by their day among those of the board; a task of the board with no day keeps its place after them.
  const fromNotes = openTasks(noteTasks(), dayOf(now), 7).slice(0, TASKS);
  const rows: { due: string; draw: () => HTMLButtonElement }[] = [
    ...tasks.map((task, order) => ({ due: task.due ?? `9999-${String(order).padStart(2, "0")}`, draw: () => {
      const due = dueText(task, now), button = row(task.title, several ? boardById(task.board)?.name ?? "" : "", due?.text ?? waitingText(task, now), () => openTask(task.id), due?.late);
      button.prepend(el("span", "start-priority", `P${task.priority}`));
      return button;
    } })),
    ...fromNotes.map(task => ({ due: task.due, draw: () => noteTaskRow(task, now) })),
  ].sort((a, b) => a.due.localeCompare(b.due)).slice(0, TASKS + 2);
  section.append(...rows.map(item => item.draw()));
  if (!rows.length) section.append(el("p", "muted", boardData().boards.length || noteTasks().length ? langText("Nic nie czeka.", "Nothing is waiting.") : langText("Tu zobaczysz najważniejsze zadania: z tablicy i z notatek (- [ ] zadanie @2026-12-24).", "Here you will see the most important tasks: of the board and of the notes (- [ ] task @2026-12-24).")));
  return section;
}

function stickyPart(): HTMLElement {
  const count = stickyCount(), section = part(`${langText("Karteczki", "Sticky notes")}${count ? ` (${count})` : ""}`, "start-sticky", textButton("quiet-button", langText("Dodaj", "Add"), () => openStickyNotes(true)));
  section.append(loaded.own ? stickyStack() : skeleton(1, [100], "is-sheet"));
  return section;
}

function draw(): void {
  if (shownPage() !== "start") return;
  const left = el("div", "start-column"), right = el("div", "start-column"), commits = commitsPart();
  left.append(notesPart(), ...(commits ? [commits] : []));
  right.append(tasksPart(), dailyPart(draw), stickyPart());
  // The page is drawn again when something comes from the disk: the keyboard stays on its day of the calendar.
  const day = document.activeElement instanceof HTMLElement && $("startParts").contains(document.activeElement) ? document.activeElement.dataset.day : undefined;
  $("startParts").replaceChildren(left, right);
  if (day) $("startParts").querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus({ preventScroll: true });
  $("startMotto").replaceChildren(loaded.own ? mottoPart(draw) : skeleton(1, [46], "is-motto"));
}

/** Asks the disk which of the notes are still there, and git where the projects stopped. */
async function refresh(): Promise<void> {
  if (shownPage() !== "start") return;
  const mine = ++asked;
  draw();
  await Promise.all([usageReady, tasksReady, mottosReady, stickyReady]);
  if (!loaded.own) { loaded.own = true; draw(); }
  if (await readNotedDays() && mine === asked) draw();
  await refreshNoteTasks();
  // Some more than are shown: a note that is gone leaves its place to the next one.
  const candidates = shown(mostUsedNotes(NOTES * 4), note => note.path).slice(0, NOTES * 2), there = await Promise.all(candidates.map(note => exists(note.path).catch(() => true)));
  candidates.forEach((note, index) => { if (!there[index]) forgetUse(note.path); });
  if (mine !== asked) return;
  notes = candidates.filter((_, index) => there[index]).slice(0, NOTES);
  loaded.notes = true;
  draw();
  const found = await recentCommits();
  if (mine !== asked) return;
  projects = found;
  loaded.commits = true;
  draw();
}

// ---- The page

function build(): void {
  const page = $("startPage"), inner = el("div", "start-inner"), motto = el("div"), query = el("div", "start-search"), parts = el("div", "start-parts");
  motto.id = "startMotto";
  parts.id = "startParts";
  field = el("input");
  field.type = "search";
  field.id = "startSearch";
  field.spellcheck = false;
  field.autocomplete = "off";
  query.innerHTML = ICONS.search;
  query.append(field, el("kbd", "", "Ctrl+Shift+F"));
  // While something is looked for, the results take the place of the rest.
  search = createNoteSearch({ field, onOpen: () => undefined, onActive: active => { parts.hidden = active; motto.hidden = active; search.element.hidden = !active; page.classList.toggle("is-searching", active); } });
  search.element.hidden = true;
  field.addEventListener("keydown", event => { if (event.key === "Escape" && field.value) { event.preventDefault(); event.stopPropagation(); field.value = ""; search.update(); } });
  inner.append(motto, query, search.element, parts);
  page.append(inner);
}

function label(): void {
  $("startPage").setAttribute("aria-label", langText("Start", "Start"));
  field.placeholder = searchHint();
  field.setAttribute("aria-label", searchHint());
  draw();
}

/** The start page, the tasks and the search in the notes, which belong together. */
export function initStartPage(): void {
  installUsage();
  installNotesSearch();
  // A window with one document taken out of the main one has only that document.
  if (isDetachedWindow) { for (const id of ["sidebarStartTab", "sidebarTasksTab"]) $(id).hidden = true; return; }
  installTasksPage();
  installServersPage();
  installDailyNotes();
  installQuickNote();
  installNoteTemplates();
  build();
  document.addEventListener(INCOGNITO_EVENT, () => void refresh());
  registerPage("start", { element: "startPage", button: "sidebarStartTab", shown: () => { nextMotto(); void refresh(); field.focus({ preventScroll: true }); } });
  onTasksChanged(draw);
  document.addEventListener(NOTE_TASKS_EVENT, draw);
  installNoteTasks(() => showPage("start"));
  onStickyChanged(draw);
  for (const event of ["typenova:git-changed", "typenova:files-changed", "typenova:daily-notes-changed"]) document.addEventListener(event, () => void refresh());
  window.addEventListener("focus", () => void refresh());
  document.addEventListener("typenova:language-changed", label);
  label();
}
