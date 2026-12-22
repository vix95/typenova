/** The dated tasks of the notes of the open projects (`- [ ] … @2026-12-24`), read by the host in one pass per project. Read again when files change or are saved, at most every half minute otherwise; the start page, the tasks page and the reminder at the start use them. Hidden (incognito) notes are left out. */
import { documentState } from "../documents/document-state";
import { showFileTab } from "../documents/file-navigation";
import { view } from "../editor/editor-view";
import { scanMarkdownProject } from "../filesystem/markdown-project";
import { langText } from "../i18n/language";
import { navigateToHeadingLine } from "../outline/outline";
import { shown } from "../privacy/incognito";
import { showActionToast, showToast } from "../ui/toast";
import { dayOf } from "./board-model";
import { dueNow, tasksOfNote, type NoteTask } from "./note-tasks-model";

export const NOTE_TASKS_EVENT = "typenova:note-tasks-changed";
const FRESH_MS = 30_000, REMINDED_KEY = "typenova.noteTasks.reminded";

let tasks: NoteTask[] = [];
let readAt = 0;
let stale = true;
let reading: Promise<void> | null = null;

/** The tasks as they were read last (hidden notes left out). */
export const noteTasks = (): readonly NoteTask[] => shown(tasks, task => task.path);

async function readAll(): Promise<void> {
  const found: NoteTask[] = [];
  for (const root of documentState.projectRoots) for (const file of await scanMarkdownProject(root)) if (file.text.includes("@")) found.push(...tasksOfNote(file.path, file.text));
  const changed = JSON.stringify(found) !== JSON.stringify(tasks);
  tasks = found;
  readAt = Date.now();
  stale = false;
  if (changed) document.dispatchEvent(new CustomEvent(NOTE_TASKS_EVENT));
}

/** Reads the tasks again when they may have changed; a reading going on is shared. */
export function refreshNoteTasks(force = false): Promise<void> {
  if (reading) return reading;
  if (!force && !stale && Date.now() - readAt < FRESH_MS) return Promise.resolve();
  reading = readAll().catch(error => console.warn("Could not read the tasks of the notes", error)).finally(() => { reading = null; });
  return reading;
}

/** Opens the note of a task at its line. */
export async function openNoteTask(task: NoteTask): Promise<void> {
  if (await showFileTab(task.path) !== "shown") { showToast(langText("Nie można otworzyć tej notatki.", "This note could not be opened.")); return; }
  navigateToHeadingLine(Math.min(task.line, view.state.doc.lines));
}

/** Once a day, at the first reading: how many tasks of the notes are due today or late. */
function remind(showStart: () => void): void {
  const today = dayOf(Date.now()), count = dueNow(noteTasks(), today);
  if (!count || localStorage.getItem(REMINDED_KEY) === today) return;
  localStorage.setItem(REMINDED_KEY, today);
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  const text = count === 1 ? langText("1 zadanie z notatek na dziś lub po terminie.", "1 task of the notes is due today or late.") : langText(`${count} ${few ? "zadania" : "zadań"} z notatek na dziś lub po terminie.`, `${count} tasks of the notes are due today or late.`);
  showActionToast(text, langText("Pokaż", "Show"), showStart);
}

export function installNoteTasks(showStart: () => void): void {
  const mark = (): void => { stale = true; };
  for (const event of ["typenova:files-changed", "typenova:file-saved", "typenova:daily-notes-changed", "typenova:path-moved"]) document.addEventListener(event, mark);
  // The first reading waits for the window to settle; the reminder comes after it.
  window.setTimeout(() => void refreshNoteTasks(true).then(() => remind(showStart)), 4000);
}
