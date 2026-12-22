/** The quick note: how it is written into the note of the day, and which shortcuts can be used in every program. Pure, no DOM. */

/** The words as one item of a list with the hour before them; further lines belong to the same item. */
export function quickItem(text: string, time: string): string {
  const [first, ...rest] = text.replace(/\r\n?/g, "\n").trim().split("\n");
  return [`- ${time} ${first}`, ...rest.map(line => (line.trim() ? `  ${line}` : ""))].join("\n");
}

/** What is added at the end of a note: on a line of its own, and after an empty one unless a list goes on. */
export function added(note: string, item: string): string {
  if (!note.trim()) return `${item}\n`;
  const last = note.trimEnd().split("\n").at(-1) ?? "", breaks = /\n*$/.exec(note)![0].length, wanted = /^\s*(?:[-*+]|\d+[.)])\s|^\s{2,}\S/.test(last) ? 1 : 2;
  return `${"\n".repeat(Math.max(0, wanted - breaks))}${item}\n`;
}

export interface Pressed { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean; code: string }
export const DEFAULT_SHORTCUT = "Ctrl+Alt+Space";
const KEY = /^(?:Key[A-Z]|Digit\d|F(?:[1-9]|1\d|2[0-4])|Space|Backquote|Minus|Equal|BracketLeft|BracketRight|Semicolon|Quote|Comma|Period|Slash|Backslash|Insert|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right))$/;
/** Ctrl+Alt is AltGr: with these letters it writes ą, ć, ę, ł, ń, ó, ś, ź and ż, which must stay possible in every program. */
const POLISH = /^Key[ACELNOSXZ]$/;

/** The shortcut of the pressed keys as the host reads it, or what is wrong with it; null while only Ctrl, Alt… are down. */
export function shortcutOf(keys: Pressed): { shortcut: string } | { problem: "modifier" | "letters" | "key" } | null {
  if (/^(?:Control|Alt|Shift|Meta|OS)/.test(keys.code)) return null;
  if (!KEY.test(keys.code)) return { problem: "key" };
  if (!keys.ctrl && !keys.alt && !keys.meta) return { problem: "modifier" };
  if (keys.ctrl && keys.alt && !keys.meta && POLISH.test(keys.code)) return { problem: "letters" };
  const parts = [keys.ctrl && "Ctrl", keys.alt && "Alt", keys.shift && "Shift", keys.meta && "Super", keys.code].filter(Boolean);
  // One of them alone with a letter is used by nearly every program (Ctrl+C, Alt+F).
  return parts.length < 3 && !/^F\d/.test(keys.code) ? { problem: "modifier" } : { shortcut: parts.join("+") };
}

/** The shortcut as the person reads it. */
export const shownShortcut = (shortcut: string): string => shortcut.replace(/Key([A-Z])/, "$1").replace(/Digit(\d)/, "$1").replace("Super", "Win");
