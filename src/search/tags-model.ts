/** Tags and properties of notes: `tags` of the front matter, `#words` in the text, and the other properties of the front matter; which notes have them, and what changes when a tag gets another name. Pure, no DOM. */
import { parseDocument, isScalar, isSeq, isMap } from "yaml";
import { frontMatterLines } from "../graph/section-model.js";

export interface NoteText { path: string; text: string }
export interface TagPlace { name: string; from: number; to: number }
export interface NoteFacts { path: string; tags: string[]; properties: [name: string, value: string][] }
export interface TagEdit { from: number; to: number; insert: string }

const NAME = "[\\p{L}][\\p{L}\\p{N}_/-]*";
const WHOLE_NAME = new RegExp(`^${NAME}$`, "u");
/** A tag in the text stands after a space or at the beginning of a line; an address, a heading and a colour are not tags. */
const INLINE = new RegExp(`(?<=^|\\s)#(${NAME})(?![\\p{L}\\p{N}_/#-])`, "gmu");
const COLOUR = /^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const TAG_KEYS = new Set(["tags", "tag"]);
const LONGEST_VALUE = 80;

export const tagKey = (name: string): string => name.toLocaleLowerCase();
export const isTagName = (name: string): boolean => WHOLE_NAME.test(name) && !/\/\/|\/$/.test(name);
export const cleanTag = (name: string): string => name.trim().replace(/^#/, "");

/** The text with everything that is not prose (blocks of code, code in a line, formulas in dollars, addresses) as spaces, so that places stay where they are. */
function proseOnly(text: string): string {
  const blank = (part: string): string => part.replace(/[^\n]/g, " ");
  let fence = "";
  const lines = text.split("\n").map(line => {
    const mark = /^\s{0,3}(?:>\s?)*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) { fence = fence ? "" : mark; return blank(line); }
    return fence ? blank(line) : line;
  });
  return lines.join("\n").replace(/(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/g, blank).replace(/\]\([^)\n]*\)|<[^>\n]*>|\$[^$\n]+\$/g, blank);
}

interface Front { end: number; tags: TagPlace[]; properties: [string, string][] }

/** One scalar of `tags` may hold several names (`tags: work, home`). */
function namesIn(source: string, offset: number): TagPlace[] {
  return [...source.matchAll(/[^\s,"'[\]]+/g)].flatMap(match => {
    const name = cleanTag(match[0]), from = offset + match.index + (match[0].length - name.length);
    return name ? [{ name, from, to: from + name.length }] : [];
  });
}

function readFront(text: string): Front {
  const none: Front = { end: 0, tags: [], properties: [] };
  if (!text.startsWith("---")) return none;
  const lines = text.split("\n"), count = frontMatterLines(lines);
  if (!count) return none;
  const end = lines.slice(0, count).join("\n").length, start = lines[0].length + 1, source = lines.slice(1, count - 1).join("\n");
  const document = parseDocument(source, { schema: "core", logLevel: "silent" }), front: Front = { ...none, end, tags: [], properties: [] };
  if (document.errors.length || !isMap(document.contents)) return { ...none, end };
  for (const { key, value } of document.contents.items) {
    const name = isScalar(key) ? String(key.value) : "", items = isSeq(value) ? value.items : [value];
    if (!name) continue;
    for (const item of items) {
      if (!isScalar(item) || item.value === null || item.value === undefined) continue;
      if (TAG_KEYS.has(name.toLowerCase())) { if (item.range) front.tags.push(...namesIn(source.slice(item.range[0], item.range[1]), start + item.range[0])); }
      else front.properties.push([name, String(item.value).replace(/\s+/g, " ").trim().slice(0, LONGEST_VALUE)]);
    }
  }
  return front;
}

/** Every place a tag is written, in the front matter and in the text. */
export function tagPlaces(text: string): TagPlace[] {
  const front = readFront(text), prose = proseOnly(text.slice(front.end));
  const inline = [...prose.matchAll(INLINE)].filter(match => !COLOUR.test(match[1])).map(match => {
    const name = match[1].replace(/[/-]+$/, ""), from = front.end + match.index + 1;
    return { name, from, to: from + name.length };
  });
  return [...front.tags, ...inline];
}

export function factsOf(note: NoteText): NoteFacts {
  const tags = new Map<string, string>();
  for (const { name } of tagPlaces(note.text)) if (!tags.has(tagKey(name))) tags.set(tagKey(name), name);
  return { path: note.path, tags: [...tags.values()], properties: readFront(note.text).properties };
}

/** One row of the list: a tag or a property with a value, and how many notes have it. */
export interface Fact { kind: "tag" | "property"; name: string; value: string; count: number }
export const factKey = (fact: Pick<Fact, "kind" | "name" | "value">): string => (fact.kind === "tag" ? `#${tagKey(fact.name)}` : `${fact.name.toLocaleLowerCase()}: ${fact.value.toLocaleLowerCase()}`);

/** The keys of a note. A tag inside another (`work/urgent`) counts for the outer one too. */
export function keysOf(note: NoteFacts): Set<string> {
  const keys = new Set<string>();
  for (const tag of note.tags) { const parts = tagKey(tag).split("/"); for (let size = 1; size <= parts.length; size++) keys.add(`#${parts.slice(0, size).join("/")}`); }
  for (const [name, value] of note.properties) keys.add(factKey({ kind: "property", name, value }));
  return keys;
}

/** All tags (the most used first) and then the properties, each name with its values. */
export function listFacts(notes: readonly NoteFacts[]): Fact[] {
  const found = new Map<string, Fact>();
  for (const note of notes) {
    const seen = keysOf(note);
    for (const tag of note.tags) { const parts = tag.split("/"); for (let size = 1; size <= parts.length; size++) { const name = parts.slice(0, size).join("/"), key = `#${tagKey(name)}`; if (!found.has(key)) found.set(key, { kind: "tag", name, value: "", count: 0 }); } }
    for (const [name, value] of note.properties) { const fact: Fact = { kind: "property", name, value, count: 0 }; if (!found.has(factKey(fact))) found.set(factKey(fact), fact); }
    for (const key of seen) found.get(key)!.count++;
  }
  const all = [...found.values()];
  return [...all.filter(fact => fact.kind === "tag").sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)), ...all.filter(fact => fact.kind === "property").sort((a, b) => a.name.localeCompare(b.name) || b.count - a.count || a.value.localeCompare(b.value, undefined, { numeric: true }))];
}

export const notesWith = (notes: readonly NoteFacts[], keys: readonly string[]): NoteFacts[] => notes.filter(note => { const own = keysOf(note); return keys.every(key => own.has(key)); });

/** The edits that give a tag another name in one note; the tags inside it go along (`work/urgent` with `work`). */
export function renameTag(text: string, from: string, to: string): TagEdit[] {
  const old = tagKey(from);
  return tagPlaces(text).filter(place => tagKey(place.name) === old || tagKey(place.name).startsWith(`${old}/`)).map(place => ({ from: place.from, to: place.from + from.length, insert: to })).filter(edit => text.slice(edit.from, edit.to) !== edit.insert);
}
