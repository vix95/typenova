/** The `/loop` and the `/goal` of each session while the program runs. They belong to the session and end with the program: nothing is sent by itself after a restart. The tools of the agent, the loop of the agent and the page read the same state here. */
import { MINUTE_MS, wakeMinutes } from "./loop-model";

export interface Loop {
  prompt: string;
  /** Milliseconds between the rounds; null: the agent chooses after each round. */
  every: number | null;
  started: number;
  /** When the round that began last began, and how many there were. */
  roundStart: number;
  rounds: number;
  /** A round of this loop is the work going on now. */
  inRound: boolean;
  /** Its time has come while the session was at work: it begins when the work ends. */
  due: boolean;
  /** When the next round begins; null while a round goes on. */
  next: number | null;
  timer: number;
  /** What the agent chose with schedule_wakeup in this round. */
  wake: { minutes: number; reason: string } | null;
}

export interface Goal {
  condition: string;
  since: number;
  /** The entry of the conversation from which the check reads. */
  fromEntry: number;
  turns: number;
  tokens: number;
  /** What the last check said. */
  reason: string;
  unclear: number;
}

const loops = new Map<string, Loop>(), goals = new Map<string, Goal>();
const listeners = new Set<(sessionId: string) => void>();

export const loopOf = (sessionId: string): Loop | undefined => loops.get(sessionId);
export const goalOf = (sessionId: string): Goal | undefined => goals.get(sessionId);
export const onLoopsChanged = (listener: (sessionId: string) => void): void => { listeners.add(listener); };
export const loopsChanged = (sessionId: string): void => { for (const listener of listeners) listener(sessionId); };

export function putLoop(sessionId: string, loop: Loop | null): void {
  const before = loops.get(sessionId);
  if (before) window.clearTimeout(before.timer);
  if (loop) loops.set(sessionId, loop); else loops.delete(sessionId);
  loopsChanged(sessionId);
}

export function putGoal(sessionId: string, goal: Goal | null): void {
  if (goal) goals.set(sessionId, goal); else goals.delete(sessionId);
  loopsChanged(sessionId);
}

/** The tool schedule_wakeup: the agent chooses when the next round of a loop without a fixed interval begins. What it says back goes to the model. */
export function scheduleWake(sessionId: string, minutes: number, reason: string): { content: string; failed?: boolean } {
  const loop = loops.get(sessionId);
  if (!loop?.inRound) return { content: "No /loop is going on in this session, so nothing was scheduled.", failed: true };
  if (loop.every !== null) return { content: `This loop has a fixed interval of ${Math.round(loop.every / MINUTE_MS)} minutes; its next round comes by itself.`, failed: true };
  loop.wake = { minutes: wakeMinutes(minutes), reason };
  loopsChanged(sessionId);
  return { content: `The next round begins ${loop.wake.minutes} minutes after this one ends.` };
}
