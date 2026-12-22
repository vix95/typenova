/** The daily notes: one note for each day in a folder of the first project (Settings › Files and saving: the folder, the pattern of names, a template), opened with Ctrl+Alt+D, the menu, the search, or a day of the calendar on the start page. */
import { exists, mkdir, readDir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { join } from "@tauri-apps/api/path";
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { openTextInTab } from "../documents/file-actions";
import { editOpenTab } from "../documents/link-rename-apply";
import { hasUnsavedChanges, tabForPath, textOfTab } from "../documents/open-documents";
import { saveTabQuietly } from "../documents/save-document";
import { renderTabs } from "../documents/tabs";
import { loadTextFile, saveTextFile } from "../filesystem/text-io";
import { added } from "./quick-note-model";
import { projectRootFor } from "../project/project-roots";
import { isFilesystemScopeError } from "../project/project-tree-ops";
import { langText } from "../i18n/language";
import { updateProjectTree } from "../project/project-tree-view";
import { chooseOpenFile } from "../ui/file-dialogs";
import { showToast } from "../ui/toast";
import { dayKey, dayOfName, DEFAULT_PATTERN, fileNameFor, noteText, patternProblem } from "./daily-note-model";

const FOLDER_KEY = "typenova.daily.folder", PATTERN_KEY = "typenova.daily.pattern", TEMPLATE_KEY = "typenova.daily.template";

export const dailyFolder = (): string => (localStorage.getItem(FOLDER_KEY) ?? "").trim() || langText("Dziennik", "Journal");
export const dailyPattern = (): string => { const pattern = localStorage.getItem(PATTERN_KEY) ?? ""; return pattern && !patternProblem(pattern) ? pattern : DEFAULT_PATTERN; };
const dailyTemplate = (): string => localStorage.getItem(TEMPLATE_KEY) ?? "";
export const today = (): string => dayKey(new Date());

/** The day in words, in the language of the program: "wtorek, 22 grudnia 2026". */
export const dayTitle = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString(langText("pl-PL", "en-GB"), { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** The folder of the daily notes, or null when no project is open or the folder would leave it. */
async function folderPath(): Promise<string | null> {
  const root = documentState.projectRoots[0] ?? documentState.projectRoot;
  if (!root) return null;
  const folder = await join(root, ...dailyFolder().split(/[\\/]+/).filter(Boolean));
  return projectRootFor(folder) ? folder : null;
}

/** The days of the notes in the folder (`YYYY-MM-DD`); empty when there is no folder yet. */
export async function daysWithNotes(): Promise<Set<string>> {
  const folder = await folderPath(), days = new Set<string>();
  if (!folder || !await exists(folder).catch(() => false)) return days;
  const pattern = dailyPattern();
  for (const entry of await readDir(folder).catch(() => [])) {
    const day = entry.isFile ? dayOfName(pattern, entry.name) : null;
    if (day) days.add(day);
  }
  return days;
}

async function templateText(): Promise<string | null> {
  const path = dailyTemplate();
  if (!path) return null;
  try { return await readTextFile(path); }
  catch { showToast(langText("Nie można odczytać szablonu notatki dziennej; użyto samego nagłówka.", "The template of the daily note could not be read; a heading alone was used.")); return null; }
}

/** Deletes the note of a day like the tree deletes a file: after a question, and its tab closes. */
export async function deleteDailyNote(day: string): Promise<void> {
  const folder = await folderPath();
  if (!folder) return;
  try {
    const path = await join(folder, fileNameFor(dailyPattern(), day));
    if (!await exists(path)) { showToast(langText("Tej notatki już nie ma.", "This note is no longer there.")); return; }
    await (await import("../project/tree-context-menu")).deleteProjectEntry(path, false);
  } catch (error) { showToast(`${langText("Nie udało się usunąć notatki", "The note could not be deleted")}: ${String(error)}`); }
}

/** Makes the note of a day, from the template or with a heading alone, and gives its text. */
async function makeNote(folder: string, path: string, day: string): Promise<string> {
  await mkdir(folder, { recursive: true });
  const text = noteText(await templateText(), day, dayTitle(day));
  await writeTextFile(path, text);
  await updateProjectTree().catch(() => undefined);
  document.dispatchEvent(new CustomEvent("typenova:daily-notes-changed"));
  return text;
}

/** Adds an item at the end of today's note, which is made when it is not there; an open note is changed in its editor and saved, unless it had unsaved changes before. Says why it could not, or null. */
export async function appendToToday(item: string): Promise<string | null> {
  const folder = await folderPath(), day = today();
  if (!folder) return langText("Najpierw dodaj w programie folder projektu.", "Add a project folder in the program first.");
  const path = await join(folder, fileNameFor(dailyPattern(), day)), tab = tabForPath(path);
  if (tab) {
    const doc = textOfTab(tab), clean = !hasUnsavedChanges(tab);
    if (!editOpenTab(tab, doc, [{ from: doc.length, to: doc.length, insert: added(doc.toString(), item) }])) return langText("Notatka właśnie się zmienia. Spróbuj jeszcze raz.", "The note is just changing. Try again.");
    if (clean) await saveTabQuietly(tab); else renderTabs();
    return null;
  }
  if (!await exists(path)) await makeNote(folder, path, day);
  const loaded = await loadTextFile(path);
  await saveTextFile(path, loaded.text + added(loaded.text, item), loaded);
  document.dispatchEvent(new CustomEvent("typenova:file-saved", { detail: { path } }));
  return null;
}

/** Opens the note of a day (today by default), making it first when there is none. */
export async function openDailyNote(day = today()): Promise<void> {
  const folder = await folderPath();
  if (!folder) { showToast(documentState.projectRoots.length ? langText("Folder notatek dziennych wychodzi poza projekt. Zmień go w Ustawieniach › Pliki i zapis.", "The folder of the daily notes leaves the project. Change it in Settings › Files and saving.") : langText("Najpierw dodaj folder projektu: notatki dzienne są w jego folderze „Dziennik”.", "Add a project folder first: the daily notes are kept in a folder of it.")); return; }
  try {
    const path = await join(folder, fileNameFor(dailyPattern(), day));
    if (await exists(path)) { const loaded = await loadTextFile(path); openTextInTab(path, loaded.text, loaded); return; }
    openTextInTab(path, await makeNote(folder, path, day));
  } catch (error) {
    showToast(isFilesystemScopeError(error) ? langText("Brak dostępu do folderu projektu. Otwórz go ponownie.", "No access to the project folder. Open it again.") : `${langText("Nie udało się otworzyć notatki dziennej", "The daily note could not be opened")}: ${String(error)}`);
  }
}

function bindSettings(): void {
  const folder = $<HTMLInputElement>("dailyFolderInput"), pattern = $<HTMLInputElement>("dailyPatternInput"), error = $("dailyPatternError");
  const fill = (): void => {
    folder.placeholder = langText("Dziennik", "Journal");
    folder.value = localStorage.getItem(FOLDER_KEY) ?? "";
    pattern.value = localStorage.getItem(PATTERN_KEY) || DEFAULT_PATTERN;
    $("dailyTemplatePath").textContent = dailyTemplate() || langText("Brak: sam nagłówek z datą.", "None: a heading with the date alone.");
    $("dailyTemplateClear").hidden = !dailyTemplate();
  };
  folder.addEventListener("change", () => { const value = folder.value.trim(); if (value.split(/[\\/]+/).includes("..")) { folder.value = localStorage.getItem(FOLDER_KEY) ?? ""; return; } localStorage.setItem(FOLDER_KEY, value); document.dispatchEvent(new CustomEvent("typenova:daily-notes-changed")); });
  pattern.addEventListener("input", () => {
    const problem = patternProblem(pattern.value.trim());
    error.hidden = !problem;
    error.textContent = problem === "parts" ? langText("Wzór musi mieć YYYY, MM i DD.", "The pattern must have YYYY, MM and DD.") : langText("Wzór ma znak, którego nie może mieć nazwa pliku.", "The pattern has a character a file name cannot have.");
    if (!problem) { localStorage.setItem(PATTERN_KEY, pattern.value.trim()); document.dispatchEvent(new CustomEvent("typenova:daily-notes-changed")); }
  });
  $("dailyTemplateChoose").addEventListener("click", () => void chooseOpenFile({ title: langText("Szablon notatki dziennej", "The template of the daily note") }).then(path => { if (path) { localStorage.setItem(TEMPLATE_KEY, path); fill(); } }));
  $("dailyTemplateClear").addEventListener("click", () => { localStorage.removeItem(TEMPLATE_KEY); fill(); });
  document.addEventListener("typenova:language-changed", fill);
  fill();
}

export function installDailyNotes(): void {
  bindSettings();
  $("menuDailyNote").addEventListener("click", () => void openDailyNote());
  window.addEventListener("keydown", event => {
    if (event.ctrlKey && event.altKey && !event.shiftKey && !event.metaKey && event.code === "KeyD") { event.preventDefault(); event.stopPropagation(); void openDailyNote(); }
  }, true);
}
