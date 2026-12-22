/** What is told about the tasks: once a day how many are due (of the notes and of the board), and a task with an hour when it comes. While the program is in view it says so in its window, otherwise the system does, when the person wants it (Settings › Files and saving). */
import { invoke } from "@tauri-apps/api/core";
import { $ } from "../app/dom";
import { langText } from "../i18n/language";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";
import { showActionToast, showToast } from "../ui/toast";
import { dayOf, daysToDue } from "./board-model";
import { boardById, boardData, tasksReady } from "./board-store";
import { dueNow, reminderKey, timeCome, type NoteTask } from "./note-tasks-model";
import { noteTasks, openNoteTask, refreshNoteTasks } from "./note-tasks";

const SETTING = "typenova.notifications", REMINDED_KEY = "typenova.noteTasks.reminded", TOLD_KEY = "typenova.noteTasks.told", EVERY_MS = 20_000;

const systemToo = (): boolean => readPreferenceFlag(SETTING, true);

/** Told already today: the day and the keys of the tasks. */
function told(today: string): Set<string> {
  try { const kept = JSON.parse(localStorage.getItem(TOLD_KEY) ?? "null") as { day?: string; keys?: string[] } | null; return new Set(kept?.day === today && Array.isArray(kept.keys) ? kept.keys : []); } catch { return new Set(); }
}

async function notifySystem(title: string, body: string): Promise<boolean> {
  if (!systemToo()) return false;
  try { await invoke("notify", { title, body }); return true; } catch (error) { console.warn("The system could not show the message", error); return false; }
}

/** The open tasks of the board that are due today or late. */
const boardDue = (now: number): number => boardData().tasks.filter(task => {
  const left = daysToDue(task, now);
  return !task.closed && !task.archived && left !== null && left <= 0 && !boardById(task.board)?.stages.find(stage => stage.id === task.stage)?.closes;
}).length;

function dailyWord(today: string, showStart: () => void): void {
  if (localStorage.getItem(REMINDED_KEY) === today) return;
  const count = dueNow(noteTasks(), today) + boardDue(Date.now());
  if (!count) return;
  localStorage.setItem(REMINDED_KEY, today);
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  const text = count === 1 ? langText("1 zadanie na dziś lub po terminie.", "1 task is due today or late.") : langText(`${count} ${few ? "zadania" : "zadań"} na dziś lub po terminie.`, `${count} tasks are due today or late.`);
  showActionToast(text, langText("Pokaż", "Show"), showStart);
  if (!document.hasFocus()) void notifySystem(langText("Zadania", "Tasks"), text);
}

function hourCame(task: NoteTask): void {
  const text = `${task.time} ${task.title}`;
  showActionToast(text, langText("Pokaż", "Show"), () => void openNoteTask(task), 60_000);
  if (!document.hasFocus()) void notifySystem(langText("Zadanie", "Task"), text);
}

async function look(showStart: () => void): Promise<void> {
  await refreshNoteTasks();
  const now = new Date(), today = dayOf(now.getTime()), clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`, keys = told(today);
  dailyWord(today, showStart);
  const due = timeCome(noteTasks(), today, clock, keys);
  if (!due.length) return;
  for (const task of due) keys.add(reminderKey(task));
  localStorage.setItem(TOLD_KEY, JSON.stringify({ day: today, keys: [...keys] }));
  for (const task of due) hourCame(task);
}

export function installTaskNotices(showStart: () => void): void {
  const toggle = $<HTMLInputElement>("notificationsToggle");
  toggle.checked = systemToo();
  toggle.addEventListener("change", () => {
    writePreferenceFlag(SETTING, toggle.checked);
    // The first message shows what they look like, and whether the system lets them through.
    if (toggle.checked) void notifySystem("TypeNova", langText("Tak będą wyglądać przypomnienia.", "The reminders will look like this.")).then(shown => { if (!shown) showToast(langText("System nie pokazał powiadomienia.", "The system did not show the message.")); });
  });
  // The first reading waits for the window to settle.
  window.setTimeout(() => {
    void tasksReady.then(() => look(showStart));
    window.setInterval(() => void look(showStart), EVERY_MS);
  }, 4000);
}
