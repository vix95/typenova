/** Formatting that can be put on and taken off a piece of Markdown, worked out on the text alone (no editor, no page). */
export interface TextEdit { from: number; to: number; insert: string }
export interface FormatResult { changes: TextEdit[]; from: number; to: number }

/** How many of the letter stand right before `at` (`step` -1) or from `at` on (`step` 1). */
function run(text: string, at: number, letter: string, step: 1 | -1): number {
  let count = 0;
  while (text[step < 0 ? at - 1 - count : at + count] === letter) count++;
  return count;
}

/** Whether a run of the letter holds this marker: `***` is both bold and italic, `**` only bold. */
function holds(count: number, marker: string): boolean {
  if (marker === "*") return count === 1 || count === 3;
  if (marker === "**") return count === 2 || count === 3;
  return count === marker.length;
}

/** Where the marker stands around a selection: outside of it, just inside of it, or not at all. */
export function markerAround(text: string, from: number, to: number, marker: string): "outside" | "inside" | null {
  const letter = marker[0];
  if (holds(run(text, from, letter, -1), marker) && holds(run(text, to, letter, 1), marker)) return "outside";
  const inner = text.slice(from, to);
  if (inner.length > marker.length * 2 && holds(run(inner, 0, letter, 1), marker) && holds(run(inner, inner.length, letter, -1), marker)) return "inside";
  return null;
}

/** Puts the marker around the selection, or takes it off when it is there. Spaces at the ends stay outside: Markdown does not read `** text **` as bold. */
export function toggleMarker(text: string, from: number, to: number, marker: string): FormatResult {
  const size = marker.length, where = markerAround(text, from, to, marker);
  if (where === "outside") return { changes: [{ from: from - size, to: from, insert: "" }, { from: to, to: to + size, insert: "" }], from: from - size, to: to - size };
  if (where === "inside") return { changes: [{ from, to: from + size, insert: "" }, { from: to - size, to, insert: "" }], from, to: to - size * 2 };
  const selected = text.slice(from, to), start = from + (selected.length - selected.trimStart().length), end = Math.max(start, to - (selected.length - selected.trimEnd().length));
  return { changes: [{ from: start, to: start, insert: marker }, { from: end, to: end, insert: marker }], from: start + size, to: end + size };
}

const HEADING = /^(#{1,6})\s+/, BULLET = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;

export const headingLevel = (line: string): number => HEADING.exec(line)?.[1].length ?? 0;
/** The line as a heading of this level; 0 makes it ordinary text. */
export const withHeading = (line: string, level: number): string => `${level ? `${"#".repeat(level)} ` : ""}${line.replace(HEADING, "")}`;

export const isListItem = (line: string): boolean => BULLET.test(line);
/** The lines as a list, or (when every one is an item already) without it. Empty lines stay as they are. */
export function toggleList(lines: readonly string[]): string[] {
  const filled = lines.filter(line => line.trim()), listed = filled.length > 0 && filled.every(isListItem);
  return lines.map(line => (!line.trim() ? line : listed ? line.replace(BULLET, "$1") : isListItem(line) ? line : line.replace(/^(\s*)/, "$1- ")));
}

/** Rows as a Markdown table; the first one is the header, and every row gets the same number of cells. */
export function markdownTable(rows: readonly (readonly string[])[]): string {
  const columns = Math.max(1, ...rows.map(row => row.length));
  const cell = (value = ""): string => value.replace(/\|/g, "\\|").replace(/\s*\r?\n\s*/g, "<br>").trim() || " ";
  const line = (row: readonly string[]): string => `| ${Array.from({ length: columns }, (_, index) => cell(row[index])).join(" | ")} |`;
  const [header = [], ...body] = rows;
  return [line(header), `| ${Array.from({ length: columns }, () => "---").join(" | ")} |`, ...body.map(line)].join("\n");
}
