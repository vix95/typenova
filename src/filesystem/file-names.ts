/** Turning free text into a safe file name. */

const TRANSLITERATIONS: Record<string, string> = { "ł": "l", "Ł": "L", "ø": "o", "Ø": "O", "đ": "d", "Đ": "D", "ß": "ss", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "ð": "d", "þ": "th" };
const MAX_SLUG_LENGTH = 80;

/**
 * Lower-case file name stem built from a description: letters with accents become plain letters (ą → a, ł → l), every
 * other character that is not a letter or digit (spaces, punctuation, symbols) becomes a hyphen, runs of hyphens
 * collapse into one and hyphens at the ends are dropped. Returns an empty string when nothing usable is left.
 */
export function slugifyForFileName(text: string): string {
  const plain = Array.from(text.normalize("NFD").replace(/[̀-ͯ]/g, ""))
    .map(char => TRANSLITERATIONS[char] ?? char)
    .join("");
  const slug = plain.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug.slice(0, MAX_SLUG_LENGTH).replace(/-+$/g, "");
}

/** An extension is letters and digits with at least one letter, of any usual length (`.c`, `.md`, `.json`, `.xhtml`, `.markdown`, `.properties`); `.tar.gz` and `.d.ts` are taken as one. */
const EXTENSION = /(?:\.tar\.[a-z0-9]{1,4}|\.d\.[cm]?ts|\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,12})$/i;

/** How many characters of a file's name come before its extension; the whole name when it has none (`LICENSE`, `.gitignore`, `notes 2024.11`, `Report v1.2 final`). */
export function baseNameLength(name: string): number {
  const start = name.search(EXTENSION);
  return start > 0 ? start : name.length;
}
