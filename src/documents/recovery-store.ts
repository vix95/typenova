/** The database of the copies that protect unsaved work: a draft for each open document with unsaved changes, and the versions kept at every save (their texts apart from what is known of them, so that the list and the tidying do not read them all). */
import { documentKey, readDraft, versionsToDrop, type Draft, type VersionMeta } from "./recovery-model";

const DATABASE_NAME = "typenova-data";
const DATABASE_VERSION = 3;
const DRAFTS = "recovery", VERSIONS = "versions", VERSION_LIST = "versionList";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result, stores = database.objectStoreNames;
      if (!stores.contains(DRAFTS)) database.createObjectStore(DRAFTS);
      if (!stores.contains(VERSIONS)) database.createObjectStore(VERSIONS, { keyPath: "id" });
      if (stores.contains(VERSION_LIST)) return;
      const list = database.createObjectStore(VERSION_LIST, { keyPath: "id" });
      // The versions an earlier program kept are listed too.
      request.transaction!.objectStore(VERSIONS).openCursor().onsuccess = event => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
        if (!cursor) return;
        const { id, path, updated, text } = cursor.value as { id: string; path: string | null; updated: number; text: string };
        if (typeof text === "string") list.put({ id, path, updated, size: text.length } satisfies VersionMeta);
        cursor.continue();
      };
    };
    request.onsuccess = () => {
      // A newer program in another window may change the database: this one does not stand in its way.
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open the recovery database"));
    request.onblocked = () => reject(new Error("The recovery database upgrade is blocked by another open connection"));
  });
}

const answer = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("The recovery database could not be read"));
});

/** Runs `work` in one transaction and settles when it is written. */
async function inTransaction<T>(stores: string[], mode: IDBTransactionMode, work: (store: (name: string) => IDBObjectStore) => Promise<T>): Promise<T> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(stores, mode);
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error("The recovery database transaction failed"));
    });
    done.catch(() => undefined);
    const result = await work(name => transaction.objectStore(name));
    await done;
    return result;
  } finally { database.close(); }
}

/** Every stored draft, also the single one an earlier program kept. */
export const readDrafts = (): Promise<Draft[]> => inTransaction([DRAFTS], "readonly", async store => (await answer(store(DRAFTS).getAll())).map(readDraft).filter(draft => draft !== null));

/** Writes and removes drafts at once. */
export const changeDrafts = (put: readonly Draft[], remove: readonly string[]): Promise<void> => inTransaction([DRAFTS], "readwrite", async store => {
  for (const draft of put) store(DRAFTS).put(draft, draft.key);
  for (const key of remove) store(DRAFTS).delete(key);
});

/** The automatic saves come seconds apart: of theirs one version in ten minutes is kept, or they would push out the older ones. */
const AUTOMATIC_APART_MS = 600_000;

/** Keeps a text as a version of its document; a text the same as its last version is not kept twice. Best effort: it never stops a save. */
export async function saveDocumentVersion(text: string, path: string | null, automatic = false): Promise<void> {
  if (!text) return;
  try {
    await inTransaction([VERSIONS, VERSION_LIST], "readwrite", async store => {
      const versions = await answer(store(VERSION_LIST).getAll()) as VersionMeta[], key = documentKey(path);
      const last = versions.filter(version => documentKey(version.path) === key).sort((a, b) => b.updated - a.updated)[0];
      if (automatic && last && Date.now() - last.updated < AUTOMATIC_APART_MS) return;
      if (last?.size === text.length && (await answer(store(VERSIONS).get(last.id)) as { text?: string } | undefined)?.text === text) return;
      const now = Date.now(), id = `${now}-${Math.random().toString(36).slice(2)}`, version: VersionMeta = { id, path, updated: now, size: text.length };
      store(VERSIONS).add({ id, text, path, updated: now });
      store(VERSION_LIST).add(version);
      for (const old of versionsToDrop([...versions, version])) { store(VERSIONS).delete(old); store(VERSION_LIST).delete(old); }
    });
  } catch (error) { console.warn("The version could not be kept", error); }
}

/** What is known of the versions, the newest first. */
export const listDocumentVersions = (): Promise<VersionMeta[]> => inTransaction([VERSION_LIST], "readonly", async store => (await answer(store(VERSION_LIST).getAll()) as VersionMeta[]).sort((a, b) => b.updated - a.updated));

export const readVersionText = (id: string): Promise<string | null> => inTransaction([VERSIONS], "readonly", async store => (await answer(store(VERSIONS).get(id)) as { text?: string } | undefined)?.text ?? null);

/** The versions follow their document to its new path. */
export const moveVersions = (newPathOf: (path: string) => string): Promise<void> => inTransaction([VERSION_LIST], "readwrite", async store => {
  for (const version of await answer(store(VERSION_LIST).getAll()) as VersionMeta[]) {
    const next = version.path === null ? null : newPathOf(version.path);
    if (next !== version.path) store(VERSION_LIST).put({ ...version, path: next });
  }
});
