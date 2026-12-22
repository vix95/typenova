/** How spoken words join the text that is there, and how the state of a dictation is told. Pure, no DOM. */

export type DictationLanguage = "auto" | "pl" | "en";
export const readLanguage = (raw: string | null): DictationLanguage => (raw === "pl" || raw === "en" ? raw : "auto");

/** The text to put in between what stands before and after the caret in its line: a space where two words would touch. */
export function joinSpoken(before: string, spoken: string, after: string): string {
  const text = spoken.trim();
  if (!text) return "";
  const apart = before !== "" && !/[\s([{„“"'«/]$/u.test(before) && !/^[.,;:!?)\]}”»…]/u.test(text);
  return `${apart ? " " : ""}${text}${/^[\p{L}\p{N}]/u.test(after) ? " " : ""}`;
}

/** Megabytes as people count them (a million bytes). */
export const megabytes = (bytes: number): number => Math.round(bytes / 1_000_000);
