/**
 * The settings kept in a file the person chose (Settings › Data), for example in a repository shared by several computers. Every change of a
 * shared setting is written there a moment later; at the start, and when the window gets the focus, a file changed elsewhere is taken (at the
 * start at once, later after asking, because most settings are read when the window starts). What belongs to this computer never goes there.
 */
import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { langText } from "../i18n/language";
import { showActionToast, showToast } from "../ui/toast";
import { makeSettingsFile, readSettingsFile, SETTINGS_FILE_KEY, settingShared, settingsToApply, type SettingsFile } from "./config-transfer-model";

const APPLIED_KEY = "typenova.settingsFileApplied";
const WRITE_DELAY_MS = 600;

let lastText = "";
let writeTimer = 0;
let applying = false;

export const settingsFile = (): string | null => { try { return localStorage.getItem(SETTINGS_FILE_KEY) || null; } catch { return null; } };

function entries(): [string, string][] {
  const list: [string, string][] = [];
  for (let index = 0; index < localStorage.length; index++) { const key = localStorage.key(index); if (key) list.push([key, localStorage.getItem(key) ?? ""]); }
  return list;
}

const fileText = (): string => `${JSON.stringify(makeSettingsFile(entries()), null, 1)}\n`;

async function writeNow(): Promise<void> {
  const path = settingsFile();
  if (!path) return;
  const text = fileText();
  if (text === lastText) return;
  try { await writeTextFile(path, text); lastText = text; }
  catch (error) { showToast(langText(`Nie udało się zapisać ustawień w ${path}: ${error}`, `The settings could not be saved in ${path}: ${error}`)); }
}

function writeSoon(): void {
  window.clearTimeout(writeTimer);
  writeTimer = window.setTimeout(() => void writeNow(), WRITE_DELAY_MS);
}

/** Every change of a shared setting, from any part of the program, is written to the file a moment later. */
function followChanges(): void {
  const storage = Storage.prototype;
  const setItem = storage.setItem, removeItem = storage.removeItem;
  storage.setItem = function (this: Storage, key: string, value: string) { setItem.call(this, key, value); if (this === localStorage && !applying && settingShared(key) && settingsFile()) writeSoon(); };
  storage.removeItem = function (this: Storage, key: string) { removeItem.call(this, key); if (this === localStorage && !applying && settingShared(key) && settingsFile()) writeSoon(); };
}

async function readFile(path: string): Promise<{ file: SettingsFile | null; text: string } | null> {
  try { if (!await exists(path)) return null; const text = await readTextFile(path); return { file: readSettingsFile(text), text }; } catch { return null; }
}

/** Puts the settings of the file in place; true when anything changed. */
function apply(file: SettingsFile): boolean {
  const { remove, write } = settingsToApply(entries(), file);
  if (!remove.length && !Object.keys(write).length) return false;
  applying = true;
  try { for (const key of remove) localStorage.removeItem(key); for (const [key, value] of Object.entries(write)) localStorage.setItem(key, value); } finally { applying = false; }
  return true;
}

/** At the start: a file changed elsewhere is taken, and the window starts once more with it (only once, so a file that cannot be applied does not loop). */
async function takeAtStart(): Promise<void> {
  const path = settingsFile();
  if (!path) return;
  const read = await readFile(path);
  if (!read?.file) { if (!read) await writeNow(); return; }
  lastText = read.text;
  const again = sessionStorage.getItem(APPLIED_KEY) === read.text;
  if (!again && apply(read.file)) { sessionStorage.setItem(APPLIED_KEY, read.text); window.location.reload(); }
}

/** Later, when the window gets the focus: a file changed elsewhere is offered, and taken by starting the window again. */
async function lookAgain(): Promise<void> {
  const path = settingsFile();
  if (!path) return;
  const read = await readFile(path);
  if (!read?.file || read.text === lastText) return;
  lastText = read.text;
  if (!settingsToApply(entries(), read.file).remove.length && !Object.keys(settingsToApply(entries(), read.file).write).length) return;
  const file = read.file;
  showActionToast(langText("Ustawienia w pliku zmieniły się na innym komputerze.", "The settings in the file changed on another computer."), langText("Wczytaj", "Load"), () => { apply(file); sessionStorage.setItem(APPLIED_KEY, read.text); window.location.reload(); });
}

/** Keeps the settings in `path` (null: only in TypeNova's memory). "file": the settings in the file are taken; "mine": the settings now are written there. */
export async function placeSettings(path: string | null, take: "file" | "mine"): Promise<void> {
  try { if (path) localStorage.setItem(SETTINGS_FILE_KEY, path); else localStorage.removeItem(SETTINGS_FILE_KEY); } catch { /* not remembered */ }
  if (!path) return;
  const read = take === "file" ? await readFile(path) : null;
  if (read?.file) { lastText = read.text; if (apply(read.file)) { sessionStorage.setItem(APPLIED_KEY, read.text); window.location.reload(); } return; }
  lastText = "";
  await writeNow();
}

/** Whether a chosen file holds settings, nothing yet, or something else. */
export async function settingsFileKind(path: string): Promise<"empty" | "data" | "foreign"> {
  const read = await readFile(path);
  if (!read || !read.text.trim()) return "empty";
  return read.file ? "data" : "foreign";
}

export function installSettingsFile(): void {
  followChanges();
  void takeAtStart();
  window.addEventListener("focus", () => void lookAgain());
}
