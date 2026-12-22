/** Small pure rules of the Writer (live rendering) mode: when the Markdown syntax of an element is shown instead of hidden, and the few text changes its widgets make. No DOM. */

export interface Span { from: number; to: number }

/** The syntax of an element is shown while the caret or the selection touches it (also at its edges, so that the hidden characters can never trap the caret). */
export function touches(selection: readonly Span[], from: number, to: number): boolean {
  return selection.some(range => range.from <= to && range.to >= from);
}

/** Bullets are drawn as a dot; the character in the text stays what it is. */
export const BULLET = "•";

/** `[ ]` becomes `[x]` and the other way round; null when the text is not a task marker. */
export function toggledTask(marker: string): string | null {
  if (marker === "[ ]") return "[x]";
  if (/^\[[xX]\]$/.test(marker)) return "[ ]";
  return null;
}

export const isTaskDone = (marker: string): boolean => /^\[[xX]\]$/.test(marker);

/** The language shown on a rendered code block: the first word of its info string (empty when there is none). */
export function languageLabel(info: string): string {
  return info.trim().split(/\s+/)[0] ?? "";
}

/** What a link points to, for Ctrl+click: an address on the web or a mail address, a path to a file, or an anchor in the same document. */
export type LinkTarget = { kind: "external"; url: string } | { kind: "file"; path: string; section?: string } | { kind: "anchor"; id: string } | { kind: "none" };

export function classifyLink(target: string): LinkTarget {
  const value = target.trim().replace(/^<|>$/g, "");
  if (!value) return { kind: "none" };
  if (/^(?:https?:|mailto:|tel:)/i.test(value)) return { kind: "external", url: value };
  if (value.startsWith("#")) return { kind: "anchor", id: value.slice(1) };
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-z]:[\\/]/i.test(value)) return { kind: "none" };
  const decode = (text: string): string => { try { return decodeURIComponent(text); } catch { return text; } };
  const path = decode(value.split(/[?#]/, 1)[0]);
  const hash = value.indexOf("#"), section = hash >= 0 ? decode(value.slice(hash + 1)).trim() : "";
  if (!path) return { kind: "none" };
  return section ? { kind: "file", path, section } : { kind: "file", path };
}

/** The TeX of a paragraph that is one display formula (`$$ … $$`, on one line or several); null when the paragraph is anything else. */
export function mathBlock(text: string): string | null {
  const match = /^\s*\$\$([\s\S]+?)\$\$\s*$/.exec(text);
  const latex = match?.[1].trim();
  return latex && !latex.includes("$$") ? latex : null;
}

export interface InlineMath { from: number; to: number; latex: string; display: boolean }

/** The formulas inside one line of text: `$x$` (the same rules as the preview: no space inside the dollars, no digit after the closing one) and `$$x$$`. */
export function inlineMath(line: string): InlineMath[] {
  const found: InlineMath[] = [];
  const pattern = /\$\$(?!\s)([^$\n]+?)(?<!\s)\$\$|(?<![\\$])\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?![\d$])/g;
  for (let match = pattern.exec(line); match; match = pattern.exec(line)) {
    const display = match[1] !== undefined;
    found.push({ from: match.index, to: match.index + match[0].length, latex: (display ? match[1] : match[2]).trim(), display });
  }
  return found;
}

/** The part of `[[inner]]` that is read as its name, as in the preview: the words after "|", else the section, else the file without the ending of a note. */
export function shownLinkName(inner: string): { from: number; to: number } {
  const after = (mark: string): number => { const at = inner.lastIndexOf(mark); return at >= 0 && at < inner.length - 1 ? at + 1 : -1; };
  const alias = after("|");
  if (alias >= 0) return { from: alias, to: inner.length };
  const section = after("#");
  if (section >= 0) return { from: section, to: inner.length };
  const ending = /[^/]\.(?:md|markdown)$/i.exec(inner);
  return { from: 0, to: ending ? ending.index + 1 : inner.length };
}

/** The anchor a heading gets, as in common Markdown hosts: lower case, letters, digits, spaces and hyphens kept, spaces become hyphens. */
export function anchorSlug(text: string): string {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
}

/** The line (from 1) of the heading that an anchor (`#the-end`) names in a Markdown text; 0 when there is none. Code blocks are skipped. */
export function headingLineOf(text: string, id: string): number {
  const wanted = anchorSlug(id.replace(/^#/, ""));
  if (!wanted) return 0;
  let fence = "";
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(lines[index])?.[1];
    if (mark && (!fence || mark[0] === fence[0] && mark.length >= fence.length)) { fence = fence ? "" : mark; continue; }
    if (fence) continue;
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(lines[index]);
    if (heading && anchorSlug(heading[1]) === wanted) return index + 1;
  }
  return 0;
}

const LONGEST_ADDRESS = 300;
/** An address as it is told to the person. One on the web stays exactly as it is written (what looks like a letter may be another one); a path of a file is read without its percent codes. */
export function shownAddress(written: string): string {
  let text = written.trim();
  if (classifyLink(text).kind !== "external") { try { text = decodeURIComponent(text); } catch { /* a literal percent stays */ } }
  return text.length > LONGEST_ADDRESS ? `${text.slice(0, LONGEST_ADDRESS)}…` : text;
}
