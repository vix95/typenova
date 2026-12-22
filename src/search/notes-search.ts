/**
 * Searching the notes of every open project by words and by meaning. The notes are read in the background: the worker cuts them into passages, and the language model of the
 * program (`semantic.rs`) turns each passage into a vector once. A question is answered by the words at once, and a moment later again with the meaning.
 */
import { shown } from "../privacy/incognito";
import { langText } from "../i18n/language";
import { invoke } from "@tauri-apps/api/core";
import { isDetachedWindow } from "../app/detached-window";
import { documentState } from "../documents/document-state";
import { indexWithTabPaths, readTexts } from "../documents/link-rename-apply";
import { textOfTab } from "../documents/open-documents";
import { indexedFilesNow } from "../documents/project-index";
import { isMarkdownPath } from "../filesystem/path-utils";
import { onProjectRootsChanged } from "../project/project-roots";
import { usageShares } from "../start/usage";
import { projectFilesEnding } from "../project/file-name-index";
import { isPdfPath } from "./pdf-text-model";
import { pdfStamp, pdfText } from "./pdf-texts";
import { basename } from "../filesystem/path-utils";
import { nextToRead, type Meaning } from "./note-ranking";
import type { FromWorker, NotePart, NoteResult, ToWorker } from "./notes.worker";

export type { NotePart, NoteResult } from "./notes.worker";
/** `waiting` notes are still to be read by the model; `problem` says why the meaning cannot be searched at all. */
export interface ReadingState { /** The model is being loaded: the words answer alone for a moment. */ loading: boolean; /** The files are being read from the disk. */ reading: boolean; /** The PDF whose text is being read. */ pdf: string | null; waiting: number; problem: string | null; tooLarge: boolean }

/** A longer PDF is searched by its words only: its meaning would keep the computer busy for too long. */
const PDF_PASSAGES = 600;
const START_DELAY_MS = 2500, CHANGE_DELAY_MS = 700, READ_AT_ONCE = 32, RESULTS = 30, MEANINGS = 120;

const state: ReadingState = { loading: false, reading: !isDetachedWindow, pdf: null, waiting: 0, problem: null, tooLarge: false };
const listeners = new Set<() => void>();
const stamps = new Map<string, string>();
/** Passages the model has not read yet, by file: a file that changes again waits only once. */
const forModel = new Map<string, string[]>();
const answers = new Map<number, (message: FromWorker) => void>();
let worker: Worker | null = null;
let asked = 0, timer = 0, modelBusy = false;
let reading: Promise<void> = Promise.resolve();

export const readingState = (): Readonly<ReadingState> => state;
export function onReading(listener: () => void): void { listeners.add(listener); }
function changed(change: Partial<ReadingState>): void { Object.assign(state, change); for (const listener of listeners) listener(); }

function notesWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./notes.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    const message = event.data;
    if (message.type === "passages") { if (isPdfPath(message.path) && message.texts.length > PDF_PASSAGES) return; forModel.set(message.path, message.texts); changed({ waiting: forModel.size }); void feedModel(); return; }
    answers.get(message.id)?.(message);
    answers.delete(message.id);
  };
  return worker;
}
const tell = (message: ToWorker): void => notesWorker().postMessage(message);
const ask = <T extends FromWorker>(message: (id: number) => ToWorker): Promise<T> => new Promise(resolve => { const id = ++asked; answers.set(id, answer => resolve(answer as T)); tell(message(id)); });

/** Gives the passages to the model one file after another; a question gets in between two passages. */
async function feedModel(): Promise<void> {
  if (modelBusy || state.problem) return;
  modelBusy = true;
  const use = usageShares(), next = (): string | undefined => nextToRead(forModel, path => use[path.replace(/\\/g, "/").toLowerCase()] ?? 0);
  for (let path = next(); path !== undefined; path = next()) {
    const passages = forModel.get(path) ?? [];
    forModel.delete(path);
    try { await invoke("semantic_index", { path, passages }); }
    catch (error) { console.warn("Searching by meaning is not available:", error); forModel.clear(); changed({ waiting: 0, problem: String(error) }); break; }
    changed({ waiting: forModel.size });
  }
  modelBusy = false;
}

