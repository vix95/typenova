/** Finding and replacing a text in many files: the pattern made of what was typed, the places it fits with what they become, and the lines a preview shows of them. Pure, no DOM; it runs in a worker, so that a slow pattern can be stopped. */

export interface ReplaceQuery { find: string; replace: string; matchCase: boolean; wholeWord: boolean; regex: boolean }
/** One place: the edit (offsets into the text), its line (from 1) and the words around it. */
export interface Place { from: number; to: number; insert: string; line: number; before: string; found: string; after: string }
export interface FilePlaces { path: string; places: Place[] }
export interface SearchedFile { path: string; text: string }
export interface Found { files: FilePlaces[]; total: number; /** More places than are looked for at once. */ cut: boolean }

/** So many places are replaced in one go; what is left is found by the next one. */
export const MAX_PLACES = 20_000;
const AROUND = 60, LONGEST_SHOWN = 160;
const LETTER = "[\\p{L}\\p{N}\\p{M}_]";

/** The pattern of a query. A regular expression that cannot be read throws, with the reason. */
export function patternOf(query: ReplaceQuery): RegExp {
  const source = query.regex ? `(?:${query.find})` : query.find.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const whole = query.wholeWord ? `(?<!${LETTER})${source}(?!${LETTER})` : source, flags = `gm${query.matchCase ? "" : "i"}`;
  // Checked as it was typed, so that the reason speaks of that and not of what was put around it.
  if (query.regex) { try { new RegExp(query.find, `${flags}u`); } catch { new RegExp(query.find, flags); return new RegExp(whole.replaceAll(LETTER, "[\\w\\u00c0-\\u024f]"), flags); } }
  return new RegExp(whole, `${flags}u`);
}

/** What is put in the place of a match of a regular expression: `$1`, `$<name>`, `$&`, `$$`, `\n` and `\t`. */
function filled(replacement: string, match: RegExpExecArray): string {
  return replacement.replace(/\$(?:(\$)|(&)|<([^>]+)>|(\d{1,2}))|\\([nt\\])/g, (written, dollar, whole, name, digits, escape) => {
    if (dollar) return "$";
    if (whole) return match[0];
    if (name) return match.groups ? match.groups[name] ?? "" : written;
    if (digits) {
      // `$12` is the first group and a 2 when there are not twelve of them.
      const both = Number(digits), one = Number(digits[0]);
      if (both > 0 && both < match.length) return match[both] ?? "";
      return digits.length === 2 && one > 0 && one < match.length ? `${match[one] ?? ""}${digits[1]}` : written;
    }
    return escape === "n" ? "\n" : escape === "t" ? "\t" : "\\";
  });
}

const short = (text: string): string => (text.length > LONGEST_SHOWN ? `${text.slice(0, LONGEST_SHOWN)}…` : text);

/** The places of one text, in their order; what would stay the same is not one. */
export function placesIn(text: string, pattern: RegExp, query: ReplaceQuery, limit: number): Place[] {
  const places: Place[] = [];
  let line = 1, counted = 0;
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match && places.length < limit; match = pattern.exec(text)) {
    // A pattern that fits nothing at all (`x*`) would fit between any two letters.
    if (!match[0]) { pattern.lastIndex++; continue; }
    const from = match.index, to = from + match[0].length, insert = query.regex ? filled(query.replace, match) : query.replace;
    if (insert === match[0]) continue;
    for (let at = text.indexOf("\n", counted); at >= 0 && at < from; at = text.indexOf("\n", at + 1)) { line++; counted = at + 1; }
    const start = text.lastIndexOf("\n", from - 1) + 1, next = text.indexOf("\n", to), end = next < 0 ? text.length : next;
    const before = text.slice(Math.max(start, from - AROUND), from), after = text.slice(to, Math.min(end, to + AROUND * 2));
    places.push({ from, to, insert, line, before: from - AROUND > start ? `…${before}` : before.trimStart(), found: short(match[0]), after: to + AROUND * 2 < end ? `${after}…` : after });
  }
  return places;
}

export function findPlaces(files: readonly SearchedFile[], query: ReplaceQuery): Found {
  const found: Found = { files: [], total: 0, cut: false };
  if (!query.find) return found;
  const pattern = patternOf(query);
  for (const file of files) {
    const places = placesIn(file.text, pattern, query, MAX_PLACES - found.total + 1);
    if (found.total + places.length > MAX_PLACES) { found.cut = true; places.length = MAX_PLACES - found.total; }
    if (places.length) { found.files.push({ path: file.path, places }); found.total += places.length; }
    if (found.cut) break;
  }
  return found;
}
