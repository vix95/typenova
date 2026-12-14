/** The margin of the document, worked out without the page: lines that follow each other become one fragment, and every section gets a note of what is in it. */
export interface LineRange { from: number; to: number }

/** Neighbouring lines as fragments. */
export function groupLines(changes: readonly { line: number }[]): LineRange[] {
  const ranges: LineRange[] = [];
  for (const line of [...new Set(changes.map(change => change.line))].sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && line <= last.to + 1) last.to = line; else ranges.push({ from: line, to: line });
  }
  return ranges;
}

export interface SectionNote { changed: boolean; bookmark: boolean }

/** For each heading (its line, in order): whether the text up to the next heading was changed or has a bookmark. What stands before the first heading belongs to none. */
export function notesOfSections(headings: readonly number[], changed: readonly number[], bookmarks: readonly number[]): SectionNote[] {
  const notes = headings.map((): SectionNote => ({ changed: false, bookmark: false }));
  const sectionOf = (line: number): number => {
    let low = 0, high = headings.length;
    while (low < high) { const middle = (low + high) >>> 1; if (headings[middle] <= line) low = middle + 1; else high = middle; }
    return low - 1;
  };
  for (const line of changed) { const at = sectionOf(line); if (at >= 0) notes[at].changed = true; }
  for (const line of bookmarks) { const at = sectionOf(line); if (at >= 0) notes[at].bookmark = true; }
  return notes;
}

export interface MarginHeading { /** Where it stands, in pixels from the top. */ top: number; level: number; here: boolean }

/** Which headings are written out on the margin: the one the caret is under first, then the higher ones, each only where its line does not touch one that is written already. */
export function headingsWithRoom(headings: readonly MarginHeading[], lineHeight: number, height: number): boolean[] {
  const written = headings.map(() => false), taken: number[] = [];
  const order = headings.map((_, index) => index).sort((a, b) => Number(headings[b].here) - Number(headings[a].here) || headings[a].level - headings[b].level || a - b);
  for (const index of order) {
    const top = Math.min(headings[index].top, height - lineHeight);
    if (top < 0 || taken.some(other => Math.abs(other - top) < lineHeight)) continue;
    taken.push(top);
    written[index] = true;
  }
  return written;
}

/** Changed lines with their place on the map, in pixels. */
export interface Span extends LineRange { top: number; bottom: number }

/** Places that would fall on each other as one, in the order they come: a long document has thousands of them on a few hundred pixels. */
export function joinSpans(spans: readonly Span[], gap: number): Span[] {
  const joined: Span[] = [];
  for (const span of spans) {
    const last = joined[joined.length - 1];
    if (last && span.top - last.bottom < gap) { last.bottom = Math.max(last.bottom, span.bottom); last.to = span.to; } else joined.push({ ...span });
  }
  return joined;
}

/** The last of the ordered `lines` that is not after `line`, or -1. */
export function lastNotAfter(lines: readonly { line: number }[], line: number): number {
  let low = 0, high = lines.length;
  while (low < high) { const middle = (low + high) >>> 1; if (lines[middle].line <= line) low = middle + 1; else high = middle; }
  return low - 1;
}

/** Whether a line is in one of the ordered ranges. */
export function inRanges(ranges: readonly LineRange[], line: number): boolean {
  let low = 0, high = ranges.length;
  while (low < high) { const middle = (low + high) >>> 1; if (ranges[middle].from <= line) low = middle + 1; else high = middle; }
  return low > 0 && line <= ranges[low - 1].to;
}
