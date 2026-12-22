/** The daily goal of writing in the status bar: the words written today in every editor (typing, pasting, snippets, dictation; loading a file is not writing), the progress towards the goal, and a small window with the time spent writing, the days in a row and the goal itself (also in Settings › Writing). */
import type { ViewUpdate } from "@codemirror/view";
import { $ } from "../app/dom";
import { onEditorEdit } from "../editor/edit-hooks";
import { langText } from "../i18n/language";
import { dayOf } from "../tasks/board-model";
import { readDays, readGoal, recordEdit, streak, wordsAdded, type WritingDays } from "./writing-goal-model";

const GOAL_KEY = "typenova.writingGoal", DAYS_KEY = "typenova.writingDays";
const WRITING = ["input", "delete", "undo", "redo"];

let days: WritingDays = {};
let saveTimer = 0;
/** Something was written since the days were saved: only then are they written again (another window may have written its own). */
let unsaved = false;

const goal = (): number => readGoal(localStorage.getItem(GOAL_KEY));
const today = (): string => dayOf(Date.now());
const todayWords = (): number => days[today()]?.words ?? 0;
const number = (value: number): string => value.toLocaleString(langText("pl-PL", "en-US"));

function loadDays(): void {
  try { days = readDays(JSON.parse(localStorage.getItem(DAYS_KEY) ?? "{}")); } catch { days = {}; }
}

function saveNow(): void {
  if (!unsaved) return;
  unsaved = false;
  localStorage.setItem(DAYS_KEY, JSON.stringify(days));
}

function saveSoon(): void {
  unsaved = true;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 1000);
}

/** The words of the lines a change touched, before and after it. */
function wordsOfEdit(update: ViewUpdate): number {
  let delta = 0;
  update.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    const before = update.startState.doc, after = update.state.doc;
    delta += wordsAdded(before.sliceString(before.lineAt(fromA).from, before.lineAt(toA).to), after.sliceString(after.lineAt(fromB).from, after.lineAt(toB).to));
  });
  return delta;
}

function onEdit(update: ViewUpdate): void {
  if (!update.transactions.some(transaction => WRITING.some(event => transaction.isUserEvent(event)))) return;
  const now = new Date();
  days = recordEdit(days, today(), wordsOfEdit(update), now.getHours() * 60 + now.getMinutes());
  saveSoon();
  draw();
}

function minutesText(minutes: number): string {
  if (minutes < 60) return langText(`${minutes} min`, `${minutes} min`);
  return langText(`${Math.floor(minutes / 60)} godz. ${minutes % 60} min`, `${Math.floor(minutes / 60)} h ${minutes % 60} min`);
}

function daysText(count: number): string {
  if (count === 1) return langText("1 dzień", "1 day");
  return langText(`${count} dni`, `${count} days`);
}

function draw(): void {
  const target = goal(), button = $("goalStatus"), words = todayWords();
  button.hidden = target <= 0;
  if (target > 0) {
    const share = Math.min(1, words / target), text = langText(`${number(words)} / ${number(target)} słów`, `${number(words)} / ${number(target)} words`);
    $("goalStatusText").textContent = text;
    $("goalStatusFill").style.width = `${Math.round(share * 100)}%`;
    button.classList.toggle("is-reached", words >= target);
    const label = langText(`Dzienny cel: ${text} dzisiaj. Pokaż szczegóły`, `Daily goal: ${text} today. Show the details`);
    button.setAttribute("aria-label", label);
    button.dataset.tooltip = label;
  }
  $("goalPopWords").textContent = target > 0 ? langText(`${number(words)} z ${number(target)}`, `${number(words)} of ${number(target)}`) : number(words);
  $("goalPopTime").textContent = minutesText(days[today()]?.minutes ?? 0);
  $("goalPopStreak").textContent = daysText(streak(days, today(), target));
}

function setGoal(raw: string): void {
  const value = readGoal(raw.replace(/\s/g, ""));
  if (value) localStorage.setItem(GOAL_KEY, String(value)); else localStorage.removeItem(GOAL_KEY);
  for (const id of ["writingGoalInput", "goalPopInput"]) { const input = $<HTMLInputElement>(id); if (document.activeElement !== input) input.value = value ? String(value) : ""; }
  draw();
}

function showPop(open: boolean): void {
  const pop = $("goalPop"), button = $("goalStatus");
  pop.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  if (!open) return;
  draw();
  const box = button.getBoundingClientRect();
  pop.style.right = `${Math.max(12, window.innerWidth - box.right)}px`;
  pop.style.bottom = `${Math.max(12, window.innerHeight - box.top + 6)}px`;
  $("goalPopInput").focus();
}

function bindGoalInputs(): void {
  for (const id of ["writingGoalInput", "goalPopInput"]) {
    const input = $<HTMLInputElement>(id);
    input.placeholder = "0";
    input.addEventListener("input", () => { input.value = input.value.replace(/\D/g, ""); setGoal(input.value); });
    input.addEventListener("change", () => setGoal(input.value));
  }
}

export function installWritingGoal(): void {
  loadDays();
  bindGoalInputs();
  onEditorEdit(onEdit);
  const button = $("goalStatus"), pop = $("goalPop");
  button.addEventListener("click", () => showPop(pop.hidden));
  pop.addEventListener("keydown", event => { if (event.key === "Escape") { event.stopPropagation(); showPop(false); button.focus(); } });
  document.addEventListener("pointerdown", event => { if (!pop.hidden && !pop.contains(event.target as Node) && !button.contains(event.target as Node)) showPop(false); });
  document.addEventListener("typenova:language-changed", draw);
  // A new day begins at midnight even when nothing is written.
  window.setInterval(draw, 60_000);
  window.addEventListener("beforeunload", saveNow);
  setGoal(localStorage.getItem(GOAL_KEY) ?? "");
}
