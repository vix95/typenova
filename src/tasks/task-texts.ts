/** How a task is told in words. */
import { langText } from "../i18n/language";
import { daysToArchive, daysToDue, daysWaiting, type Task } from "./board-model";

const language = (): string => document.documentElement.lang || "en";
export const dayText = (day: string, withYear = false): string => new Date(`${day}T12:00:00`).toLocaleDateString(language(), { day: "numeric", month: "long", ...(withYear ? { year: "numeric" } : {}) });
export const daysText = (count: number): string => langText(count === 1 ? "1 dzień" : `${count} dni`, count === 1 ? "1 day" : `${count} days`);

/** The deadline as a person says it, or null. `late` asks for attention. */
export function dueText(task: Pick<Task, "due">, now: number): { text: string; late: boolean } | null {
  const left = daysToDue(task, now);
  if (left === null) return null;
  if (left < 0) return { text: langText(`${daysText(-left)} po terminie`, `${daysText(-left)} overdue`), late: true };
  if (left <= 1) return { text: left ? langText("jutro", "tomorrow") : langText("dzisiaj", "today"), late: false };
  if (left < 7) return { text: new Date(`${task.due}T12:00:00`).toLocaleDateString(language(), { weekday: "long" }), late: false };
  return { text: dayText(task.due!), late: false };
}

export const waitingText = (task: Task, now: number): string => { const days = daysWaiting(task, now); return days ? langText(`czeka ${daysText(days)}`, `waiting ${daysText(days)}`) : langText("dodane dzisiaj", "added today"); };

/** When a task was closed, and how long it stays on the board. */
export function closedText(task: Task, now: number): string {
  const days = daysWaiting({ created: task.closed! }, now), left = daysToArchive(task, now);
  const closed = days === 0 ? langText("dzisiaj", "today") : days === 1 ? langText("wczoraj", "yesterday") : new Date(task.closed!).toLocaleDateString(language(), { day: "numeric", month: "long" });
  return langText(`zamknięte ${closed}, archiwum za ${daysText(left)}`, `closed ${closed}, archived in ${daysText(left)}`);
}
