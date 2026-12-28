/** The tasks: projects with stages, and cards that move through them. Every change returns new data. Pure, no DOM, no files. */

export type Priority = 1 | 2 | 3;
/** A stage that `closes` ends a task: what enters it gets its closing date. */
export interface Stage { id: string; name: string; closes: boolean }
export interface Board { id: string; name: string; stages: Stage[] }
export interface Task {
  id: string;
  board: string;
  stage: string;
  title: string;
  note: string;
  priority: Priority;
  /** The day the task is due, `YYYY-MM-DD`. */
  due: string | null;
  tags: string[];
  created: string;
  closed: string | null;
  archived: string | null;
}
/** The order of the tasks is the order of the cards in their stages. */
export interface BoardData { version: 1; boards: Board[]; tasks: Task[] }
export interface TaskFilter { priority?: Priority | null; tag?: string | null }
export type TaskFields = Pick<Task, "title" | "note" | "priority" | "due" | "tags">;

/** A closed task stays on the board for this long, then it goes to the archive by itself. */
export const DAYS_ON_BOARD = 3;
const DAY_MS = 86_400_000;
const MAX_TAGS = 12;

export const emptyData = (): BoardData => ({ version: 1, boards: [], tasks: [] });

// ---- Days

/** The day of a moment in the person's own time zone, `YYYY-MM-DD`. */
export function dayOf(time: number): string {
  const date = new Date(time), two = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const dayNumber = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
const isTime = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));

/** Days from today to the deadline: negative when it has passed. Null without a deadline. */
export const daysToDue = (task: Pick<Task, "due">, now: number): number | null => (task.due ? dayNumber(task.due) - dayNumber(dayOf(now)) : null);
/** How many days ago the task was written down. */
export const daysWaiting = (task: Pick<Task, "created">, now: number): number => Math.max(0, dayNumber(dayOf(now)) - dayNumber(dayOf(Date.parse(task.created))));
/** Days left on the board for a closed task, counted up. */
export const daysToArchive = (task: Pick<Task, "closed">, now: number): number => (task.closed ? Math.max(0, Math.ceil((Date.parse(task.closed) + DAYS_ON_BOARD * DAY_MS - now) / DAY_MS)) : 0);

// ---- Reading what was stored

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const textOr = (value: unknown, other: string): string => (typeof value === "string" && value.trim() ? value : other);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export function cleanTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/^#+/, "").replace(/\s+/g, "-").slice(0, 40);
    if (tag && !out.some(other => other.toLocaleLowerCase() === tag.toLocaleLowerCase())) out.push(tag);
  }
  return out.slice(0, MAX_TAGS);
}

function readBoard(raw: unknown): Board | null {
  if (!isObject(raw) || typeof raw.id !== "string") return null;
  const stages = listOf(raw.stages).filter(isObject).filter(stage => typeof stage.id === "string").map(stage => ({ id: stage.id as string, name: textOr(stage.name, "?"), closes: stage.closes === true }));
  return stages.length ? { id: raw.id, name: textOr(raw.name, "?"), stages } : null;
}

function readTask(raw: unknown, boards: readonly Board[]): Task | null {
  if (!isObject(raw) || typeof raw.id !== "string" || typeof raw.title !== "string") return null;
  const board = boards.find(item => item.id === raw.board);
  if (!board) return null;
  const stage = board.stages.find(item => item.id === raw.stage) ?? board.stages[0];
  return {
    id: raw.id, board: board.id, stage: stage.id, title: raw.title, note: typeof raw.note === "string" ? raw.note : "",
    priority: raw.priority === 1 || raw.priority === 3 ? raw.priority : 2, due: isDay(raw.due) ? raw.due : null,
    tags: cleanTags(listOf(raw.tags).filter((tag): tag is string => typeof tag === "string")),
    created: isTime(raw.created) ? raw.created : new Date(0).toISOString(), closed: isTime(raw.closed) ? raw.closed : null, archived: isTime(raw.archived) ? raw.archived : null,
  };
}

