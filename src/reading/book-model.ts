/** The arithmetic of reading a document as a book: two pages side by side, numbered from 1, turned a spread at a time. Pure, no page. */

export interface BookSize {
  /** The width and height of one page, without its margins. */
  pageWidth: number;
  pageHeight: number;
  /** The space between two columns of text (the margins of two pages and the spine). */
  gap: number;
}

/** Pages of a reading area of a width and height: two pages side by side, each at most 640 pixels of text wide and at least 220. */
export function bookSize(width: number, height: number, margin = 48, spine = 56, maxPage = 640): BookSize {
  const pageWidth = Math.max(220, Math.min(maxPage, Math.floor((width - 2 * margin - spine) / 2)));
  return { pageWidth, pageHeight: Math.max(200, Math.floor(height - 2 * margin - 28)), gap: spine };
}

/** How many pages the text takes, from the width of all of its columns. */
export function pageCount(contentWidth: number, size: BookSize): number {
  return Math.max(1, Math.round((contentWidth + size.gap) / (size.pageWidth + size.gap)));
}

/** The spread a page is on (0: pages 1 and 2). */
export const spreadOf = (page: number): number => Math.floor(Math.max(0, page) / 2);

/** The spreads of a number of pages. */
export const spreadCount = (pages: number): number => Math.max(1, Math.ceil(pages / 2));

/** The spread kept in its bounds. */
export const clampSpread = (spread: number, pages: number): number => Math.max(0, Math.min(spreadCount(pages) - 1, spread));

/** How far the columns are moved to show a spread. */
export const spreadOffset = (spread: number, size: BookSize): number => spread * 2 * (size.pageWidth + size.gap);

/** How far a single page lies from the first one. */
export const pageOffset = (page: number, size: BookSize): number => page * (size.pageWidth + size.gap);

/** The page (counted from 0) a place in the columns falls on: its distance from the start of the first column. */
export const pageAt = (left: number, size: BookSize): number => Math.max(0, Math.floor((left + size.gap / 2) / (size.pageWidth + size.gap)));

/** The numbers shown under the pages of a spread (the right one is missing at the end of an odd number of pages). */
export function spreadNumbers(spread: number, pages: number): { left: number; right: number | null } {
  const left = spread * 2 + 1;
  return { left, right: left + 1 <= pages ? left + 1 : null };
}

/** After the size changed, the spread that holds what was read before: the same share of the book. */
export function keepPlace(spread: number, oldPages: number, newPages: number): number {
  if (oldPages <= 1) return 0;
  const share = (spread * 2) / Math.max(1, oldPages - 1);
  return clampSpread(spreadOf(Math.round(share * (newPages - 1))), newPages);
}

/** Where a search for words is found in a text: the starts of its matches, without case. */
export function matchesIn(text: string, query: string): number[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const haystack = text.toLocaleLowerCase(), found: number[] = [];
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length)) found.push(at);
  return found;
}

/** A top-level block of a Markdown text: its first line and the line after its last (counted from 0). */
export interface TextBlock { start: number; end: number }

/**
 * The text cut into top-level blocks at blank lines, never inside a fenced code block or a block of math: a book lays out a few hundred of them
 * at a time instead of the whole text. Cheap (one pass over the lines), so it can run on every change.
 */
export function blocksOf(text: string): TextBlock[] {
  const lines = text.split(/\r?\n/);
  const blocks: TextBlock[] = [];
  let start = -1, fence = "", math = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index], trimmed = line.trim();
    if (fence) { if (trimmed.startsWith(fence)) fence = ""; continue; }
    if (math) { if (trimmed.startsWith("$$")) math = false; continue; }
    const opens = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (opens) { if (start < 0) start = index; fence = opens[1]; continue; }
    if (trimmed === "$$" || (trimmed.startsWith("$$") && !trimmed.slice(2).includes("$$"))) { if (start < 0) start = index; math = true; continue; }
    if (!trimmed) { if (start >= 0) { blocks.push({ start, end: index }); start = -1; } continue; }
    if (start < 0) start = index;
  }
  if (start >= 0) blocks.push({ start, end: lines.length });
  return blocks;
}

/** The block a line is in (or the next one after it); blocks are in order. */
export function blockAtLine(blocks: readonly TextBlock[], line: number): number {
  let lo = 0, hi = blocks.length - 1, found = blocks.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (blocks[mid].end > line) { found = mid; hi = mid - 1; } else lo = mid + 1; }
  return Math.max(0, found);
}

/** Pages before a block, guessed from how many characters the laid-out pages hold on average. */
export const pagesBefore = (charsBefore: number, charsPerPage: number): number => (charsPerPage > 0 ? Math.round(charsBefore / charsPerPage) : 0);
