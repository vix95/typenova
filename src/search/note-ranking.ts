/**
 * The order of the search results. Two judges read every passage: the words it shares with the question (BM25) and its meaning (the language model). What both find good goes first;
 * then the wider view counts: the title of the note and the headings above the passage, the rest of the same note, and how often the note is used. Pure, no DOM.
 */
import { indexChunk, joinDocs, searchIndex, tokens, type Doc, type SearchIndex } from "../ai/project-search.js";
import type { Chunk } from "../ai/project-chunks.js";

export interface Passage extends Chunk { /** Its place among the passages of its file. */ index: number }
export interface Meaning { path: string; passage: number; score: number }
export interface Ranked { passage: Passage; score: number }
export interface NotesIndex { index: SearchIndex; byPlace: Map<string, Doc> }

const CANDIDATES = 120;
/** The meaning of a passage is told by how far it stands out of the passages that merely sound alike: the one at this place, and at least by this much. */
const ALIKE_PLACE = 20, ALIKE_GAP = 0.04;
const MEANING_WEIGHT = 1, WORDS_WEIGHT = 1.2, TITLE_WEIGHT = 0.35, NOTE_WEIGHT = 0.25, USE_WEIGHT = 0.06;
const MAX_PER_NOTE = 3;

const place = (path: string, index: number): string => `${path}\n${index}`;

export const buildNotesIndex = (passages: readonly Passage[]): NotesIndex => joinNotes(passages.map(indexChunk));
export const joinNotes = (docs: Doc[]): NotesIndex => ({ index: joinDocs(docs), byPlace: new Map(docs.map(doc => [place(doc.chunk.path, (doc.chunk as Passage).index), doc])) });

const share = (words: readonly string[], has: (word: string) => boolean): number => (words.length ? words.filter(has).length / words.length : 0);

/** The best passages for a question. Without `meaning` (the model is not there yet) the words decide alone. `useOf` gives 0 to 1 for how often a note is used. */
export function rankPassages(notes: NotesIndex, question: string, meaning: readonly Meaning[] | null, limit: number, useOf: (path: string) => number = () => 0): Ranked[] {
  const words = [...new Set(tokens(question))], scores = new Map<Passage, number>();
  const add = (passage: Passage, score: number): void => { scores.set(passage, (scores.get(passage) ?? 0) + score); };
  // One word of five that happens to be the same says little; all of them say nearly everything.
  const covered = (passage: Passage): number => { const counts = notes.byPlace.get(place(passage.path, passage.index))!.counts; return share(words, word => counts.has(word)); };
  const byWords = searchIndex(notes.index, question, CANDIDATES);
  for (const hit of byWords) add(hit.chunk as Passage, WORDS_WEIGHT * hit.score / byWords[0].score * covered(hit.chunk as Passage) ** 3);
  if (meaning?.length) {
    const alike = meaning[Math.min(ALIKE_PLACE, meaning.length - 1)].score, gap = Math.max(meaning[0].score - alike, ALIKE_GAP);
    for (const hit of meaning.slice(0, CANDIDATES)) { const doc = notes.byPlace.get(place(hit.path, hit.passage)); if (doc) add(doc.chunk as Passage, MEANING_WEIGHT * Math.max(0, hit.score - alike) / gap); }
  }
  const best = new Map<string, number>();
  for (const [passage, score] of scores) {
    const title = new Set(tokens(`${passage.name} ${passage.section}`));
    const whole = score + TITLE_WEIGHT * share(words, word => title.has(word)) ** 2 + USE_WEIGHT * useOf(passage.path);
    scores.set(passage, whole);
    best.set(passage.path, (best.get(passage.path) ?? 0) + whole);
  }
  // A note with several good passages is about the subject: each of them gains from the others, less and less.
  const ranked = [...scores].map(([passage, score]) => ({ passage, score: score + NOTE_WEIGHT * Math.min(score, (best.get(passage.path)! - score) / 4) }));
  ranked.sort((a, b) => b.score - a.score || a.passage.path.localeCompare(b.passage.path) || a.passage.index - b.passage.index);
  const taken = new Map<string, number>();
  return ranked.filter(({ passage }) => { const count = taken.get(passage.path) ?? 0; taken.set(passage.path, count + 1); return count < MAX_PER_NOTE; }).slice(0, limit);
}

// ---- The introduction of a result

export interface Piece { text: string; hit: boolean }
const EXCERPT_CHARS = 220;

/** Markdown as it is read: without the marks of headings, lists, tables, links and emphasis. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^\s*(```|~~~).*$/gm, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/^\s*>+\s?(\[![^\]]*\][+-]?)?/gm, "").replace(/^\s*[-*+]\s+(\[[ xX]\]\s+)?/gm, "")
    .replace(/!?\[\[([^\]|#]*)(?:#([^\]|]*))?(?:\|([^\]]*))?\]\]/g, (_, file: string, section?: string, label?: string) => label || section || file)
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, " ").replace(/\|/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|~~|==|`)/g, "")
    .replace(/\s+/g, " ").trim();
}

/** The part of a passage that says most about the question, with the matching words marked; its beginning when no word matches. */
export function introduction(passage: Chunk, question: string): Piece[] {
  const body = plainText(passage.text.replace(/^#{1,6}[ \t].*\n?/, "")) || plainText(passage.text), words = new Set(tokens(question));
  const parts = [...body.matchAll(/[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu)].map(found => ({ text: found[0], at: found.index, hit: words.size > 0 && tokens(found[0]).some(word => words.has(word)) }));
  const hits = parts.filter(part => part.hit);
  let from = 0, most = 0;
  for (const start of hits) {
    const inside = new Set(hits.filter(part => part.at >= start.at && part.at < start.at + EXCERPT_CHARS - 40).map(part => tokens(part.text)[0])).size;
    if (inside > most) { most = inside; from = start.at; }
  }
  // Some words before the match, from the start of a sentence when it is near.
  if (from > 0) { const before = body.slice(0, from), sentence = Math.max(before.lastIndexOf(". "), before.lastIndexOf("? "), before.lastIndexOf("! ")); from = from < 60 ? 0 : sentence > from - 110 ? sentence + 2 : before.lastIndexOf(" ", from - 40) + 1; }
  const to = from + EXCERPT_CHARS, shown = parts.filter(part => part.at >= from && part.at + part.text.length <= to);
  const out: Piece[] = [];
  if (from > 0) out.push({ text: "… ", hit: false });
  for (const part of shown) { const last = out[out.length - 1]; if (last && last.hit === part.hit) last.text += part.text; else out.push({ text: part.text, hit: part.hit }); }
  if (shown.length && shown[shown.length - 1] !== parts[parts.length - 1]) out.push({ text: "…", hit: false });
  return out;
}

/** Which of the waiting files the model reads next: the notes the person uses first, then the shorter ones, so that most notes are known soon and the huge files come last. `use` is the share of a file, as in the ranking. */
export function nextToRead(waiting: ReadonlyMap<string, readonly string[]>, use: (path: string) => number): string | undefined {
  let best: string | undefined, bestUse = 0, bestSize = 0;
  for (const [path, passages] of waiting) {
    const used = use(path);
    if (best === undefined || used > bestUse || (used === bestUse && passages.length < bestSize)) { best = path; bestUse = used; bestSize = passages.length; }
  }
  return best;
}
