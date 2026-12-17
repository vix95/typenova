/** Data the person makes in the program itself (tasks, sticky notes, mottos), kept as one readable JSON file each in the application data. A change is written at once, first beside the
 * file and then in its place, so that a program that ends in the middle leaves a whole file. A file that cannot be read is put aside, never written over.
 * Some stores may instead be kept in a file the person chose anywhere on the computer (in a repository, to share it): then that file is read and
 * written, and read again when the window gets the focus, so changes made elsewhere (another computer, a pull) show up.
 */
import { BaseDirectory, exists, mkdir, readTextFile, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";

const FOLDER = "workspace";
const base = { baseDir: BaseDirectory.AppData };
/** Where a store kept in a chosen file has it: `typenova.dataFile.<name>`. */
export const dataFileKey = (name: string): string => `typenova.dataFile.${name}`;

export interface Store<T> {
  readonly name: string;
  /** Settles when the stored data is there; before that `get` gives the empty data. */
  ready: Promise<void>;
  get: () => T;
  set: (next: T) => void;
  onChange: (listener: () => void) => void;
  /** The chosen file the data is kept in, or null: the program's own data. */
  location: () => string | null;
  /** Keeps the data in `path` (null: in the program's own data). "file": the data in the file is taken; "mine": the data now is written there. */
  relocate: (path: string | null, take: "file" | "mine") => Promise<void>;
  /** Writes data (of an imported configuration) into the program's own data, whatever the location. */
  replaceMemory: (raw: unknown) => Promise<boolean>;
  /** Whether a chosen file holds data this store can read (and is not another kind of file). */
  readsFile: (path: string) => Promise<"empty" | "data" | "foreign">;
}

/** Every store, by its name: for the settings of their places and for the export of the whole configuration. */
export const allStores = new Map<string, Store<unknown>>();

const chosenFile = (name: string): string | null => { try { return localStorage.getItem(dataFileKey(name)) || null; } catch { return null; } };

class FileStore<T> implements Store<T> {
  readonly ready: Promise<void>;
  private readonly file: string;
  private readonly listeners: (() => void)[] = [];
  private data: T;
  private writing: Promise<void> = Promise.resolve();
  private wanted = 0;
  private usable = true;
  private place: string | null;
  private lastText = "";

  constructor(readonly name: string, empty: () => T, private readonly read: (raw: unknown) => T | null) {
    this.file = `${FOLDER}/${name}.json`;
    this.data = empty();
    this.place = chosenFile(name);
    // The methods are handed on as plain functions (`export const boardData = store.get`): they keep their store.
    this.get = this.get.bind(this);
    this.set = this.set.bind(this);
    this.onChange = this.onChange.bind(this);
    this.location = this.location.bind(this);
    this.ready = this.load().then(() => this.notify());
    window.addEventListener("focus", () => void this.refresh());
  }

  get(): T { return this.data; }
  onChange(listener: () => void): void { this.listeners.push(listener); }
  location(): string | null { return this.place; }
  private notify(): void { for (const listener of this.listeners) listener(); }

  set(next: T): void {
    if (next === this.data) return;
    this.data = next;
    this.notify();
    this.queueWrite();
  }

  private queueWrite(): void { this.wanted++; this.writing = this.writing.then(() => this.write()); }

  /** Reads the chosen file: its data, null when it has none yet, or an error when it is not this kind of data. */
  private async readChosen(path: string): Promise<T | null> {
    if (!await exists(path)) return null;
    const text = await readTextFile(path);
    if (!text.trim()) return null;
    const stored = this.read(JSON.parse(text));
    if (stored === null) throw new Error("not data of this kind");
    this.lastText = text;
    return stored;
  }

  private async loadChosen(path: string): Promise<void> {
    try {
      const stored = await this.readChosen(path);
      if (stored !== null) this.data = stored;
      this.usable = true;
    } catch (error) {
      this.usable = false;
      console.warn(`${path} could not be read:`, error);
      showToast(langText(`Nie udało się odczytać pliku ${path}. Nic w nim nie zostanie zmienione.`, `The file ${path} could not be read. Nothing in it will be changed.`));
    }
  }

  private async load(): Promise<void> {
    if (this.place) return this.loadChosen(this.place);
    const file = this.file;
    try {
      if (!await exists(file, base)) return;
      let stored: T | null = null;
      try { stored = this.read(JSON.parse(await readTextFile(file, base))); } catch (error) { console.warn(`${file} is not readable:`, error); }
      if (stored !== null) { this.data = stored; return; }
      await rename(file, `${FOLDER}/${this.name}.${Date.now()}.broken.json`, { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
      showToast(langText("Nie udało się odczytać zapisanych danych. Plik został odłożony obok, nic nie zostało usunięte.", "Stored data could not be read. The file was put aside, nothing was deleted."));
    } catch (error) {
      // The file is there and out of reach: writing a new one would lose it.
      this.usable = false;
      console.warn(`${file} could not be opened:`, error);
    }
  }

  private async writeMemory(value: T): Promise<void> {
    await mkdir(FOLDER, { ...base, recursive: true });
    await writeTextFile(`${this.file}.new`, JSON.stringify(value, null, 1), base);
    await rename(`${this.file}.new`, this.file, { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
  }

  private async write(): Promise<void> {
    const mine = this.wanted;
    await this.ready;
    // Only the newest state is written when changes come faster than the disk.
    if (mine !== this.wanted) return;
    try {
      if (!this.usable) throw new Error("the stored file could not be opened");
      if (this.place) {
        const text = `${JSON.stringify(this.data, null, 1)}\n`;
        await writeTextFile(this.place, text);
        this.lastText = text;
      } else await this.writeMemory(this.data);
    } catch (error) {
      console.warn(`${this.place ?? this.file} could not be written:`, error);
      showToast(langText("Nie udało się zapisać zmiany. Zostaje do zamknięcia programu.", "The change could not be saved. It stays until the program is closed."));
    }
  }

  /** A chosen file changed outside the program (another computer, a pull): its data is taken. */
  private async refresh(): Promise<void> {
    if (!this.place) return;
    try {
      if (!await exists(this.place)) return;
      const text = await readTextFile(this.place);
      if (text === this.lastText || !text.trim()) return;
      const stored = this.read(JSON.parse(text));
      if (stored === null) return;
      this.lastText = text;
      this.data = stored;
      this.usable = true;
      this.notify();
    } catch { /* read again at the next focus */ }
  }

  async relocate(path: string | null, take: "file" | "mine"): Promise<void> {
    await this.ready;
    await this.writing;
    const stored = path && take === "file" ? await this.readChosen(path) : null;
    this.place = path;
    try { if (path) localStorage.setItem(dataFileKey(this.name), path); else localStorage.removeItem(dataFileKey(this.name)); } catch { /* not remembered */ }
    this.usable = true;
    if (stored !== null) { this.data = stored; this.notify(); } else this.queueWrite();
    await this.writing;
  }

  async replaceMemory(raw: unknown): Promise<boolean> {
    const value = this.read(raw);
    if (value === null) return false;
    await this.writing;
    await this.writeMemory(value);
    if (!this.place) { this.data = value; this.notify(); }
    return true;
  }

  async readsFile(path: string): Promise<"empty" | "data" | "foreign"> {
    try { return (await this.readChosen(path)) === null ? "empty" : "data"; } catch { return "foreign"; }
  }
}

export function createStore<T>(name: string, empty: () => T, read: (raw: unknown) => T | null): Store<T> {
  const store = new FileStore(name, empty, read);
  allStores.set(name, store as Store<unknown>);
  return store;
}

export const newId = (): string => crypto.randomUUID();
