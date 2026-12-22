/** Tasks with a date in notes: a line `- [ ] Send the report @2026-12-24` anywhere in a Markdown note. The day after `@` is the day it is due, with an hour when one is written (`@2026-12-24 14:30`) and how often it comes back (`+3d`, `+1w`, `+2m`, `+1y`); a ticked box closes it. Lines in code blocks do not count. Pure, no DOM. */

export interface NoteTask { path: string; line: number; title: string; due: string; /** `HH:MM` when an hour is written. */ time?: string; done: boolean }
/** How often a task comes back: every so many days, weeks, months or years. */
export interface Repeat { every: number; unit: "d" | "w" | "m" | "y" }
export interface TaskDue { /** Where it is in the line: from the `@` to its end. */ from: number; to: number; day: string; time: string | null; repeat: Repeat | null }

const TASK = /^\s{0,12}(?:[-*+]|\d{1,9}[.)])\s+\[([ xX])\]\s+(.*)$/;
const DUE = /(?<=^|\s)@(\d{4}-\d{2}-\d{2})(?: (\d{1,2}:\d{2})(?![\d:]))?(?:\s?\+(\d{1,3})([dwmy]))?(?=$|[\s.,;:!?)])/;

const realDay = (day: string): boolean => { const [y, m, d] = day.split("-").map(Number); const date = new Date(y, m - 1, d); return date.getMonth() === m - 1 && date.getDate() === d; };

/** The day, the hour and the repetition written in a line of a task; null when there is no such day. */
export function dueOf(line: string): TaskDue | null {
  const match = DUE.exec(line);
  if (!match || !realDay(match[1])) return null;
  const [hour, minute] = (match[2] ?? "").split(":").map(Number), time = match[2] && hour < 24 && minute < 60 ? match[2].padStart(5, "0") : null, every = Number(match[3] ?? 0);
  return { from: match.index, to: match.index + match[0].length, day: match[1], time, repeat: every > 0 ? { every, unit: match[4] as Repeat["unit"] } : null };
}

/** The next day of a repeated task after `today`, counted in whole steps from the day it was due. A month without that day (31) gives its last one. */
export function nextDay(day: string, repeat: Repeat, today: string): string {
  const [year, month, date] = day.split("-").map(Number), two = (value: number): string => String(value).padStart(2, "0");
  for (let step = 1; ; step++) {
    const count = step * repeat.every;
    let next: Date;
    if (repeat.unit === "d" || repeat.unit === "w") next = new Date(year, month - 1, date + count * (repeat.unit === "w" ? 7 : 1), 12);
    else {
      const months = month - 1 + (repeat.unit === "y" ? count * 12 : count);
      next = new Date(year, months, Math.min(date, new Date(year, months + 1, 0).getDate()), 12);
    }
    const found = `${next.getFullYear()}-${two(next.getMonth() + 1)}-${two(next.getDate())}`;
    if (found > today || step > 40_000) return found;
  }
}

/** The line of the next turn of a repeated task that has just been closed (`before` is its line while it was open, `after` as it is now); null when nothing comes back. */
export function nextTurn(before: string, after: string, today: string): string | null {
  const open = TASK.exec(before), closed = TASK.exec(after);
  if (!open || !closed || open[1] !== " " || closed[1] === " " || open[2] !== closed[2]) return null;
  const due = dueOf(before);
  return due?.repeat ? `${before.slice(0, due.from)}@${nextDay(due.day, due.repeat, today)}${before.slice(due.from + 11)}` : null;
}

/** The dated tasks of one note, in the order of its lines (`line` counts from 1). */
export function tasksOfNote(path: string, text: string): NoteTask[] {
  const found: NoteTask[] = [];
  let fence = "";
  text.split(/\r?\n/).forEach((line, index) => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || mark[0] === fence[0] && mark.length >= fence.length)) { fence = fence ? "" : mark; return; }
    if (fence) return;
    const task = TASK.exec(line), due = task ? dueOf(task[2]) : null;
    if (!task || !due) return;
    const title = (task[2].slice(0, due.from) + task[2].slice(due.to)).replace(/\s{2,}/g, " ").replace(/\s+([.,;:!?)])/g, "$1").trim();
    found.push({ path, line: index + 1, title: title || due.day, due: due.day, ...(due.time ? { time: due.time } : {}), done: task[1] !== " " });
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
    .sort((a, b) => a.due.localeCompare(b.due) || (a.time ?? "").localeCompare(b.time ?? "") || a.path.localeCompare(b.path) || a.line - b.line);
}

/** How many open tasks are due today or are late: what the reminder at the start tells. */
export const dueNow = (tasks: readonly NoteTask[], today: string): number => tasks.filter(task => !task.done && daysUntil(task.due, today) <= 0).length;

export const reminderKey = (task: NoteTask): string => `${task.path}|${task.title}|${task.due} ${task.time ?? ""}`;
/** The open tasks whose hour has come today (`now` is `HH:MM`) and that were not told yet. */
export const timeCome = (tasks: readonly NoteTask[], today: string, now: string, told: ReadonlySet<string>): NoteTask[] =>
  tasks.filter(task => !task.done && task.time !== undefined && task.due === today && task.time <= now && !told.has(reminderKey(task)));
