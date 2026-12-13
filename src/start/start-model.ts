/** What the person keeps on the start page: sticky notes and mottos. Pure, no DOM, no files. */

export const NOTE_COLOURS = ["yellow", "mint", "coral"] as const;
export type NoteColour = (typeof NOTE_COLOURS)[number];
export interface StickyNote { id: string; text: string; colour: NoteColour; created: string }
/** The newest note is the first, and lies on top of the stack. */
export interface StickyData { version: 1; notes: StickyNote[] }
export interface MottoData { version: 1; mottos: string[] }

export const emptySticky = (): StickyData => ({ version: 1, notes: [] });
export const emptyMottos = (): MottoData => ({ version: 1, mottos: [] });

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function readSticky(raw: unknown): StickyData | null {
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.notes)) return null;
  return { version: 1, notes: raw.notes.filter(isObject).filter(note => typeof note.id === "string" && typeof note.text === "string").map((note): StickyNote => ({
    id: note.id as string, text: note.text as string, colour: NOTE_COLOURS.includes(note.colour as NoteColour) ? note.colour as NoteColour : "yellow", created: typeof note.created === "string" ? note.created : "",
  })) };
}

export function readMottos(raw: unknown): MottoData | null {
  return isObject(raw) && raw.version === 1 && Array.isArray(raw.mottos) ? { version: 1, mottos: cleanMottos(raw.mottos.filter((motto): motto is string => typeof motto === "string")) } : null;
}

/** The colours go round, so that the sheets of a stack can be told apart. */
export function addNote(data: StickyData, id: string, text: string, now: number): StickyData {
  const last = data.notes[0] ? NOTE_COLOURS.indexOf(data.notes[0].colour) : NOTE_COLOURS.length - 1;
  return { version: 1, notes: [{ id, text, colour: NOTE_COLOURS[(last + 1) % NOTE_COLOURS.length], created: new Date(now).toISOString() }, ...data.notes] };
}
export const changeNote = (data: StickyData, id: string, text: string): StickyData => ({ version: 1, notes: data.notes.map(note => (note.id === id ? { ...note, text } : note)) });
export const removeNote = (data: StickyData, id: string): StickyData => ({ version: 1, notes: data.notes.filter(note => note.id !== id) });
/** Puts a removed note back where it was. */
export const putBack = (data: StickyData, note: StickyNote, at: number): StickyData => ({ version: 1, notes: [...data.notes.slice(0, at), note, ...data.notes.slice(at)] });

/** One motto in a line; empty lines and repeats are left out. */
export const cleanMottos = (lines: readonly string[]): string[] => [...new Set(lines.map(line => line.trim()).filter(Boolean))];

/** A motto at random (`chance` is from 0 up to 1), another one than was shown before when there are several. */
export function pickMotto(mottos: readonly string[], before: string | null, chance: number): string | null {
  const others = mottos.length > 1 ? mottos.filter(motto => motto !== before) : mottos;
  return others.length ? others[Math.min(others.length - 1, Math.floor(chance * others.length))] : null;
}
