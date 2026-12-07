/** Pure rules of Obsidian-style embeds: which file of the project an embed names, and which part of a note `![[Note#Heading]]` shows. */
import { consumeFenceLine, HEADING_PATTERN, type FenceState } from "../graph/section-model.js";

const normalize = (path: string): string => path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "").toLowerCase();
const folderOf = (path: string): string => { const clean = path.replace(/\\/g, "/"); return clean.slice(0, clean.lastIndexOf("/") + 1).toLowerCase(); };

/** Among the project's files of the embed's name, the one it means: its path must end with what the embed wrote (`img/a.png` matches
 * `…/notes/img/a.png`), and of several, the one nearest the note (the longest folder path shared with it), then the shortest path. */
export function pickEmbedFile(target: string, candidates: readonly string[], fromPath: string): string | null {
  const wanted = "/" + normalize(target);
  const from = folderOf(fromPath);
  let best: string | null = null, bestShared = -1;
  for (const candidate of candidates) {
    if (!("/" + normalize(candidate)).endsWith(wanted)) continue;
    const folder = folderOf(candidate);
    let shared = 0;
    while (shared < folder.length && shared < from.length && folder[shared] === from[shared]) shared++;
    if (shared > bestShared || (shared === bestShared && best !== null && candidate.length < best.length)) { best = candidate; bestShared = shared; }
  }
  return best;
}

export interface NoteEmbedTarget {
  /** The file the embed names (may be empty: a part of the note itself); a name without an extension means a Markdown note. */
  file: string;
  /** A heading (`#Heading`), a block (`#^id`) or nothing (the whole note). */
  heading: string;
  block: string;
}

export function parseNoteEmbed(inner: string): NoteEmbedTarget {
  const target = inner.split("|")[0].trim();
  const hash = target.indexOf("#");
  const file = (hash >= 0 ? target.slice(0, hash) : target).trim();
  const part = hash >= 0 ? target.slice(hash + 1).trim() : "";
  if (part.startsWith("^")) return { file, heading: "", block: part.slice(1).trim() };
  // `#Chapter#Part`: the last heading is the one shown (Obsidian writes nested headings this way).
  return { file, heading: part.split("#").pop()!.trim(), block: "" };
}

/** The file name an embed of a note is looked for under: `Note` is `Note.md`. */
export const noteFileName = (file: string): string => (/\.(md|markdown|mdown|mkd|mdx)$/i.test(file) ? file : `${file}.md`);

const sameHeading = (a: string, b: string): boolean => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/** What an embed shows of a note: the whole note without its front matter, one section (its heading and everything under it, up to the
 * next heading of the same or a higher level), or one block (`^id`: the paragraph or list item that ends with it). Null when the part is not there. */
export function embeddedPart(text: string, target: Pick<NoteEmbedTarget, "heading" | "block">): { markdown: string; line: number } | null {
  const lines = text.split(/\r?\n/);
  let start = 0;
  if (lines[0]?.trim() === "---") { const end = lines.indexOf("---", 1); const dots = lines.indexOf("...", 1); const close = end > 0 ? end : dots; if (close > 0) start = close + 1; }
  if (!target.heading && !target.block) return { markdown: lines.slice(start).join("\n").trim(), line: start + 1 };
  const fence: FenceState = { marker: null, length: 0 };
  if (target.block) {
    const marker = new RegExp(`\\s\\^${target.block.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`);
    for (let i = start; i < lines.length; i++) {
      if (consumeFenceLine(fence, lines[i]) || fence.marker || !marker.test(lines[i])) continue;
      // The block is the paragraph the marker ends: back to the blank line or heading before it (a list item is its own line).
      let first = i;
      while (first > start && lines[first - 1].trim() && !HEADING_PATTERN.test(lines[first - 1]) && !/^\s*([-*+]|\d+[.)])\s/.test(lines[first])) first--;
      return { markdown: lines.slice(first, i + 1).join("\n").replace(marker, "").trim(), line: first + 1 };
    }
    return null;
  }
  let from = -1, level = 0;
  for (let i = start; i < lines.length; i++) {
    if (consumeFenceLine(fence, lines[i]) || fence.marker) continue;
    const heading = HEADING_PATTERN.exec(lines[i]);
    if (!heading) continue;
    if (from < 0) { if (sameHeading(heading[2], target.heading)) { from = i; level = heading[1].length; } continue; }
    if (heading[1].length <= level) return { markdown: lines.slice(from, i).join("\n").trim(), line: from + 1 };
  }
  return from < 0 ? null : { markdown: lines.slice(from).join("\n").trim(), line: from + 1 };
}
