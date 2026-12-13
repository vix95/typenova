/** Data the person makes in the program itself (tasks, sticky notes, mottos), kept as one readable JSON file each in the application data. A change is written at once, first beside the
 * file and then in its place, so that a program that ends in the middle leaves a whole file. A file that cannot be read is put aside, never written over.
 */
import { BaseDirectory, exists, mkdir, readTextFile, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";

const FOLDER = "workspace";
const base = { baseDir: BaseDirectory.AppData };

export interface Store<T> {
  /** Settles when the stored data is there; before that `get` gives the empty data. */
  ready: Promise<void>;
  get: () => T;
  set: (next: T) => void;
  onChange: (listener: () => void) => void;
}

export function createStore<T>(name: string, empty: () => T, read: (raw: unknown) => T | null): Store<T> {
  const file = `${FOLDER}/${name}.json`, listeners: (() => void)[] = [];
  let data = empty(), writing: Promise<void> = Promise.resolve(), wanted = 0, usable = true;

  const load = async (): Promise<void> => {
    try {
      if (!await exists(file, base)) return;
      let stored: T | null = null;
      try { stored = read(JSON.parse(await readTextFile(file, base))); } catch (error) { console.warn(`${file} is not readable:`, error); }
      if (stored !== null) { data = stored; return; }
      await rename(file, `${FOLDER}/${name}.${Date.now()}.broken.json`, { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
      showToast(langText("Nie udało się odczytać zapisanych danych. Plik został odłożony obok, nic nie zostało usunięte.", "Stored data could not be read. The file was put aside, nothing was deleted."));
    } catch (error) {
      // The file is there and out of reach: writing a new one would lose it.
      usable = false;
      console.warn(`${file} could not be opened:`, error);
    }
  };

  const write = async (): Promise<void> => {
    const mine = wanted;
    await ready;
    // Only the newest state is written when changes come faster than the disk.
    if (mine !== wanted) return;
    try {
      if (!usable) throw new Error("the stored file could not be opened");
      await mkdir(FOLDER, { ...base, recursive: true });
      await writeTextFile(`${file}.new`, JSON.stringify(data, null, 1), base);
      await rename(`${file}.new`, file, { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
    } catch (error) {
      console.warn(`${file} could not be written:`, error);
      showToast(langText("Nie udało się zapisać zmiany. Zostaje do zamknięcia programu.", "The change could not be saved. It stays until the program is closed."));
    }
  };

  const ready = load().then(() => { for (const listener of listeners) listener(); });
  return {
    ready,
    get: () => data,
    set(next) {
      if (next === data) return;
      data = next;
      for (const listener of listeners) listener();
      wanted++;
      writing = writing.then(write);
    },
    onChange: listener => { listeners.push(listener); },
  };
}

export const newId = (): string => crypto.randomUUID();