/** What a stored file holds; null when it is not such a file at all. A broken part is left out, the rest is kept. */
export function readBoardData(raw: unknown): BoardData | null {
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.boards) || !Array.isArray(raw.tasks)) return null;
  const boards = raw.boards.map(readBoard).filter((board): board is Board => !!board);
  return { version: 1, boards, tasks: raw.tasks.map(task => readTask(task, boards)).filter((task): task is Task => !!task) };
}

// ---- Projects and stages

const changeBoard = (data: BoardData, id: string, change: (board: Board) => Board): BoardData => ({ ...data, boards: data.boards.map(board => (board.id === id ? change(board) : board)) });
const changeTasks = (data: BoardData, change: (task: Task) => Task): BoardData => ({ ...data, tasks: data.tasks.map(change) });

export const addBoard = (data: BoardData, board: Board): BoardData => ({ ...data, boards: [...data.boards, board] });
export const renameBoard = (data: BoardData, id: string, name: string): BoardData => changeBoard(data, id, board => ({ ...board, name }));
/** Removes a project with all of its tasks, the archived ones too. */
export const removeBoard = (data: BoardData, id: string): BoardData => ({ ...data, boards: data.boards.filter(board => board.id !== id), tasks: data.tasks.filter(task => task.board !== id) });

/** A new stage goes before the stages that close tasks: those stay at the end. */
export function addStage(data: BoardData, board: string, stage: Stage): BoardData {
  return changeBoard(data, board, item => {
    let at = item.stages.length;
    while (!stage.closes && at > 0 && item.stages[at - 1].closes) at--;
    return { ...item, stages: [...item.stages.slice(0, at), stage, ...item.stages.slice(at)] };
  });
}
export const renameStage = (data: BoardData, board: string, stage: string, name: string): BoardData => changeBoard(data, board, item => ({ ...item, stages: item.stages.map(other => (other.id === stage ? { ...other, name } : other)) }));

export function moveStage(data: BoardData, board: string, stage: string, step: -1 | 1): BoardData {
  return changeBoard(data, board, item => {
    const from = item.stages.findIndex(other => other.id === stage), to = from + step;
    if (from < 0 || to < 0 || to >= item.stages.length) return item;
    const stages = [...item.stages];
    [stages[from], stages[to]] = [stages[to], stages[from]];
    return { ...item, stages };
  });
}

const stageOf = (data: BoardData, board: string, stage: string): Stage | undefined => data.boards.find(item => item.id === board)?.stages.find(item => item.id === stage);

/** The closing date that belongs to a task in a stage: kept when it has one, given when it enters a closing stage, gone when it leaves. */
const inStage = (task: Task, stage: Stage, now: number): Task => ({ ...task, stage: stage.id, closed: stage.closes ? task.closed ?? new Date(now).toISOString() : null, archived: stage.closes ? task.archived : null });

export function setStageCloses(data: BoardData, board: string, stage: string, closes: boolean, now: number): BoardData {
  const next = changeBoard(data, board, item => ({ ...item, stages: item.stages.map(other => (other.id === stage ? { ...other, closes } : other)) }));
  const changed = stageOf(next, board, stage);
  return changed ? changeTasks(next, task => (task.board === board && task.stage === stage && !task.archived ? inStage(task, changed, now) : task)) : data;
}

/** Removes a stage; its tasks go to the stage before it (or after it, for the first one). The last stage stays. */
export function removeStage(data: BoardData, board: string, stage: string, now: number): BoardData {
  const stages = data.boards.find(item => item.id === board)?.stages ?? [], at = stages.findIndex(item => item.id === stage);
  if (at < 0 || stages.length < 2) return data;
  const heir = stages[at - 1] ?? stages[at + 1];
  const moved = changeTasks(data, task => {
    if (task.board !== board || task.stage !== stage) return task;
    return task.archived ? { ...task, stage: heir.id } : inStage(task, heir, now);
  });
  return changeBoard(moved, board, item => ({ ...item, stages: item.stages.filter(other => other.id !== stage) }));
}

// ---- Tasks

