/** The page with the tasks: one project at a time, its stages side by side and the cards in them. */
import { NOTE_TASKS_EVENT, noteTasks, openNoteTask, refreshNoteTasks } from "./note-tasks";
import { openTasks } from "./note-tasks-model";
import { basename } from "../filesystem/path-utils";
import { withoutEnding } from "../search/search-view";
import { $ } from "../app/dom";
import { registerPage, shownPage } from "../app/pages";
import { createNewTab } from "../documents/tabs";
import { langText } from "../i18n/language";
import { newId } from "../app/data-store";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { menuButton, type MenuItem } from "../ui/menu-button";
import { askForName } from "../ui/name-dialog";
import { installCardDrag } from "./board-drag";
import { addStage, addTask, dayOf, boardMarkdown, moveStage, moveTask, readQuickTask, removeBoard, removeStage, renameBoard, renameStage, setStageCloses, tagsOf, tasksIn, type Board, type Priority, type Stage, type Task, type TaskFilter } from "./board-model";
import { boardById, boardData, changeTasks, createBoard, installTaskArchive, onTasksChanged, tasksReady } from "./board-store";
import { openTaskArchive } from "./task-archive";
import { openTask } from "./task-dialog";
import { closedText, dueText } from "./task-texts";

const LAST_KEY = "typenova.tasks.board";
let boardId: string | null = localStorage.getItem(LAST_KEY);
let filter: TaskFilter = {};
/** The stage whose field for a new task is open, with what is written in it. */
let adding: { stage: string; text: string } | null = null;

const board = (): Board | undefined => (boardId ? boardById(boardId) : undefined) ?? boardData().boards[0];
function chooseBoard(id: string): void {
  boardId = id;
  filter = {};
  adding = null;
  try { localStorage.setItem(LAST_KEY, id); } catch { /* the choice is just not remembered */ }
  draw();
}

const nameOf = (title: string, label: string, initialValue = ""): Promise<string | null> => askForName({
  title, label, initialValue, confirmLabel: langText("Zapisz", "Save"), validate: name => (name ? null : langText("Wpisz nazwę.", "Write a name.")),
});

// ---- The cards

function card(task: Task, now: number): HTMLElement {
  const button = el("button", "task-card"), meta = el("span", "task-meta"), due = task.closed ? null : dueText(task, now);
  button.type = "button";
  button.dataset.task = task.id;
  button.dataset.tooltipDisabled = "true";
  meta.append(el("b", "", `P${task.priority}`));
  if (due) meta.append(el("span", due.late ? "is-late" : "", due.text));
  if (task.closed) meta.append(el("span", "", closedText(task, now)));
  for (const tag of task.tags) meta.append(el("span", "", `#${tag}`));
  button.append(el("span", "task-title", task.title), meta);
  button.addEventListener("click", () => openTask(task.id));
  return button;
}

/** Alt and an arrow move the chosen card: to the sides between the stages, up and down within one. */
function moveByKeys(event: KeyboardEvent): void {
  const id = event.target instanceof HTMLElement ? event.target.dataset.task : undefined, now = board(), task = boardData().tasks.find(item => item.id === id);
  if (!event.altKey || !task || !now) return;
  const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key], step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!side && !step) return;
  event.preventDefault();
  event.stopPropagation();
  if (side) {
    const stage = now.stages[now.stages.findIndex(item => item.id === task.stage) + side];
    if (stage) changeTasks(data => moveTask(data, task.id, stage.id, null, Date.now()));
  } else {
    const cards = tasksIn(boardData(), now.id, task.stage, filter), at = cards.indexOf(task), before = step === -1 ? cards[at - 1] : cards[at + 2];
    if (step === -1 ? at > 0 : at < cards.length - 1) changeTasks(data => moveTask(data, task.id, task.stage, before?.id ?? null, Date.now()));
  }
  $("tasksPage").querySelector<HTMLElement>(`[data-task="${CSS.escape(task.id)}"]`)?.focus();
}

