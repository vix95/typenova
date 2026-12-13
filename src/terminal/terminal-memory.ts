/** Keeps what `terminal-memory-model.ts` describes in the application data folder of this computer (never in the project): one file per terminal and one for the history of commands. */
import { BaseDirectory, mkdir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";
import { parseHistory, parseSavedTerminal, withCommands, type CommandEntry, type SavedTerminal } from "./terminal-memory-model";

const FOLDER = "terminals", HISTORY_FILE = `${FOLDER}/history.json`, KEY = "typenova.terminal.remember";
const inAppData = { baseDir: BaseDirectory.AppData };
/** Output can go on for long: a screen is saved this long after its first unsaved change, not after the last one. */
const SAVE_DELAY_MS = 1000;

const fileOf = (id: string): string => `${FOLDER}/screen-${id}.json`;
export const rememberTerminals = (): boolean => readPreferenceFlag(KEY, true);

async function write(file: string, text: string): Promise<void> {
  await mkdir(FOLDER, { ...inAppData, recursive: true });
  await writeTextFile(file, text, inAppData);
}

/** Writes and removals run one after another, so that an older one never lands on a newer one. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn(work: () => Promise<void>): Promise<void> {
  const next = queue.then(work).catch(error => { console.warn("The terminal memory could not be written", error); });
  queue = next;
  return next;
}

// ---- Screens
const waiting = new Map<string, { timer: number; take: () => SavedTerminal | null }>();

function saveNow(id: string): void {
  const entry = waiting.get(id);
  if (!entry) return;
  window.clearTimeout(entry.timer);
  waiting.delete(id);
  const saved = rememberTerminals() ? entry.take() : null;
  if (saved) void inTurn(() => write(fileOf(id), JSON.stringify(saved)));
}

/** Saves a terminal soon; `take` gives its state at that moment (null when there is nothing to keep). */
export function rememberSoon(id: string, take: () => SavedTerminal | null): void {
  if (!rememberTerminals()) return;
  const entry = waiting.get(id);
  if (entry) { entry.take = take; return; }
  waiting.set(id, { take, timer: window.setTimeout(() => saveNow(id), SAVE_DELAY_MS) });
}

export async function recallTerminal(id: string): Promise<SavedTerminal | null> {
  if (!rememberTerminals()) return null;
  try { return parseSavedTerminal(await readTextFile(fileOf(id), inAppData)); } catch { return null; }
}

/** The terminal was closed for good. */
export function forgetTerminal(id: string): void {
  const entry = waiting.get(id);
  if (entry) { window.clearTimeout(entry.timer); waiting.delete(id); }
  void inTurn(async () => { try { await remove(fileOf(id), inAppData); } catch { /* there was none */ } });
}

// ---- History
let history: CommandEntry[] | null = null;
let added: CommandEntry[] = [];
let historyTimer = 0;

const readHistory = async (): Promise<CommandEntry[]> => { try { return parseHistory(await readTextFile(HISTORY_FILE, inAppData)); } catch { return []; } };

/** The commands, the newest first (those not yet in the file among them). */
export async function commandHistory(): Promise<CommandEntry[]> {
  history ??= await readHistory();
  return withCommands(history, added);
}

function saveHistory(): void {
  window.clearTimeout(historyTimer);
  historyTimer = 0;
  if (!added.length) return;
  const batch = added;
  added = [];
  history = withCommands(history ?? [], batch);
  // The file is read again first: another window may have added to it.
  void inTurn(async () => { history = withCommands(await readHistory(), batch); await write(HISTORY_FILE, JSON.stringify(history)); });
}

/** `corrects` is a command told before that turned out to be only the beginning of this one. */
export function addToHistory(entry: CommandEntry & { corrects?: string }): void {
  if (!rememberTerminals()) return;
  added.push(entry);
  if (!historyTimer) historyTimer = window.setTimeout(saveHistory, SAVE_DELAY_MS);
}

export function clearHistory(): Promise<void> {
  added = [];
  history = [];
  return inTurn(async () => { try { await remove(HISTORY_FILE, inAppData); } catch { /* there was none */ } });
}

/** Switching it off also removes what was kept. */
export async function setRememberTerminals(enabled: boolean): Promise<void> {
  writePreferenceFlag(KEY, enabled);
  if (enabled) return;
  for (const entry of waiting.values()) window.clearTimeout(entry.timer);
  waiting.clear();
  added = []; history = [];
  await inTurn(async () => { try { await remove(FOLDER, { ...inAppData, recursive: true }); } catch { /* there was none */ } });
}

/** The program is closing: what still waits is written at once. */
export function flushTerminalMemory(): void {
  for (const id of [...waiting.keys()]) saveNow(id);
  saveHistory();
}
