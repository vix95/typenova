/** Tasks of the Tasks page named in a message to the agent: `#` or `/task` offers them, `#[title]` stands for one in the message, and the model gets the whole task with it. */
import { langText } from "../i18n/language";
import { boardData } from "../tasks/board-store";
import { findTasks, type BoardData, type Task } from "../tasks/board-model";
import { taskBlock, taskToken, tasksNamed } from "./context-model";

const MAX_OFFERED = 8;

const placeOf = (data: BoardData, task: Task): { project: string; stage: string } => {
  const board = data.boards.find(item => item.id === task.board);
  return { project: board?.name ?? "", stage: board?.stages.find(item => item.id === task.stage)?.name ?? "" };
};

/** The tasks to offer for what was written after `#`. */
export function taskOffers(query: string): { name: string; about: string; insert: string }[] {
  const data = boardData();
  return findTasks(data, query, Date.now(), MAX_OFFERED).map(task => {
    const { project, stage } = placeOf(data, task), due = task.due ? langText(`termin ${task.due}`, `due ${task.due}`) : "";
    return { name: task.title, about: [project, stage, `P${task.priority}`, due, ...task.tags.map(tag => `#${tag}`)].filter(Boolean).join(" · "), insert: `#[${taskToken(task.title)}] ` };
  });
}

/** The open task a `#[title]` stands for; a closed one when no open one has that title. */
function taskNamed(data: BoardData, title: string): Task | undefined {
  const same = data.tasks.filter(task => taskToken(task.title) === title);
  return same.find(task => !task.closed && !task.archived) ?? same.find(task => !task.archived) ?? same[0];
}

/** The tasks a message names, as the model gets them. */
export function taskBlocks(text: string): string[] {
  const data = boardData();
  return tasksNamed(text).flatMap(title => {
    const task = taskNamed(data, title);
    return task ? [taskBlock({ ...task, ...placeOf(data, task) })] : [];
  });
}

/** `/task words` sent without choosing from the list: the task that fits best takes their place; null when none fits. */
export function taskCommand(text: string): string | null {
  const query = /^\/task(?:\s+([\s\S]*))?$/.exec(text.trim())?.[1]?.trim() ?? null;
  if (query === null) return text;
  const best = query ? findTasks(boardData(), query, Date.now(), 1)[0] : undefined;
  return best ? `#[${taskToken(best.title)}]` : null;
}
