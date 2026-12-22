/** The dated tasks of the notes of the open projects (`- [ ] … @2026-12-24`), read by the host in one pass per project. Read again when files change or are saved, at most every half minute otherwise; the start page, the tasks page and the reminders use them. Hidden (incognito) notes are left out. */
import { documentState } from "../documents/document-state";
import { showFileTab } from "../documents/file-navigation";
import { view } from "../editor/editor-view";
import { scanMarkdownProject } from "../filesystem/markdown-project";
import { langText } from "../i18n/language";
import { navigateToHeadingLine } from "../outline/outline";
import { shown } from "../privacy/incognito";
import { showToast } from "../ui/toast";
import { installTaskNotices } from "./task-notices";
import { tasksOfNote, type NoteTask } from "./note-tasks-model";

export const NOTE_TASKS_EVENT = "typenova:note-tasks-changed";
const FRESH_MS = 30_000;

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

export function installNoteTasks(showStart: () => void): void {
  const mark = (): void => { stale = true; };
  for (const event of ["typenova:files-changed", "typenova:file-saved", "typenova:daily-notes-changed", "typenova:path-moved"]) document.addEventListener(event, mark);
  installTaskNotices(showStart);
}