/** "Add a task" at the foot of a stage: a field that stays open, so that several tasks can be written one after another. */
function addPlace(now: Board, stage: Stage): HTMLElement {
  if (adding?.stage !== stage.id) return textButton("side-row task-add", langText("Dodaj zadanie", "Add a task"), () => { adding = { stage: stage.id, text: "" }; draw(); $("tasksPage").querySelector<HTMLElement>(".task-add textarea")?.focus(); }, "plus");
  const holder = el("div", "task-add"), field = el("textarea");
  field.rows = 2;
  field.value = adding.text;
  field.placeholder = langText("Co jest do zrobienia? Możesz dopisać P1 i #tag", "What is there to do? You can add P1 and #tag");
  field.setAttribute("aria-label", langText(`Nowe zadanie w etapie ${stage.name}`, `New task in the stage ${stage.name}`));
  const close = (): void => { adding = null; draw(); };
  const add = (again: boolean): void => {
    const task = readQuickTask(field.value);
    adding = again ? { stage: stage.id, text: "" } : null;
    if (task.title) changeTasks(data => addTask(data, newId(), now.id, stage.id, task, Date.now())); else draw();
    if (again) $("tasksPage").querySelector<HTMLElement>(".task-add textarea")?.focus();
  };
  field.addEventListener("input", () => { if (adding) adding.text = field.value; });
  field.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); add(true); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
  });
  holder.addEventListener("focusout", event => { if (holder.isConnected && !(event.relatedTarget instanceof Node && holder.contains(event.relatedTarget)) && !field.value.trim()) window.setTimeout(() => { if (holder.isConnected && !holder.contains(document.activeElement) && !field.value.trim()) close(); }, 0); });
  const row = el("div", "task-add-actions");
  row.append(textButton("primary", langText("Dodaj", "Add"), () => add(true)), textButton("quiet-button", langText("Zamknij", "Close"), close));
  holder.append(field, row);
  return holder;
}

// ---- The stages

function stageMenu(now: Board, stage: Stage): (MenuItem | null)[] {
  const at = now.stages.indexOf(stage), change = (change: Parameters<typeof changeTasks>[0]) => () => changeTasks(change);
  return [
    { label: langText("Zmień nazwę…", "Rename…"), run: async () => { const name = await nameOf(langText("Nazwa etapu", "Name of the stage"), langText("Nazwa", "Name"), stage.name); if (name) changeTasks(data => renameStage(data, now.id, stage.id, name)); } },
    { label: langText("Przesuń w lewo", "Move left"), disabled: at === 0, run: change(data => moveStage(data, now.id, stage.id, -1)) },
    { label: langText("Przesuń w prawo", "Move right"), disabled: at === now.stages.length - 1, run: change(data => moveStage(data, now.id, stage.id, 1)) },
    { label: langText("Zadania tutaj są zamknięte", "Tasks here are closed"), checked: stage.closes, run: change(data => setStageCloses(data, now.id, stage.id, !stage.closes, Date.now())) },
    null,
    { label: langText("Usuń etap", "Delete the stage"), danger: true, disabled: now.stages.length < 2, run: () => void askToRemoveStage(now, stage) },
  ];
}

async function askToRemoveStage(now: Board, stage: Stage): Promise<void> {
  const count = tasksIn(boardData(), now.id, stage.id).length;
  if (count && !await appConfirm(langText(`Usunąć etap „${stage.name}”? Jego zadania (${count}) przejdą do etapu obok.`, `Delete the stage “${stage.name}”? Its tasks (${count}) go to the stage beside it.`), { confirmLabel: langText("Usuń", "Delete") })) return;
  changeTasks(data => removeStage(data, now.id, stage.id, Date.now()));
}

function column(now: Board, stage: Stage, time: number): HTMLElement {
  const section = el("section", "task-stage"), head = el("header"), list = el("div", "task-list"), tasks = tasksIn(boardData(), now.id, stage.id, filter);
  section.setAttribute("aria-label", stage.name);
  const name = langText(`Więcej poleceń etapu ${stage.name}`, `More commands of the stage ${stage.name}`);
  head.append(el("h2", "", stage.name), el("small", "", String(tasks.length)), menuButton(iconButton("more", name, () => undefined), name, () => stageMenu(now, stage)));
  list.dataset.stage = stage.id;
  list.append(...tasks.map(task => card(task, time)), addPlace(now, stage));
  section.append(head, list);
  return section;
}

