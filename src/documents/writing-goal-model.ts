/** The daily goal of writing: the words written each day in all the documents (what was typed, pasted or put in, less what was deleted), the minutes in which something was written, and how many days in a row the goal was reached. Pure, no DOM. */

export interface WritingDay { words: number; minutes: number; /** The last minute of the day (0–1439) that was counted. */ last: number }
export type WritingDays = Record<string, WritingDay>;

const KEEP_DAYS = 400;
const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export const countWords = (text: string): number => text.match(WORD)?.length ?? 0;

/** The goal as it is stored: a whole number of words, 0 (no goal) when it is anything else. */
export function readGoal(raw: string | null): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 && value <= 100_000 ? value : 0;
}

export function readDays(raw: unknown): WritingDays {
  const days: WritingDays = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return days;
  for (const [day, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !value || typeof value !== "object") continue;
    const { words, minutes, last } = value as Record<string, unknown>;
    if (typeof words === "number" && typeof minutes === "number") days[day] = { words: Math.max(0, Math.round(words)), minutes: Math.max(0, Math.round(minutes)), last: typeof last === "number" ? last : -1 };
  }
  return days;
}

/** One edit of `delta` words (less than 0 when words were deleted) in minute `minute` of `day`. A day never has fewer than 0 words; the oldest days are dropped. */
export function recordEdit(days: WritingDays, day: string, delta: number, minute: number): WritingDays {
  const now = days[day] ?? { words: 0, minutes: 0, last: -1 };
  const next = { ...days, [day]: { words: Math.max(0, now.words + delta), minutes: now.minutes + (now.last === minute ? 0 : 1), last: minute } };
  const all = Object.keys(next).sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_DAYS))) delete next[old];
  return next;
}

const dayBefore = (day: string): string => {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() - 1);
  const two = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};

/** The days in a row the goal was reached: up to today when today reached it, else up to yesterday (today may still reach it). */
export function streak(days: WritingDays, today: string, goal: number): number {
  if (goal <= 0) return 0;
  let day = (days[today]?.words ?? 0) >= goal ? today : dayBefore(today), count = 0;
  while ((days[day]?.words ?? 0) >= goal) { count++; day = dayBefore(day); }
  return count;
}

/** The words a change of text adds: the words of the changed lines after it less those before it. */
export const wordsAdded = (before: string, after: string): number => countWords(after) - countWords(before);
