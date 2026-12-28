/** The log of activity of the agent, kept in `localStorage` (only numbers and names of models, never the conversation), the last rows only. */
import { MAX_ACTIVITY, parseActivity, type Activity } from "./activity-model";

const STORAGE = "typenova.agent.activity";
const listeners = new Set<() => void>();

function readStored(): Activity[] {
  try { return parseActivity(JSON.parse(localStorage.getItem(STORAGE) ?? "[]")); } catch { return []; }
}

let rows: Activity[] = readStored();

function keep(): void {
  try { localStorage.setItem(STORAGE, JSON.stringify(rows)); } catch { /* it lasts until the program closes */ }
  for (const listener of listeners) listener();
}

export const activity = (): readonly Activity[] => rows;
export const onActivity = (listener: () => void): (() => void) => { listeners.add(listener); return () => listeners.delete(listener); };

export function recordActivity(row: Activity): void {
  rows = [...rows, row].slice(-MAX_ACTIVITY);
  keep();
}

export function clearActivity(): void {
  rows = [];
  keep();
}