/** The tasks with a date in the notes (`- [ ] … @2026-12-24`): read only here, they are changed in their notes, which a card opens. */
function notesColumn(time: number): HTMLElement | null {
  const tasks = openTasks(noteTasks(), dayOf(time));
  if (!tasks.length) return null;
  const section = el("section", "task-stage task-stage-notes"), head = el("header"), list = el("div", "task-list"), title = langText("Z notatek", "From the notes");
  section.setAttribute("aria-label", title);
  head.append(el("h2", "", title), el("small", "", String(tasks.length)));
  list.append(...tasks.map(task => {
    const button = el("button", "task-card"), meta = el("span", "task-meta"), due = dueText(task, time);
    button.type = "button";
    if (due) meta.append(el("span", due.late ? "is-late" : "", task.time ? `${due.text} ${task.time}` : due.text));
    meta.append(el("span", "", withoutEnding(basename(task.path))));
    button.append(el("span", "task-title", task.title), meta);
    button.addEventListener("click", () => void openNoteTask(task));
    return button;
  }));
  section.append(head, list);
  return section;
}

// ---- The bar with the projects

async function newBoard(): Promise<void> {
  const name = await nameOf(langText("Nowy projekt", "New project"), langText("Nazwa, na przykład Praca albo Dom", "Name, for example Work or Home"));
  if (name) chooseBoard(createBoard(name).id);
}

function filterMenu(text: string, chosen: string | null, choices: () => { label: string; value: string }[], choose: (value: string | null) => void): HTMLElement {
  const button = textButton(`quiet-button task-filter${chosen ? " is-on" : ""}`, chosen ? `${text}: ${chosen}` : text, () => undefined, "chevronDown");
  return menuButton(button, text, () => [{ label: langText("Wszystkie", "All"), checked: !chosen, run: () => choose(null) }, ...choices().map(choice => ({ label: choice.label, checked: choice.label === chosen, run: () => choose(choice.value) }))]);
}

function projectMenu(now: Board): (MenuItem | null)[] {
  return [
    { label: langText("Dodaj etap…", "Add a stage…"), run: async () => { const name = await nameOf(langText("Nowy etap", "New stage"), langText("Nazwa", "Name")); if (name) changeTasks(data => addStage(data, now.id, { id: newId(), name, closes: false })); } },
    { label: langText("Zmień nazwę projektu…", "Rename the project…"), run: async () => { const name = await nameOf(langText("Nazwa projektu", "Name of the project"), langText("Nazwa", "Name"), now.name); if (name) changeTasks(data => renameBoard(data, now.id, name)); } },
    { label: langText("Otwórz jako dokument Markdown", "Open as a Markdown document"), run: () => createNewTab(boardMarkdown(boardData(), now.id, { due: langText("termin", "due"), closed: langText("zamknięte", "closed"), archive: langText("Archiwum", "Archive") }), `${now.name}.md`) },
    null,
    { label: langText("Usuń projekt", "Delete the project"), danger: true, run: () => void askToRemoveBoard(now) },
  ];
}

async function askToRemoveBoard(now: Board): Promise<void> {
  const count = boardData().tasks.filter(task => task.board === now.id).length;
  if (!await appConfirm(langText(`Usunąć projekt „${now.name}” i jego zadania (${count}, także z archiwum)? Tego nie można cofnąć.`, `Delete the project “${now.name}” and its tasks (${count}, the archived ones too)? This cannot be undone.`), { confirmLabel: langText("Usuń projekt", "Delete the project") })) return;
  changeTasks(data => removeBoard(data, now.id));
}

