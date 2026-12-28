/** The sessions of the agent on this computer: the list, and one file for each in the application data (never in the project). A session is read when it is opened and written a moment after it changed. */
import { BaseDirectory, mkdir, readTextFile, remove, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { createStore, newId } from "../app/data-store";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";
import { defaultChoices, headOf, newSession, parseChoices, parseHeads, parseSession, type Choices, type Session, type SessionHead } from "./session-model";

const FOLDER = "agent", base = { baseDir: BaseDirectory.AppData };
const CHOICES_KEY = "typenova.agent.choices", RULES_KEY = "typenova.agent.rules";
const SAVE_DELAY_MS = 800;

const fileOf = (id: string): string => `${FOLDER}/${id}.json`;
const heads = createStore<SessionHead[]>("agent-sessions", () => [], raw => parseHeads(JSON.stringify(raw)));
export const sessionsReady = heads.ready;
export const sessionHeads = (): readonly SessionHead[] => heads.get();
export const onSessionsChanged = heads.onChange;

/** The sessions that were opened or made since the program started. */
const open = new Map<string, Session>();
const timers = new Map<string, number>();
let queue: Promise<unknown> = Promise.resolve();
let complained = false;

async function write(session: Session): Promise<void> {
  try {
    await mkdir(FOLDER, { ...base, recursive: true });
    await writeTextFile(`${fileOf(session.id)}.new`, JSON.stringify(session), base);
    await rename(`${fileOf(session.id)}.new`, fileOf(session.id), { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
    complained = false;
  } catch (error) {
    console.warn("A session could not be saved", error);
    if (!complained) showToast(langText("Nie udało się zapisać sesji. Zostaje do zamknięcia programu.", "The session could not be saved. It stays until the program is closed."));
    complained = true;
  }
}

function saveNow(id: string): void {
  window.clearTimeout(timers.get(id));
  timers.delete(id);
  const session = open.get(id);
  if (!session) return;
  heads.set([headOf(session), ...heads.get().filter(head => head.id !== id)]);
  queue = queue.then(() => (open.has(id) ? write(session) : undefined));
}

/** The session changed: its file follows in a moment. An empty one is not kept; a new one is in the list at once. */
export function saveSoon(session: Session): void {
  if (!session.entries.length || timers.has(session.id) || !open.has(session.id)) return;
  if (!heads.get().some(head => head.id === session.id)) { saveNow(session.id); return; }
  timers.set(session.id, window.setTimeout(() => saveNow(session.id), SAVE_DELAY_MS));
}

export const flushSessions = (): void => { for (const id of [...timers.keys()]) saveNow(id); };

/** A list kept before 0.5.230 does not say which sessions are of a team: each of those is read once to know, and the list keeps it. */
export async function learnKinds(): Promise<void> {
  await heads.ready;
  const unknown = heads.get().filter(head => head.team === undefined);
  if (!unknown.length) return;
  const known = new Map<string, boolean>();
  for (const head of unknown) {
    const session = open.get(head.id) ?? await readTextFile(fileOf(head.id), base).then(parseSession).catch(() => null);
    known.set(head.id, !!session?.team);
  }
  heads.set(heads.get().map(head => (head.team === undefined && known.has(head.id) ? { ...head, team: known.get(head.id) } : head)));
}

export function createSession(folder: string, choices: Choices): Session {
  const session = newSession(newId(), folder, choices, Date.now());
  open.set(session.id, session);
  return session;
}

/** A session by its id: the one that is open already, else read from its file. Null when there is none to be read. */
export async function openSession(id: string): Promise<Session | null> {
  const known = open.get(id);
  if (known) return known;
  try {
    const session = parseSession(await readTextFile(fileOf(id), base));
    // It may have been opened a second time while the file was read.
    if (session && !open.has(id)) open.set(id, session);
  } catch (error) { console.warn("A session could not be read", error); }
  return open.get(id) ?? null;
}

export async function deleteSession(id: string): Promise<void> {
  window.clearTimeout(timers.get(id));
  timers.delete(id);
  open.delete(id);
  heads.set(heads.get().filter(head => head.id !== id));
  queue = queue.then(async () => { try { await remove(fileOf(id), base); } catch { /* it was never written */ } });
  await queue;
}

export async function renameSession(id: string, title: string): Promise<void> {
  const session = await openSession(id);
  if (!session) return;
  session.title = title;
  session.named = true;
  saveNow(id);
}

// ---- What a new session begins with, and what the person has allowed for good

const stored = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; } };
const store = (key: string, value: unknown): void => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* it is just not remembered */ } };

export const lastChoices = (): Choices => { const value = stored(CHOICES_KEY); return value ? parseChoices(value) : defaultChoices(); };
/** Planning and working without questions are chosen for one session at a time. */
export const rememberChoices = ({ model, effort, contextSize, mode, web }: Choices): void => store(CHOICES_KEY, { model, effort, contextSize, mode: mode === "edits" ? mode : "ask", web });

const ruleKey = (folder: string): string => folder.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
/** Commands allowed for good in a folder. Kept on this computer: a project that came from somewhere else cannot bring its own. */
export function rulesOf(folder: string): string[] {
  const all = stored(RULES_KEY), rules = typeof all === "object" && all !== null ? (all as Record<string, unknown>)[ruleKey(folder)] : null;
  return Array.isArray(rules) ? rules.filter((rule): rule is string => typeof rule === "string") : [];
}
export function setRules(folder: string, rules: readonly string[]): void {
  const all = stored(RULES_KEY), next = typeof all === "object" && all !== null && !Array.isArray(all) ? { ...all as Record<string, unknown> } : {};
  if (rules.length) next[ruleKey(folder)] = [...new Set(rules)]; else delete next[ruleKey(folder)];
  store(RULES_KEY, next);
}
