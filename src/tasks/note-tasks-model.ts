/** Tasks with a date in notes: a line `- [ ] Send the report @2026-12-24` anywhere in a Markdown note. The day after `@` is the day it is due; a ticked box closes it. Lines in code blocks do not count. Pure, no DOM. */

export interface NoteTask { path: string; line: number; title: string; due: string; done: boolean }

const TASK = /^\s{0,12}(?:[-*+]|\d{1,9}[.)])\s+\[([ xX])\]\s+(.*)$/;
const DUE = /(^|\s)@(\d{4}-\d{2}-\d{2})(?=$|[\s.,;:!?)])/;

const realDay = (day: string): boolean => { const [y, m, d] = day.split("-").map(Number); const date = new Date(y, m - 1, d); return date.getMonth() === m - 1 && date.getDate() === d; };

/** The dated tasks of one note, in the order of its lines (`line` counts from 1). */
export function tasksOfNote(path: string, text: string): NoteTask[] {
  const found: NoteTask[] = [];
  let fence = "";
  text.split(/\r?\n/).forEach((line, index) => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || mark[0] === fence[0] && mark.length >= fence.length)) { fence = fence ? "" : mark; return; }
    if (fence) return;
    const task = TASK.exec(line), due = task ? DUE.exec(task[2]) : null;
    if (!task || !due || !realDay(due[2])) return;
    const title = task[2].replace(DUE, "$1").replace(/\s{2,}/g, " ").replace(/\s+([.,;:!?)])/g, "$1").trim();
    found.push({ path, line: index + 1, title: title || due[2], due: due[2], done: task[1] !== " " });
  });
  return found;
}

/** The whole days from `today` to `due` (less than 0: late). Both are `YYYY-MM-DD`. */
export function daysUntil(due: string, today: string): number {
  const at = (day: string): number => { const [y, m, d] = day.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((at(due) - at(today)) / 86_400_000);
}

/** The open tasks, the latest first among the late ones and then by their day; `within` days ahead at most. */
export function openTasks(tasks: readonly NoteTask[], today: string, within = Infinity): NoteTask[] {
  return tasks.filter(task => !task.done && daysUntil(task.due, today) <= within)
    .sort((a, b) => a.due.localeCompare(b.due) || a.path.localeCompare(b.path) || a.line - b.line);
}

/** How many open tasks are due today or are late: what the reminder at the start tells. */
export const dueNow = (tasks: readonly NoteTask[], today: string): number => tasks.filter(task => !task.done && daysUntil(task.due, today) <= 0).length;