/** Reads what changed on the disk since the last time and forgets what is gone. */
async function readNotes(): Promise<void> {
  const open = documentState.tabs.filter(tab => tab.path && isMarkdownPath(tab.path));
  const { files: found, tooLarge } = documentState.projectRoots.length ? await indexedFilesNow() : { files: [], tooLarge: false };
  if (tooLarge !== state.tooLarge) changed({ tooLarge });
  const files = indexWithTabPaths(found, open), pdfs = documentState.projectRoots.length ? await projectFilesEnding(".pdf") : [], there = new Set([...files.map(file => file.path), ...pdfs]);
  const gone = [...stamps.keys()].filter(path => !there.has(path));
  if (gone.length) {
    for (const path of gone) { stamps.delete(path); forModel.delete(path); }
    tell({ type: "forget", paths: gone });
    void invoke("semantic_forget", { paths: gone }).catch(() => undefined);
  }
  const stale = files.filter(file => file.stamp === "?" || stamps.get(file.path) !== file.stamp);
  for (let at = 0; at < stale.length; at += READ_AT_ONCE) {
    const part = stale.slice(at, at + READ_AT_ONCE);
    const texts = await readTexts(part);
    for (const file of part) stamps.set(file.path, file.stamp);
    if (texts.length) tell({ type: "files", files: texts });
  }
  // Not waited for: a note that changes meanwhile is read at once.
  waitingPdfs = pdfs;
  void readPdfs();
}

/** After the notes, one PDF after another. */
let waitingPdfs: string[] = [], readingPdfs = false;
async function readPdfs(): Promise<void> {
  if (readingPdfs) return;
  readingPdfs = true;
  const language = langText("pl", "en");
  for (let path = waitingPdfs.shift(); path !== undefined; path = waitingPdfs.shift()) {
    const stamp = await pdfStamp(path);
    if (!stamp || stamps.get(path) === `${stamp}:${language}`) continue;
    changed({ pdf: basename(path) });
    const text = await pdfText(path, stamp);
    stamps.set(path, `${stamp}:${language}`);
    tell({ type: "files", files: [{ path, name: basename(path), text }] });
  }
  readingPdfs = false;
  if (state.pdf) changed({ pdf: null });
}

/** One reading after another, never two at once. */
export function refreshNotes(): Promise<void> {
  reading = reading.then(readNotes).catch(error => { console.warn("The notes could not be read for the search:", error); }).then(() => changed({ reading: false }));
  return reading;
}
function refreshSoon(delay = CHANGE_DELAY_MS): void { window.clearTimeout(timer); timer = window.setTimeout(() => void refreshNotes(), delay); }

/** What was typed and not saved yet is searched by its words too. */
function tellUnsaved(): void {
  const files = documentState.tabs.filter(tab => tab.path && tab.dirty && stamps.has(tab.path)).map(tab => ({ path: tab.path!, name: tab.label, text: textOfTab(tab).toString() }));
  for (const file of files) stamps.set(file.path, "unsaved");
  if (files.length) tell({ type: "files", files });
}

/**
 * Looks for the notes that answer a question. `show` is called with the results by words, and again when the meaning is known; `stopped` says that a newer question was asked.
 */
export async function searchNotes(question: string, stopped: () => boolean, show: (results: NoteResult[], complete: boolean) => void): Promise<void> {
  tellUnsaved();
  const use = usageShares();
  // What the incognito mode hides is not among the results.
  const ranked = async (meaning: Meaning[] | null): Promise<NoteResult[]> => shown((await ask<Extract<FromWorker, { type: "results" }>>(id => ({ type: "search", id, question, meaning, use, limit: RESULTS }))).results, result => result.path);
  const meaning = state.problem ? null : invoke<Meaning[]>("semantic_search", { query: question, limit: MEANINGS }).catch((error: unknown) => { changed({ problem: String(error) }); return null; });
  const words = await ranked(null);
  if (stopped()) return;
  show(words, !meaning);
  const meant = await meaning;
  if (!meant?.length || stopped()) { if (!stopped()) show(words, true); return; }
  const both = await ranked(meant);
  if (!stopped()) show(both, true);
}

/** A result with the text around it. */
export const textAround = async (result: NoteResult): Promise<NotePart[]> => (await ask<Extract<FromWorker, { type: "parts" }>>(id => ({ type: "around", id, path: result.path, index: result.index }))).parts;

/** Wakes the model up before the first question is written. */
export function prepareSearch(): void {
  refreshSoon(0);
  if (state.problem || state.loading) return;
  // Said only when it takes a while: a model that is there already answers at once.
  const slow = window.setTimeout(() => changed({ loading: true }), 250);
  void invoke("semantic_ready").catch((error: unknown) => changed({ problem: String(error) })).finally(() => { window.clearTimeout(slow); if (state.loading) changed({ loading: false }); });
}

export function installNotesSearch(): void {
  // A window with one document taken out of the main one has no projects of its own to read.
  if (isDetachedWindow) return;
  onProjectRootsChanged(() => refreshSoon());
  document.addEventListener("typenova:file-saved", () => refreshSoon());
  document.addEventListener("typenova:files-changed", () => refreshSoon());
  refreshSoon(START_DELAY_MS);
}