export function addTask(data: BoardData, id: string, board: string, stage: string, fields: Partial<TaskFields> & { title: string }, now: number): BoardData {
  const place = stageOf(data, board, stage);
  if (!place || !fields.title.trim()) return data;
  const task: Task = { id, board, stage, title: fields.title.trim(), note: fields.note ?? "", priority: fields.priority ?? 2, due: fields.due ?? null, tags: cleanTags(fields.tags ?? []), created: new Date(now).toISOString(), closed: null, archived: null };
  return { ...data, tasks: [...data.tasks, inStage(task, place, now)] };
}

export const updateTask = (data: BoardData, id: string, fields: Partial<TaskFields>): BoardData => changeTasks(data, task => {
  if (task.id !== id) return task;
  return { ...task, ...fields, title: fields.title?.trim() || task.title, tags: fields.tags ? cleanTags(fields.tags) : task.tags };
});

export const removeTask = (data: BoardData, id: string): BoardData => ({ ...data, tasks: data.tasks.filter(task => task.id !== id) });

/** Puts a task into a stage, before another card or (with null) at the end. */
export function moveTask(data: BoardData, id: string, stage: string, before: string | null, now: number): BoardData {
  const task = data.tasks.find(item => item.id === id), place = task && stageOf(data, task.board, stage);
  if (!task || !place || before === id) return data;
  const rest = data.tasks.filter(item => item.id !== id), at = before ? rest.findIndex(item => item.id === before) : -1;
  const moved = inStage(task, place, now);
  return { ...data, tasks: at < 0 ? [...rest, moved] : [...rest.slice(0, at), moved, ...rest.slice(at)] };
}

/** Sends the tasks that were closed long enough ago to the archive. The same data comes back when there are none. */
export function archiveClosed(data: BoardData, now: number): BoardData {
  const due = (task: Task): boolean => !task.archived && !!task.closed && Date.parse(task.closed) + DAYS_ON_BOARD * DAY_MS <= now;
  return data.tasks.some(due) ? changeTasks(data, task => (due(task) ? { ...task, archived: new Date(now).toISOString() } : task)) : data;
}

export const archiveTask = (data: BoardData, id: string, now: number): BoardData => changeTasks(data, task => (task.id === id ? { ...task, closed: task.closed ?? new Date(now).toISOString(), archived: new Date(now).toISOString() } : task));

/** Takes a task out of the archive, into the first stage that does not close it. */
export function restoreTask(data: BoardData, id: string): BoardData {
  const task = data.tasks.find(item => item.id === id), stages = data.boards.find(item => item.id === task?.board)?.stages ?? [];
  const stage = stages.find(item => !item.closes);
  return task && stage ? changeTasks(data, item => (item.id === id ? { ...item, stage: stage.id, closed: null, archived: null } : item)) : data;
}

// ---- What is shown

const fits = (task: Task, filter: TaskFilter): boolean => (!filter.priority || task.priority === filter.priority) && (!filter.tag || task.tags.includes(filter.tag));
export const tasksIn = (data: BoardData, board: string, stage: string, filter: TaskFilter = {}): Task[] => data.tasks.filter(task => task.board === board && task.stage === stage && !task.archived && fits(task, filter));
export const archivedTasks = (data: BoardData, board: string | null): Task[] => data.tasks.filter(task => task.archived && (!board || task.board === board)).sort((a, b) => (b.closed ?? "").localeCompare(a.closed ?? ""));
export const tagsOf = (data: BoardData, board: string): string[] => [...new Set(data.tasks.filter(task => task.board === board && !task.archived).flatMap(task => task.tags))].sort((a, b) => a.localeCompare(b));

const PRIORITY_WEIGHT: Record<Priority, number> = { 1: 100, 2: 60, 3: 25 };
const DAY_WEIGHT = 0.8, MAX_AGE_DAYS = 60;

