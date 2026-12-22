/** The card "Journal" of the start page: a month of days from Monday, the days with a note marked with a dot, today in the marker; a day opens its note (made when there is none). The menu of a day with a note (the right button, the menu key) and Delete remove the note, after a question. Arrows move the focus between days, Page Up / Page Down between months. */
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { monthWeeks } from "./daily-note-model";
import { openTerminalMenu } from "../terminal/terminal-menu";
import { dayTitle, daysWithNotes, deleteDailyNote, openDailyNote, today } from "./daily-notes";

let shownYear = new Date().getFullYear(), shownMonth = new Date().getMonth();
let noted = new Set<string>();
/** The day that holds the focus of the calendar (the one Tab reaches). */
let focusDay = today();
let redrawPage: () => void = () => undefined;

const WEEKDAYS = (): string[] => langText("pn wt śr cz pt so nd", "Mo Tu We Th Fr Sa Su").split(" ");

function monthTitle(): string {
  return new Date(shownYear, shownMonth, 1).toLocaleDateString(langText("pl-PL", "en-GB"), { month: "long", year: "numeric" });
}

function moveMonth(step: number, keepFocus = false): void {
  const date = new Date(shownYear, shownMonth + step, 1);
  shownYear = date.getFullYear(); shownMonth = date.getMonth();
  if (!keepFocus) focusDay = `${shownYear}-${String(shownMonth + 1).padStart(2, "0")}-01`;
  redrawPage();
}

/** Moves the focus by `days`, turning the month when it leaves it. */
function moveFocus(days: number): void {
  const date = new Date(`${focusDay}T12:00:00`);
  date.setDate(date.getDate() + days);
  focusDay = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  if (date.getFullYear() !== shownYear || date.getMonth() !== shownMonth) { shownYear = date.getFullYear(); shownMonth = date.getMonth(); }
  redrawPage();
  // At once, not in the next frame: a covered window draws none, and the next key would still count from the old day.
  document.querySelector<HTMLElement>(`.daily-calendar [data-day="${focusDay}"]`)?.focus();
}

/** Removes the note of a day and keeps the keyboard on that day. */
async function removeNote(day: string): Promise<void> {
  await deleteDailyNote(day);
  await readNotedDays();
  redrawPage();
  document.querySelector<HTMLElement>(`.daily-calendar [data-day="${day}"]`)?.focus();
}

function dayMenu(day: string, at: { x: number; y: number } | HTMLElement): void {
  openTerminalMenu([
    { label: langText("Otwórz notatkę", "Open the note"), icon: "note", run: () => void openDailyNote(day) },
    { label: langText("Usuń notatkę…", "Delete the note…"), icon: "trash", hint: "Delete", separator: true, run: () => void removeNote(day) },
  ], at, dayTitle(day));
}

function onKey(event: KeyboardEvent): void {
  if (event.key === "Delete" && noted.has(focusDay)) { event.preventDefault(); void removeNote(focusDay); return; }
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
  if (step) { event.preventDefault(); moveFocus(step); return; }
  if (event.key === "PageUp" || event.key === "PageDown") {
    event.preventDefault();
    const date = new Date(`${focusDay}T12:00:00`);
    date.setMonth(date.getMonth() + (event.key === "PageUp" ? -1 : 1));
    moveFocus(Math.round((date.getTime() - new Date(`${focusDay}T12:00:00`).getTime()) / 86_400_000));
  }
}

function dayButton(cell: ReturnType<typeof monthWeeks>[number]): HTMLButtonElement {
  const has = noted.has(cell.day), isToday = cell.day === today();
  const button = el("button", `daily-day${cell.inMonth ? "" : " is-outside"}${has ? " has-note" : ""}`, String(cell.date));
  button.type = "button";
  button.dataset.day = cell.day;
  button.tabIndex = cell.day === focusDay ? 0 : -1;
  if (isToday) button.setAttribute("aria-current", "date");
  button.setAttribute("aria-label", `${dayTitle(cell.day)}${has ? langText(", jest notatka", ", has a note") : ""}`);
  button.addEventListener("click", () => { focusDay = cell.day; void openDailyNote(cell.day); });
  if (has) {
    button.dataset.tooltip = langText("Jest notatka. Prawy przycisk: otwórz albo usuń", "Has a note. Right button: open or delete");
    button.addEventListener("contextmenu", event => {
      event.preventDefault();
      focusDay = cell.day;
      button.focus();
      // The menu key gives no place of the pointer.
      dayMenu(cell.day, event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : button);
    });
  }
  return button;
}

/** The card, drawn again by `redraw` when the month changes or the notes are read. */
export function dailyPart(redraw: () => void): HTMLElement {
  redrawPage = redraw;
  // The focus stays in the month shown.
  if (!focusDay.startsWith(`${shownYear}-${String(shownMonth + 1).padStart(2, "0")}`)) focusDay = monthWeeks(shownYear, shownMonth).find(cell => cell.inMonth && cell.day === today())?.day ?? `${shownYear}-${String(shownMonth + 1).padStart(2, "0")}-01`;
  const section = el("section", "start-part start-daily"), head = el("header"), months = el("span", "daily-months");
  months.append(iconButton("chevronLeft", langText("Poprzedni miesiąc", "Previous month"), () => moveMonth(-1)), el("span", "daily-month", monthTitle()), iconButton("chevronRight", langText("Następny miesiąc", "Next month"), () => moveMonth(1)));
  head.append(el("h2", "", langText("Dziennik", "Journal")), months);
  const grid = el("div", "daily-calendar");
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", monthTitle());
  grid.append(...WEEKDAYS().map(name => el("span", "daily-weekday", name)), ...monthWeeks(shownYear, shownMonth).map(dayButton));
  grid.addEventListener("keydown", onKey);
  section.append(head, grid, textButton("plain-button daily-today", langText("Notatka na dziś", "Today's note"), () => void openDailyNote(), "calendar"));
  return section;
}

/** Reads again which days have a note; true when that changed. */
export async function readNotedDays(): Promise<boolean> {
  const next = await daysWithNotes();
  const changed = next.size !== noted.size || [...next].some(day => !noted.has(day));
  noted = next;
  return changed;
}
