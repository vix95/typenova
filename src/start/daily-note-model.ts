/** The daily notes: the name of a day's file by a pattern (`YYYY-MM-DD`), the day a file name stands for, the weeks of a month for the calendar, and the text of a new note from a template. Pure, no DOM. */

export const DEFAULT_PATTERN = "YYYY-MM-DD";
const two = (value: number): string => String(value).padStart(2, "0");

/** A day as `YYYY-MM-DD` in the person's own time zone. */
export const dayKey = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** What is wrong with a pattern of names: it must hold the year, the month and the day, and nothing a file name cannot have. */
export function patternProblem(pattern: string): "parts" | "characters" | null {
  if (!pattern.includes("YYYY") || !pattern.includes("MM") || !pattern.includes("DD")) return "parts";
  return /[\\/:*?"<>|]/.test(pattern) || /^\s|\s$|\.$/.test(pattern) ? "characters" : null;
}

/** The file name (with `.md`) of a day, `day` being `YYYY-MM-DD`. */
export function fileNameFor(pattern: string, day: string): string {
  const [year, month, date] = day.split("-");
  return `${pattern.replace("YYYY", year).replace("MM", month).replace("DD", date)}.md`;
}

/** The day (`YYYY-MM-DD`) a file name stands for by the pattern, or null. */
export function dayOfName(pattern: string, name: string): string | null {
  if (!name.toLowerCase().endsWith(".md")) return null;
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("YYYY", "(?<y>\\d{4})").replace("MM", "(?<m>\\d{2})").replace("DD", "(?<d>\\d{2})");
  const match = new RegExp(`^${escaped}\\.md$`, "i").exec(name)?.groups;
  if (!match) return null;
  const date = new Date(Number(match.y), Number(match.m) - 1, Number(match.d));
  return date.getMonth() === Number(match.m) - 1 && date.getDate() === Number(match.d) ? `${match.y}-${match.m}-${match.d}` : null;
}

export interface CalendarCell { day: string; date: number; inMonth: boolean }

/** Six weeks from Monday that hold the month (`month` 0–11). */
export function monthWeeks(year: number, month: number): CalendarCell[] {
  const first = new Date(year, month, 1), start = new Date(year, month, 1 - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return { day: dayKey(date), date: date.getDate(), inMonth: date.getMonth() === month };
  });
}

/** The text of a new note: the template with `{date}` / `{data}` (the day) and `{title}` / `{tytul}` (the day in words) filled in, or a heading alone. */
export function noteText(template: string | null, day: string, title: string): string {
  if (!template) return `# ${title}\n\n`;
  return template.replace(/\{(?:date|data)\}/g, day).replace(/\{(?:title|tytul|tytuł)\}/g, title);
}
