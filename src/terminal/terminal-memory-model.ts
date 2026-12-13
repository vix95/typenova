/** What a terminal leaves behind for the next start of the program (its screen, its folder, the command that was running) and the history of commands. Pure (no DOM, no files). */

export const MAX_HISTORY = 1000;
export const MAX_COMMAND_LENGTH = 4000;
/** Lines above the visible ones that are kept of a screen. */
export const KEPT_LINES = 1000;
const MAX_SCREEN_LENGTH = 2_000_000;

/** A terminal as it was when it was last saved. */
export interface SavedTerminal {
  /** The project folder it belongs to; the id alone is not enough, as it is read from a project file that may come from anywhere. */
  root: string | null;
  /** The folder its shell was in (null when the shell does not tell). */
  folder: string | null;
  /** The command that was running, if one was. */
  running: string | null;
  /** The last command, finished or not. */
  last: string | null;
  /** The picture: text with colours, as the screen would be told to draw it. */
  screen: string;
  at: number;
}

/** A command of the history. The same command run again in the same folder moves to the top instead of being listed twice. */
export interface CommandEntry { command: string; folder: string | null; terminal: string; name: string; at: number }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const textOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

export function parseSavedTerminal(raw: string): SavedTerminal | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || typeof value.screen !== "string" || typeof value.at !== "number" || !Number.isFinite(value.at)) return null;
    return { root: textOrNull(value.root), folder: textOrNull(value.folder), running: textOrNull(value.running), last: textOrNull(value.last), screen: value.screen.length > MAX_SCREEN_LENGTH ? "" : value.screen, at: value.at };
  } catch { return null; }
}

export function parseHistory(raw: string): CommandEntry[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter(isRecord).flatMap(item => (typeof item.command === "string" && item.command && typeof item.at === "number"
      ? [{ command: item.command, folder: textOrNull(item.folder), terminal: typeof item.terminal === "string" ? item.terminal : "", name: typeof item.name === "string" ? item.name : "", at: item.at }]
      : [])).slice(0, MAX_HISTORY);
  } catch { return []; }
}

const sameFolder = (a: string | null, b: string | null): boolean => (a ?? "").replace(/\\/g, "/").toLocaleLowerCase() === (b ?? "").replace(/\\/g, "/").toLocaleLowerCase();

/** The history (newest first) with `added` (oldest first) put on top. */
export function withCommands(history: readonly CommandEntry[], added: readonly (CommandEntry & { corrects?: string })[]): CommandEntry[] {
  let next = [...history];
  for (const { corrects, ...entry } of added) {
    // The newest entry of this terminal was read from the screen before the line was whole: the shell has told the real one now.
    const guess = corrects === undefined ? -1 : next.findIndex(item => item.terminal === entry.terminal);
    if (guess >= 0 && next[guess].command === corrects) next.splice(guess, 1);
    next = [entry, ...next.filter(item => item.command !== entry.command || item.terminal !== entry.terminal || !sameFolder(item.folder, entry.folder))];
  }
  return next.slice(0, MAX_HISTORY);
}

/** The entries that hold every word of the query (in the command or its folder), of one terminal when `terminal` is given. */
export function searchHistory(history: readonly CommandEntry[], query: string, terminal: string | null = null): CommandEntry[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return history.filter(entry => {
    if (terminal && entry.terminal !== terminal) return false;
    const text = `${entry.command} ${entry.folder ?? ""}`.toLocaleLowerCase();
    return words.every(word => text.includes(word));
  });
}

export type ShellMark = { kind: "folder"; folder: string } | { kind: "command"; command: string };

/** Reads a mark of the shell (`<key>;D;<folder>` or `<key>;C;<command>`); null when the key is not the one this shell was given, so that text a program merely prints is never taken for one. */
export function parseMark(data: string, key: string): ShellMark | null {
  if (!key || !data.startsWith(`${key};`)) return null;
  const kind = data.slice(key.length + 1, key.length + 3), value = data.slice(key.length + 3);
  if (kind === "D;") return value.trim() ? { kind: "folder", folder: value.trim() } : null;
  if (kind !== "C;") return null;
  const command = value.replace(/\\(\\|n)/g, (_all, sign: string) => (sign === "n" ? "\n" : "\\")).trim().slice(0, MAX_COMMAND_LENGTH);
  return command ? { kind: "command", command } : null;
}

/** Answers the screen gives to questions of the shell (where the cursor is, what the terminal is, whether it has the focus): they come the way of typed text, but nobody typed them. */
export const isScreenAnswer = (data: string): boolean => /^(?:\x1b\[[?>]?[\d;]*[Rcn]|\x1b\[[IO]|\x1bP[^\x1b]*\x1b\\|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))+$/.test(data);

/** The rows of a screen between the place where typing began and the cursor, as one line: what was typed. Only what is on the screen counts, so a password (which is not shown) is never among it. */
export function typedText(rows: readonly string[], startColumn: number): string {
  if (!rows.length) return "";
  return [rows[0].slice(startColumn), ...rows.slice(1)].join("").trim().slice(0, MAX_COMMAND_LENGTH);
}
