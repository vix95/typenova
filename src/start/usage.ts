/** Counts which notes are used: a document counts when it stays in front for a moment, so that walking through tabs or previews does not. Kept in this program only. */
import { createStore } from "../app/data-store";
import { isDetachedWindow } from "../app/detached-window";
import { documentState } from "../documents/document-state";
import { countUse, emptyUsage, forgetNote, mostUsed, movedNotes, readUsage, weightNow, type Usage } from "./usage-model";

const LOOKED_AT_MS = 3000;
const store = createStore("usage", emptyUsage, readUsage);
let timer = 0;

export const usageReady = store.ready;
export const mostUsedNotes = (limit: number): Usage[] => mostUsed(store.get(), Date.now(), limit);
export const forgetUse = (path: string): void => store.set(forgetNote(store.get(), path));

/** How often each note is used, from 0 to 1, by its path in lower case with forward slashes. */
export function usageShares(): Record<string, number> {
  const now = Date.now(), notes = store.get().notes.map(note => ({ path: note.path.replace(/\\/g, "/").toLowerCase(), weight: weightNow(note, now) }));
  const most = Math.max(1, ...notes.map(note => note.weight));
  return Object.fromEntries(notes.map(note => [note.path, note.weight / most]));
}

export function installUsage(): void {
  if (isDetachedWindow) return;
  document.addEventListener("typenova:document-shown", () => {
    window.clearTimeout(timer);
    const path = documentState.currentPath;
    if (path) timer = window.setTimeout(() => { if (documentState.currentPath === path) void store.ready.then(() => store.set(countUse(store.get(), path, Date.now()))); }, LOOKED_AT_MS);
  });
  document.addEventListener("typenova:path-moved", event => { const { from, to } = (event as CustomEvent<{ from: string; to: string }>).detail; store.set(movedNotes(store.get(), from, to)); });
}
