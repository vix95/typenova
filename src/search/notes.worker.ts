/** The notes of the open projects as passages, kept away from the window so that neither reading them nor a search can be felt while typing. It knows the words; the meaning comes with the question. */
import { chunkMarkdown } from "../ai/project-chunks";
import { indexChunk, type Doc } from "../ai/project-search";
import { introduction, joinNotes, rankPassages, type Meaning, type NotesIndex, type Passage, type Piece } from "./note-ranking";

export interface NoteResult { path: string; name: string; section: string; line: number; index: number; pieces: Piece[] }
export interface NotePart { index: number; text: string }
export type ToWorker =
  | { type: "files"; files: { path: string; name: string; text: string }[] }
  | { type: "forget"; paths: string[] }
  | { type: "search"; id: number; question: string; meaning: Meaning[] | null; use: Record<string, number>; limit: number }
  | { type: "around"; id: number; path: string; index: number };
export type FromWorker =
  | { type: "passages"; path: string; texts: string[] }
  | { type: "results"; id: number; results: NoteResult[] }
  | { type: "parts"; id: number; parts: NotePart[] };

/** Short passages: a result says one thing, and the model reads all of it. */
const PASSAGE_CHARS = 900;
/** How much of a note is shown around a result. */
const AROUND_CHARS = 7000;

const files = new Map<string, Doc[]>();
let notes: NotesIndex | null = null;
const send = (message: FromWorker): void => { postMessage(message); };

/** What the model reads: the note and the headings above the passage say what it is about, so they go first. */
const forModel = (passage: Passage): string => `${passage.name.replace(/\.[^.]+$/, "")}${passage.section ? ` › ${passage.section}` : ""}\n${passage.text.replace(/^#{1,6}[ \t].*\n?/, "").trim()}`;

/** The passages around one, the nearest first until there is enough, in the order of the note. */
function around(path: string, index: number): NotePart[] {
  const passages = (files.get(path) ?? []).map(doc => doc.chunk as Passage);
  if (!passages[index]) return [];
  let from = index, to = index, size = passages[index].text.length;
  while (size < AROUND_CHARS && (from > 0 || to < passages.length - 1)) {
    if (to < passages.length - 1) size += passages[++to].text.length;
    if (from > 0 && size < AROUND_CHARS) size += passages[--from].text.length;
  }
  return passages.slice(from, to + 1).map(passage => ({ index: passage.index, text: passage.text }));
}

onmessage = (event: MessageEvent<ToWorker>): void => {
  const message = event.data;
  if (message.type === "files") {
    for (const { path, name, text } of message.files) {
      const passages = chunkMarkdown(path, name, text, PASSAGE_CHARS).map((chunk, index): Passage => ({ ...chunk, index }));
      files.set(path, passages.map(indexChunk));
      send({ type: "passages", path, texts: passages.map(forModel) });
    }
    notes = null;
  } else if (message.type === "forget") {
    for (const path of message.paths) files.delete(path);
    notes = null;
  } else if (message.type === "search") {
    notes ??= joinNotes([...files.values()].flat());
    const ranked = rankPassages(notes, message.question, message.meaning, message.limit, path => message.use[path.replace(/\\/g, "/").toLowerCase()] ?? 0);
    send({ type: "results", id: message.id, results: ranked.map(({ passage }) => ({ path: passage.path, name: passage.name, section: passage.section, line: passage.line, index: passage.index, pieces: introduction(passage, message.question) })) });
  } else send({ type: "parts", id: message.id, parts: around(message.path, message.index) });
};
