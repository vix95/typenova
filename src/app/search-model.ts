/** Finding by what is typed, without the page: letters are compared without case and without accents ("zrodlo" finds "Źródło"), every word has to be there, and what begins with it comes first. */

/** The text in small letters without accents; one letter stays one letter, so a place in the result is the same place in the text. */
export function fold(text: string): string {
  let folded = "";
  for (const unit of text) {
    const plain = unit === "ł" || unit === "Ł" ? "l" : unit.normalize("NFD")[0].toLowerCase();
    folded += plain.length === unit.length ? plain : unit;
  }
  return folded;
}

export const wordsOf = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

/** How well a name fits, lower is better; -1 when a word is missing. */
export function rank(name: string, words: readonly string[]): number {
  const text = fold(name);
  let worst = 0;
  for (const word of words) {
    const at = text.indexOf(word);
    if (at < 0) return -1;
    const wordStart = at === 0 || /[^\p{L}\p{N}]/u.test(text[at - 1]);
    worst = Math.max(worst, at === 0 ? 0 : wordStart ? 1 : 2);
  }
  return worst;
}

/** The entries that fit, the best first; equal ones keep their order. */
export function best<T>(entries: readonly T[], words: readonly string[], nameOf: (entry: T) => string, limit: number): T[] {
  return entries.map(entry => ({ entry, score: rank(nameOf(entry), words) })).filter(found => found.score >= 0).sort((a, b) => a.score - b.score).slice(0, limit).map(found => found.entry);
}

export interface TextHit { line: number; excerpt: string }

const AROUND = 34;

/** The first line of a text that holds the whole query, with a few words around it. `folded` is the text after `fold`. */
export function findInText(text: string, folded: string, query: string): TextHit | null {
  const wanted = fold(query).trim();
  const at = wanted ? folded.indexOf(wanted) : -1;
  if (at < 0) return null;
  const lineStart = text.lastIndexOf("\n", at - 1) + 1, nextLine = text.indexOf("\n", at), lineEnd = nextLine < 0 ? text.length : nextLine;
  const wordBefore = text.lastIndexOf(" ", Math.max(lineStart, at - AROUND)), wordAfter = text.indexOf(" ", at + wanted.length + AROUND);
  const from = at - AROUND <= lineStart ? lineStart : Math.max(lineStart, wordBefore + 1), to = wordAfter < 0 || wordAfter > lineEnd ? lineEnd : wordAfter;
  const excerpt = text.slice(from, Math.min(to, at + 160)).replace(/^[\s#>*+|-]+/, "").replace(/\s+/g, " ").trim();
  let line = 1;
  for (let index = text.indexOf("\n"); index >= 0 && index < at; index = text.indexOf("\n", index + 1)) line++;
  return { line, excerpt: `${from > lineStart ? "…" : ""}${excerpt}${to < lineEnd ? "…" : ""}` };
}
