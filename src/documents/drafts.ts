/** Keeps the unsaved text of every open document in the database while it is unsaved (a second after a change, at the latest ten), so that a crash loses at most that. Only what changed is written; the draft of a document that was saved or closed is removed. */
import type { Text } from "@codemirror/state";
import { isDetachedWindow } from "../app/detached-window";
import { onEditorEdit } from "../editor/edit-hooks";
import { documentState } from "./document-state";
import { hasUnsavedChanges, textOfTab } from "./open-documents";
import type { Draft } from "./recovery-model";
import { changeDrafts } from "./recovery-store";

const PAUSE_MS = 1200, LONGEST_MS = 10_000;

/** This run of the program: its drafts are its own, those of another run were left behind. */
export const session = crypto.randomUUID();
const written = new Map<string, { text: Text; path: string | null }>();
let timer = 0, waitingSince = 0;
let queue: Promise<void> = Promise.resolve();

/** Brings the stored drafts in line with the open documents. */
export function writeDrafts(): Promise<void> {
  window.clearTimeout(timer);
  timer = 0; waitingSince = 0;
  const put: Draft[] = [], open = new Set<string>();
  for (const tab of documentState.tabs) {
    if (!hasUnsavedChanges(tab)) continue;
    open.add(tab.id);
    const text = textOfTab(tab), last = written.get(tab.id);
    if (last && last.path === tab.path && last.text.eq(text)) continue;
    written.set(tab.id, { text, path: tab.path });
    // Of those written together the one in view is the latest: it is shown again after a crash.
    put.push({ key: `${session}:${tab.id}`, session, path: tab.path, label: tab.label, text: text.toString(), updated: Date.now() + (tab.id === documentState.activeTabId ? 1 : 0) });
  }
  const remove = [...written.keys()].filter(id => !open.has(id));
  for (const id of remove) written.delete(id);
  if (!put.length && !remove.length) return queue;
  queue = queue.then(() => changeDrafts(put, remove.map(id => `${session}:${id}`))).catch(error => {
    // Tried again with the next change.
    for (const draft of put) written.delete(draft.key.slice(session.length + 1));
    console.warn("The unsaved text could not be kept", error);
  });
  return queue;
}

function writeSoon(): void {
  const now = Date.now();
  waitingSince ||= now;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void writeDrafts(), Math.max(0, Math.min(PAUSE_MS, waitingSince + LONGEST_MS - now)));
}

/** Begins once the documents of the last run are open and what was left behind has been asked about. */
export function installDrafts(): void {
  if (isDetachedWindow) return;
  onEditorEdit(writeSoon);
  for (const event of ["typenova:tabs-rendered", "typenova:file-saved"]) document.addEventListener(event, writeSoon);
  window.addEventListener("beforeunload", () => void writeDrafts());
  writeSoon();
}
