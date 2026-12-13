/** Which notes are used most: every opening counts, and an old one counts less with time (half after two weeks). Pure, no DOM. */

export interface Usage { path: string; /** The weight at the moment of `last`. */ weight: number; last: number }
export interface UsageData { version: 1; notes: Usage[] }

const HALF_LIFE_MS = 14 * 86_400_000;
/** Coming back to a note within this time is the same use of it. */
const SAME_USE_MS = 20 * 60_000;
const MAX_NOTES = 400;

export const emptyUsage = (): UsageData => ({ version: 1, notes: [] });
const same = (a: string, b: string): boolean => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();
export const weightNow = (usage: Usage, now: number): number => usage.weight * 0.5 ** (Math.max(0, now - usage.last) / HALF_LIFE_MS);

export function readUsage(raw: unknown): UsageData | null {
  const data = raw as Partial<UsageData> | null;
  if (!data || data.version !== 1 || !Array.isArray(data.notes)) return null;
  return { version: 1, notes: data.notes.filter(note => note && typeof note.path === "string" && Number.isFinite(note.weight) && Number.isFinite(note.last)) };
}

export function countUse(data: UsageData, path: string, now: number): UsageData {
  const known = data.notes.find(note => same(note.path, path)), rest = data.notes.filter(note => note !== known);
  const again = known && now - known.last < SAME_USE_MS;
  const note: Usage = { path, weight: (known ? weightNow(known, now) : 0) + (again ? 0 : 1), last: now };
  const notes = [note, ...rest];
  return { version: 1, notes: notes.length > MAX_NOTES ? mostUsed({ version: 1, notes }, now, MAX_NOTES) : notes };
}

export const mostUsed = (data: UsageData, now: number, limit: number): Usage[] => [...data.notes].sort((a, b) => weightNow(b, now) - weightNow(a, now) || b.last - a.last).slice(0, limit);
export const forgetNote = (data: UsageData, path: string): UsageData => ({ version: 1, notes: data.notes.filter(note => !same(note.path, path)) });

/** A file or a folder was moved or renamed: its notes keep their weight under the new path. */
export function movedNotes(data: UsageData, from: string, to: string): UsageData {
  const slash = (path: string): string => path.replace(/\\/g, "/"), base = slash(from).toLowerCase();
  return { version: 1, notes: data.notes.map(note => {
    const path = slash(note.path).toLowerCase();
    return path === base || path.startsWith(`${base}/`) ? { ...note, path: to + note.path.slice(from.length) } : note;
  }) };
}
