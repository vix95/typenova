/** The work of a session while it goes on: whether it thinks, works or waits for the person, the questions that wait for an answer, and who wants to know about changes. What is kept is in the session itself. */
import { newId } from "../app/data-store";
import { saveSoon } from "./session-store";
import type { Entry, Session, ToolEntry } from "./session-model";
import type { Mode } from "./permission-model";
import type { Question } from "./tool-specs";
import { Stopped } from "./agent-backend";

/** What the person is asked. A question belongs to a tool in the conversation and is answered there. */
export type Ask =
  | { kind: "change"; outside: boolean }
  | { kind: "command"; command: string; rule: string | null; grave: boolean }
  | { kind: "outside"; path: string }
  | { kind: "server"; server: string; tool: string }
  | { kind: "screen"; monitor: number | null }
  | { kind: "plan" }
  | { kind: "questions"; questions: Question[] };
export interface Decision { allow: boolean; /** Not to be asked about again. */ always?: boolean; /** What the person wrote with it. */ note?: string; answers?: string[][]; mode?: Mode }

/** `via`: sent by a /loop or a /goal, not typed now. `reminder`: told to the model with the message and not shown. */
export interface Message { text: string; images: { mediaType: string; data: string }[]; via?: "loop" | "goal"; reminder?: string }

export interface Run {
  session: Session;
  controller: AbortController;
  /** What the person wrote while the agent was at work; it is handed over at the next step. */
  queue: Message[];
  asks: Map<string, { ask: Ask; answer: (decision: Decision) => void }>;
  /** What is going on, for the line under the conversation. */
  step: "thinking" | "writing" | "working" | "summing" | "waiting-service" | "checking";
  since: number;
  /** A helper's part of the work: it cannot ask the person, so every question is answered with no. */
  alone?: boolean;
}

const runs = new Map<string, Run>();
export const runOf = (id: string): Run | undefined => runs.get(id);
export const isRunning = (id: string): boolean => runs.has(id);
/** A session waits for the person when it asks something, or when a member of its team does. */
export const isWaiting = (id: string): boolean => !!runs.get(id)?.asks.size || [...runs.values()].some(run => run.session.parent === id && run.asks.size > 0);

/** `entry` is the one that changed; null when anything may have. */
type Listener = (session: Session, entry: Entry | null) => void;
const listeners = new Set<Listener>();
export function onSessionWork(listener: Listener): void { listeners.add(listener); }

export function changed(session: Session, entry: Entry | null = null): void {
  for (const listener of listeners) listener(session, entry);
  saveSoon(session);
}

export function addEntry<T extends Entry>(session: Session, entry: Omit<T, "id"> & { id?: string }): T {
  const made = { ...entry, id: entry.id ?? newId() } as T;
  session.entries.push(made);
  session.updated = Date.now();
  changed(session);
  return made;
}

/** Takes away what an answer that has to be asked for again had already shown. */
export function dropEntries(session: Session, ids: ReadonlySet<string>): void {
  session.entries = session.entries.filter(entry => !ids.has(entry.id));
  changed(session);
}

export function beginRun(session: Session): Run {
  const run: Run = { session, controller: new AbortController(), queue: [], asks: new Map(), step: "thinking", since: Date.now() };
  runs.set(session.id, run);
  return run;
}

export function endRun(run: Run): void {
  if (runs.get(run.session.id) === run) runs.delete(run.session.id);
  changed(run.session);
}

export function setStep(run: Run, step: Run["step"]): void {
  if (run.step === step) return;
  run.step = step;
  changed(run.session);
}

/** Asks the person and waits. Stopping the work ends the waiting. */
export function askPerson(run: Run, entry: ToolEntry, ask: Ask): Promise<Decision> {
  if (run.alone) return Promise.resolve({ allow: false });
  return new Promise((resolve, reject) => {
    const { signal } = run.controller;
    const leave = (): void => { run.asks.delete(entry.id); signal.removeEventListener("abort", stop); };
    const stop = (): void => { leave(); reject(new Stopped(null)); };
    if (signal.aborted) { reject(new Stopped(null)); return; }
    signal.addEventListener("abort", stop, { once: true });
    entry.state = "waiting";
    run.asks.set(entry.id, { ask, answer: decision => { leave(); entry.state = decision.allow ? "running" : "refused"; changed(run.session, entry); resolve(decision); } });
    changed(run.session, entry);
  });
}

export const askOf = (sessionId: string, entryId: string): Ask | null => runs.get(sessionId)?.asks.get(entryId)?.ask ?? null;
export const answerAsk = (sessionId: string, entryId: string, decision: Decision): void => runs.get(sessionId)?.asks.get(entryId)?.answer(decision);
export const stopRun = (id: string): void => runs.get(id)?.controller.abort();
export const stopAll = (): void => { for (const run of runs.values()) run.controller.abort(); };

// ---- Commands that go on in the background

const staying = new Map<string, string>();
export const stays = (entryId: string): boolean => staying.has(entryId);
export function setStaying(session: Session, entryId: string, on: boolean): void {
  if (on) staying.set(entryId, session.id); else staying.delete(entryId);
  changed(session);
}
export const stayingIn = (sessionId: string): string[] => [...staying].filter(([, id]) => id === sessionId).map(([entry]) => entry);