function bar(now: Board): HTMLElement {
  const head = el("header", "page-bar"), projects = el("div", "mode-switch"), name = langText("Więcej poleceń projektu", "More commands of the project");
  projects.setAttribute("role", "group");
  projects.setAttribute("aria-label", langText("Projekty", "Projects"));
  for (const item of boardData().boards) {
    const button = textButton("", item.name, () => chooseBoard(item.id));
    button.setAttribute("aria-pressed", String(item.id === now.id));
    projects.append(button);
  }
  const tags = tagsOf(boardData(), now.id);
  head.append(projects, textButton("quiet-button", langText("Nowy projekt", "New project"), () => void newBoard(), "plus"), el("span", "page-bar-gap"),
    filterMenu(langText("Priorytet", "Priority"), filter.priority ? `P${filter.priority}` : null, () => [1, 2, 3].map(priority => ({ label: `P${priority}`, value: String(priority) })), value => { filter = { ...filter, priority: value ? Number(value) as Priority : null }; draw(); }));
  if (tags.length || filter.tag) head.append(filterMenu(langText("Tag", "Tag"), filter.tag ? `#${filter.tag}` : null, () => tags.map(tag => ({ label: `#${tag}`, value: tag })), value => { filter = { ...filter, tag: value }; draw(); }));
  head.append(textButton("quiet-button", langText("Archiwum", "Archive"), () => openTaskArchive(now.id)), menuButton(iconButton("more", name, () => undefined), name, () => projectMenu(now)));
  return head;
}

/** The page before the first project: what it is for, and two ways to begin. */
function welcome(): HTMLElement {
  const box = el("div", "page-empty"), actions = el("div");
  const begin = (name: string) => textButton("plain-button", name, () => chooseBoard(createBoard(name).id));
  actions.append(begin(langText("Praca", "Work")), begin(langText("Dom", "Home")), textButton("primary", langText("Inny projekt…", "Another project…"), () => void newBoard()));
  box.append(el("h1", "", langText("Zadania", "Tasks")), el("p", "", langText("Załóż projekt, a dostaniesz cztery etapy: Idea, Todo, In progress i Done. Zadania przeciągasz między nimi.", "Start a project and you get four stages: Idea, Todo, In progress and Done. You drag the tasks between them.")), actions);
  return box;
}

function draw(): void {
  // A card in the hand stays where it is; the drop draws the page again.
  if (shownPage() !== "tasks" || document.body.classList.contains("task-dragging")) return;
  const page = $("tasksPage"), now = board(), focused = document.activeElement instanceof HTMLElement && page.contains(document.activeElement) ? document.activeElement.dataset.task : undefined;
  page.setAttribute("aria-label", langText("Zadania", "Tasks"));
  if (!now) {
    // The tasks of the notes do not need a project of the board.
    const notes = notesColumn(Date.now()), holder = el("div", "task-stages task-stages-notes-only");
    if (notes) holder.append(notes);
    page.replaceChildren(welcome(), ...(notes ? [holder] : []));
    return;
  }
  const scrolled = new Map([...page.querySelectorAll<HTMLElement>("[data-stage]")].map(list => [list.dataset.stage, list.scrollTop])), left = page.querySelector(".task-stages")?.scrollLeft ?? 0;
  const stages = el("div", "task-stages"), time = Date.now();
  const fromNotes = notesColumn(time);
  stages.append(...now.stages.map(stage => column(now, stage, time)), ...(fromNotes ? [fromNotes] : []));
  page.replaceChildren(bar(now), stages);
  stages.scrollLeft = left;
  for (const list of page.querySelectorAll<HTMLElement>("[data-stage]")) list.scrollTop = scrolled.get(list.dataset.stage) ?? 0;
  if (focused) page.querySelector<HTMLElement>(`[data-task="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

export function installTasksPage(): void {
  registerPage("tasks", { element: "tasksPage", button: "sidebarTasksTab", shown: () => { draw(); $("tasksPage").focus({ preventScroll: true }); void refreshNoteTasks(); } });
  installTaskArchive();
  onTasksChanged(draw);
  document.addEventListener(NOTE_TASKS_EVENT, draw);
  void tasksReady.then(draw);
  $("tasksPage").addEventListener("keydown", moveByKeys);
  installCardDrag($("tasksPage"), (task, stage, before) => changeTasks(data => moveTask(data, task, stage, before, Date.now())));
  document.addEventListener("typenova:language-changed", draw);
}
