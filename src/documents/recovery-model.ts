/** Rules of the copies that protect unsaved work: what a stored draft must look like, which drafts are still worth offering, and which old versions go when there are too many. Pure, no storage. */

/** The unsaved text of one open document. `session` is the run of the program that wrote it: the drafts of another run are those left by a crash. */
export interface Draft { key: string; session: string; path: string | null; label: string; text: string; updated: number }
/** What is known of a stored version without its text. */
export interface VersionMeta { id: string; path: string | null; updated: number; size: number }

export const VERSIONS_PER_DOCUMENT = 20;
/** Characters of all the versions together; beyond it the oldest go first, whatever their document. */
export const VERSIONS_TOTAL = 200_000_000;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const pathOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";

export function readDraft(raw: unknown): Draft | null {
  if (!isObject(raw) || typeof raw.text !== "string" || !pathOrNull(raw.path) || typeof raw.updated !== "number" || !Number.isFinite(raw.updated)) return null;
  return { key: typeof raw.key === "string" ? raw.key : "last", session: typeof raw.session === "string" ? raw.session : "", path: raw.path, label: typeof raw.label === "string" ? raw.label : "", text: raw.text, updated: raw.updated };
}

export const documentKey = (path: string | null): string => (path ?? "").replace(/\\/g, "/").toLowerCase();

/** The drafts of earlier runs that hold something that is not saved: not empty, not what the file has now, and for each file only the newest. The newest come first. */
export function draftsToOffer(drafts: readonly Draft[], session: string, savedText: (path: string) => string | undefined): Draft[] {
  const seen = new Set<string>();
  return drafts.filter(draft => draft.session !== session && draft.text !== "").sort((a, b) => b.updated - a.updated).filter(draft => {
    if (draft.path === null) return true;
    const key = documentKey(draft.path);
    if (seen.has(key)) return false;
    seen.add(key);
    return savedText(draft.path) !== draft.text;
  });
}

/** The versions to remove: of every document those beyond the newest `perDocument`, then the oldest of all until the rest fits into `total` characters. */
export function versionsToDrop(versions: readonly VersionMeta[], perDocument = VERSIONS_PER_DOCUMENT, total = VERSIONS_TOTAL): string[] {
  const newest = [...versions].sort((a, b) => b.updated - a.updated), count = new Map<string, number>(), dropped: string[] = [];
  let size = 0;
  for (const version of newest) {
    const key = documentKey(version.path), mine = (count.get(key) ?? 0) + 1;
    count.set(key, mine);
    if (mine > perDocument || size + version.size > total) { dropped.push(version.id); continue; }
    size += version.size;
  }
  return dropped;
}