/** How much a task asks to be taken up: its priority first, then how near its deadline is, then how long it has waited (a forgotten P2 passes a fresh P1 after some weeks). */
export function urgency(task: Task, now: number): number {
  const left = daysToDue(task, now);
  const deadline = left === null ? 0 : left < 0 ? 45 + Math.min(20, -left) : left === 0 ? 40 : left <= 2 ? 28 : left <= 7 ? 12 : 0;
  return PRIORITY_WEIGHT[task.priority] + deadline + Math.min(MAX_AGE_DAYS, daysWaiting(task, now)) * DAY_WEIGHT;
}

/** The open tasks of every project that matter most now. */
export const mostUrgent = (data: BoardData, now: number, limit: number): Task[] => data.tasks
  .filter(task => !task.closed && !task.archived)
  .map(task => ({ task, weight: urgency(task, now) }))
  .sort((a, b) => b.weight - a.weight || a.task.created.localeCompare(b.task.created))
  .slice(0, limit).map(item => item.task);

/** How well an open task fits what was written: its title counts most, then its tags and project, then its note, then the letters of the title in their order. 0 does not fit. */
function taskScore(data: BoardData, task: Task, query: string): number {
  const title = task.title.toLowerCase();
  if (title.startsWith(query)) return 6;
  if (title.split(/[\s\-_/.,:]+/).some(word => word.startsWith(query))) return 5;
  if (title.includes(query)) return 4;
  const board = data.boards.find(item => item.id === task.board)?.name.toLowerCase() ?? "";
  if (task.tags.some(tag => tag.toLowerCase().includes(query)) || board.includes(query)) return 3;
  if (task.note.toLowerCase().includes(query)) return 2;
  let at = 0;
  for (const letter of query) { at = title.indexOf(letter, at) + 1; if (!at) return 0; }
  return 1;
}

/** The open tasks that fit what was written, the best first and among equals the most urgent; with nothing written, the most urgent. */
export function findTasks(data: BoardData, query: string, now: number, limit: number): Task[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return mostUrgent(data, now, limit);
  return data.tasks
    .filter(task => !task.closed && !task.archived)
    .map(task => ({ task, score: taskScore(data, task, wanted), weight: urgency(task, now) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || b.weight - a.weight)
    .slice(0, limit).map(item => item.task);
}

/** Reads a task written in one line: "P1" sets the priority and "#tag" a tag, the rest is the title. */
export function readQuickTask(line: string): Partial<TaskFields> & { title: string } {
  const fields: Partial<TaskFields> = {}, tags: string[] = [], title: string[] = [];
  for (const word of line.trim().split(/\s+/)) {
    const priority = /^!?p([123])$/i.exec(word);
    if (priority) fields.priority = Number(priority[1]) as Priority;
    else if (/^#[\p{L}\p{N}]/u.test(word)) tags.push(word);
    else title.push(word);
  }
  return title.join(" ") ? { ...fields, ...(tags.length ? { tags } : {}), title: title.join(" ") } : { title: line.trim() };
}

/** A project as a Markdown list, for a note or for another program. */
export function boardMarkdown(data: BoardData, id: string, words: { due: string; closed: string; archive: string }): string {
  const board = data.boards.find(item => item.id === id);
  if (!board) return "";
  const line = (task: Task): string => {
    const details = [`P${task.priority}`, task.due ? `${words.due} ${task.due}` : "", task.closed ? `${words.closed} ${dayOf(Date.parse(task.closed))}` : "", ...task.tags.map(tag => `#${tag}`)].filter(Boolean).join(", ");
    return `- [${task.closed ? "x" : " "}] ${task.title} (${details})${task.note.trim() ? `\n${task.note.trim().split(/\r?\n/).map(text => (text ? `  ${text}` : "")).join("\n")}` : ""}`;
  };
  const part = (name: string, tasks: readonly Task[]): string => `## ${name}\n\n${tasks.map(line).join("\n")}${tasks.length ? "\n" : ""}`;
  const archived = archivedTasks(data, id);
  return [`# ${board.name}\n`, ...board.stages.map(stage => part(stage.name, tasksIn(data, id, stage.id))), ...(archived.length ? [part(words.archive, archived)] : [])].join("\n");
}
