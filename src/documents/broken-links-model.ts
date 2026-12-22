/** The links of a note that lead nowhere: what a note links to (`[text](path)`, `![](picture)`, `[[Section]]`), the paths they name, and the nearest name when a file is missing. Links in code are not links. Pure, no DOM, no files. */
import { classifyLink, headingLineOf } from "../writer/writer-model.js";

export interface FoundLink { line: number; /** Where the target starts in its line. */ column: number; target: string; kind: "file" | "anchor" | "wiki" }
export type Problem = "file" | "section" | "note";
export interface BrokenLink extends FoundLink { path: string; problem: Problem; /** A path to put in place of the target (relative like the target), when a file of a near name is there. */ fix: string | null }

const MD_LINK = /!?\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const WIKI = /!?\[\[([^\]\n]+)\]\]/g;

/** The line without its inline code (`…`), the same length, so that columns stay right. */
const withoutCode = (line: string): string => line.replace(/(`+)[^`]*?\1/g, part => " ".repeat(part.length));

export function extractLinks(text: string): FoundLink[] {
  const found: FoundLink[] = [];
  let fence = "";
  text.split(/\r?\n/).forEach((raw, index) => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (mark && (!fence || mark[0] === fence[0] && mark.length >= fence.length)) { fence = fence ? "" : mark; return; }
    if (fence || /^( {4}|\t)/.test(raw)) return;
    const line = withoutCode(raw);
    for (const match of line.matchAll(MD_LINK)) {
      const written = match[1], target = written.replace(/^<|>$/g, ""), kind = classifyLink(target).kind;
      if (kind !== "file" && kind !== "anchor") continue;
      found.push({ line: index + 1, column: (match.index ?? 0) + match[0].lastIndexOf(written) + (written.startsWith("<") ? 1 : 0), target, kind });
    }
    for (const match of line.matchAll(WIKI)) found.push({ line: index + 1, column: (match.index ?? 0) + match[0].indexOf("[[") + 2, target: match[1], kind: "wiki" });
  });
  return found;
}

const SEPARATOR = /[\\/]+/;

/** The folder of a path. */
export const folderOf = (path: string): string => path.replace(/[\\/][^\\/]*$/, "");

/** A path written in a link, joined to the folder of the note (an absolute one stays), with `.` and `..` worked out; `/` between its parts. */
export function joinLinkPath(folder: string, written: string): string {
  const absolute = /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(written);
  const parts = (absolute ? written : `${folder}/${written}`).split(SEPARATOR), out: string[] = [];
  for (const part of parts) {
    if (part === "." || (!part && out.length)) continue;
    if (part === ".." && out.length > 1) out.pop(); else out.push(part);
  }
  return out.join("/");
}

/** The key of a path for comparing: `/` between parts, lower case (the file systems of Windows and of most Macs ignore case). */
export const pathKey = (path: string): string => path.replace(/[\\/]+/g, "/").toLowerCase();

/** The path from a folder to a file, with `/`, as a link would have it. */
export function relativeLink(folder: string, file: string): string {
  const from = pathKey(folder).split("/").filter(Boolean), toParts = file.replace(/[\\/]+/g, "/").split("/").filter(Boolean), to = toParts.map(part => part.toLowerCase());
  let same = 0;
  while (same < from.length && same < to.length - 1 && from[same] === to[same]) same++;
  const up = from.length - same;
  return [...Array(up).fill(".."), ...toParts.slice(same)].join("/") || toParts.at(-1) || "";
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) { const kept = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = kept; }
  }
  return row[b.length];
}

/** Of the files there, the one whose name is nearest to the missing one (a few letters apart at most, the same ending); null when none is near enough. */
export function nearestFile(missing: string, files: readonly string[]): string | null {
  const name = missing.split(SEPARATOR).pop()!.toLowerCase(), ending = /\.[^.]+$/.exec(name)?.[0] ?? "";
  let best: string | null = null, bestDistance = Math.max(2, Math.floor(name.length / 4)) + 1;
  for (const file of files) {
    const other = file.split(SEPARATOR).pop()!.toLowerCase();
    if (!other.endsWith(ending)) continue;
    const apart = distance(name, other);
    if (apart < bestDistance) { best = file; bestDistance = apart; }
  }
  return best;
}

/** Whether a Markdown text has the heading an anchor names. */
export const hasSection = (text: string, section: string): boolean => headingLineOf(text, section) > 0;

/** The link with a new target in its line: the line given, with `target` at `column` replaced by `next`. */
export function withTarget(line: string, column: number, target: string, next: string): string | null {
  return line.slice(column, column + target.length) === target ? line.slice(0, column) + next + line.slice(column + target.length) : null;
}
