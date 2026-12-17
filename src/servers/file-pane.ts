/**
 * One side of the servers page: a folder (of this computer or of the server) as a list of its entries, with the path above it.
 * The list is a listbox of many choices: arrows move, Shift and Ctrl choose more, Enter opens, Backspace climbs, F2 renames, Delete removes,
 * F5 reads the folder again. Entries are dragged to the other side to be sent or fetched.
 */
import { langText } from "../i18n/language";
import { el, iconButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { FILE_ICONS, iconKind } from "../ui/file-kinds";
import { formatSize, sortEntries, type Entry, type SortKey } from "./ftp-model";

export interface PaneActions {
  /** Reads a folder. */
  list: (path: string) => Promise<Entry[]>;
  /** The folder a path is in, or null at the top. */
  parent: (path: string) => string | null;
  join: (folder: string, name: string) => string;
  /** A path typed in the field, made whole; null: it cannot be gone to. */
  typed?: (text: string, from: string) => string | null;
  open: (entries: Entry[]) => void;
  menu: (event: MouseEvent, entries: Entry[]) => void;
  /** Entries of the other side dropped here, into `folder`. */
  dropped: (folder: string) => void;
  remove: (entries: Entry[]) => void;
  rename: (entry: Entry) => void;
}

const DRAG_TYPE = "application/x-typenova-servers";
/** The row of the folder above, first in every folder that has one: opened, it goes up; files dropped on it go there. */
const UP = "..";

export class FilePane {
  readonly element = el("section", "server-pane");
  readonly bar = el("div", "server-pane-bar");
  path = "";
  entries: Entry[] = [];
  private shown: Entry[] = [];
  private chosen = new Set<string>();
  private anchor: string | null = null;
  private sort: { key: SortKey; ascending: boolean } = { key: "name", ascending: true };
  private readonly field = el("input", "server-path");
  private readonly list = el("div", "server-list");
  private readonly head = el("div", "server-list-head");
  private readonly note = el("div", "server-note");
  private reading = 0;

  constructor(readonly side: "local" | "remote", private readonly actions: PaneActions, private readonly name: () => string) {
    this.element.dataset.side = side;
    this.field.spellcheck = false;
    this.field.addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const target = this.actions.typed ? this.actions.typed(this.field.value, this.path) : this.field.value.trim();
      if (target) void this.go(target); else this.field.value = this.path;
    });
    this.list.tabIndex = 0;
    this.list.setAttribute("role", "listbox");
    this.list.setAttribute("aria-multiselectable", "true");
    this.list.addEventListener("keydown", event => this.key(event));
    this.list.addEventListener("contextmenu", event => {
      if ((event.target as HTMLElement).closest(".server-row")) return;
      event.preventDefault();
      this.chosen.clear(); this.paint();
      this.actions.menu(event, []);
    });
    this.list.addEventListener("dragover", event => this.over(event, null));
    this.list.addEventListener("drop", event => this.drop(event, null));
    this.list.addEventListener("dragleave", () => this.list.classList.remove("is-target"));
    this.element.append(this.bar, this.head, this.list, this.note);
    this.label();
  }

  label(): void {
    this.list.setAttribute("aria-label", this.name());
    this.field.setAttribute("aria-label", langText(`Ścieżka: ${this.name()}`, `Path: ${this.name()}`));
    this.drawHead();
    this.drawRows();
  }

  /** The tools above the list: climbing, reading again, and what the page adds. */
  tools(...extra: HTMLElement[]): void {
    this.bar.replaceChildren(
      iconButton("arrowUp", langText("Folder wyżej (Backspace)", "Up one folder (Backspace)"), () => this.up(), "icon-button server-up"),
      iconButton("restart", langText("Odczytaj ponownie (F5)", "Read again (F5)"), () => void this.refresh(), "icon-button server-refresh"),
      this.field, ...extra);
  }

  /** The chosen entries, in the order they are shown. */
  selection(): Entry[] { return this.shown.filter(entry => entry.name !== UP && this.chosen.has(entry.name)); }

  focus(): void { this.list.focus({ preventScroll: true }); }

  setNote(text: string, error = false): void {
    this.note.textContent = text;
    this.note.classList.toggle("is-error", error);
    this.note.hidden = !text;
  }

  async go(path: string, keepChoice = false): Promise<boolean> {
    const mine = ++this.reading;
    this.list.setAttribute("aria-busy", "true");
    try {
      const entries = await this.actions.list(path);
      if (mine !== this.reading) return false;
      const before = keepChoice && path === this.path ? new Set(this.chosen) : new Set<string>();
      this.path = path;
      this.entries = entries;
      this.chosen = new Set([...before].filter(name => entries.some(entry => entry.name === name)));
      this.field.value = path;
      this.setNote("");
      this.drawRows();
      return true;
    } catch (error) {
      if (mine !== this.reading) return false;
      this.field.value = this.path;
      this.setNote(langText(`Nie udało się otworzyć ${path}: ${(error as Error).message}`, `${path} could not be opened: ${(error as Error).message}`), true);
      return false;
    } finally { if (mine === this.reading) this.list.removeAttribute("aria-busy"); }
  }

  refresh(): Promise<boolean> { return this.path ? this.go(this.path, true) : Promise.resolve(false); }

  clear(text: string): void {
    this.reading++;
    this.path = ""; this.entries = []; this.chosen.clear();
    this.field.value = "";
    this.drawRows();
    this.setNote(text);
  }

  up(): void {
    const above = this.path ? this.actions.parent(this.path) : null;
    if (above === null) return;
    const from = this.path;
    void this.go(above).then(went => { if (!went) return; const name = from.split(/[\\/]/).filter(Boolean).pop(); if (name && this.entries.some(entry => entry.name === name)) { this.chosen = new Set([name]); this.anchor = name; this.drawRows(); this.row(name)?.scrollIntoView({ block: "nearest" }); } });
  }

  // ---- Drawing

  private drawHead(): void {
    const column = (key: SortKey, words: string) => {
      const button = el("button", `server-col server-col-${key}`);
      button.type = "button";
      button.append(el("span", "", words));
      const active = this.sort.key === key;
      if (active) button.insertAdjacentHTML("beforeend", this.sort.ascending ? ICONS.chevronUp : ICONS.chevronDown);
      button.setAttribute("aria-label", langText(`Porządek: ${words}`, `Sort by: ${words}`));
      button.setAttribute("aria-pressed", String(active));
      button.addEventListener("click", () => { this.sort = { key, ascending: active ? !this.sort.ascending : true }; this.drawHead(); this.drawRows(); });
      return button;
    };
    this.head.replaceChildren(column("name", langText("Nazwa", "Name")), column("size", langText("Rozmiar", "Size")), column("modified", langText("Zmieniony", "Modified")));
  }

  private drawRows(): void {
    const above = this.path ? this.actions.parent(this.path) : null;
    this.shown = [...(above !== null ? [{ name: UP, dir: true, size: 0, modified: 0 }] : []), ...sortEntries(this.entries, this.sort.key, this.sort.ascending)];
    const time = new Intl.DateTimeFormat(langText("pl-PL", "en-GB"), { dateStyle: "short", timeStyle: "short" });
    const comma = langText("pl", "en") === "pl";
    const rows = this.shown.map(entry => {
      const row = el("div", "server-row");
      row.setAttribute("role", "option");
      row.dataset.name = entry.name;
      const up = entry.name === UP;
      row.draggable = !up;
      if (up) { row.classList.add("is-up"); row.setAttribute("aria-label", langText("Folder wyżej", "The folder above")); row.title = langText("Folder wyżej", "The folder above"); }
      row.id = `${this.side}-row-${encodeURIComponent(entry.name).replace(/%/g, "_")}`;
      const kind = entry.dir ? "folder" : iconKind(entry.name);
      // The colours of the kinds of files are those of the file tree.
      const icon = el("span", `server-icon kind-${kind}`);
      icon.innerHTML = up ? ICONS.arrowUp : entry.dir ? ICONS.folder : FILE_ICONS[iconKind(entry.name)];
      const name = el("span", "server-name", entry.name);
      row.append(icon, name, el("span", "server-size", entry.dir ? "" : formatSize(entry.size, comma)), el("span", "server-time", entry.modified ? time.format(entry.modified) : ""));
      row.addEventListener("pointerdown", event => { if (event.button === 0 || !this.chosen.has(entry.name)) this.click(entry.name, event); });
      row.addEventListener("dblclick", () => (up ? this.up() : this.actions.open([entry])));
      row.addEventListener("contextmenu", event => { event.preventDefault(); if (!this.chosen.has(entry.name)) this.click(entry.name, event); this.actions.menu(event, this.selection()); });
      if (up) {
        row.addEventListener("dragover", event => this.over(event, entry));
        row.addEventListener("drop", event => this.drop(event, entry, above));
        row.addEventListener("dragleave", () => row.classList.remove("is-target"));
        return row;
      }
      row.addEventListener("dragstart", event => {
        if (!this.chosen.has(entry.name)) this.click(entry.name, event);
        event.dataTransfer?.setData(DRAG_TYPE, this.side);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
        document.body.dataset.serverDrag = this.side;
      });
      row.addEventListener("dragend", () => { delete document.body.dataset.serverDrag; });
      if (entry.dir) { row.addEventListener("dragover", event => this.over(event, entry)); row.addEventListener("drop", event => this.drop(event, entry)); row.addEventListener("dragleave", () => row.classList.remove("is-target")); }
      return row;
    });
    if (rows.length === (above !== null ? 1 : 0) && this.path) rows.push(el("div", "server-empty", langText("Folder jest pusty", "The folder is empty")));
    this.list.replaceChildren(...rows);
    this.paint();
  }

  private row(name: string): HTMLElement | null { return this.list.querySelector<HTMLElement>(`.server-row[data-name="${CSS.escape(name)}"]`); }

  private paint(): void {
    for (const row of this.list.querySelectorAll<HTMLElement>(".server-row")) {
      const on = this.chosen.has(row.dataset.name!);
      row.setAttribute("aria-selected", String(on));
      row.classList.toggle("is-current", row.dataset.name === this.anchor);
    }
    const current = this.anchor ? this.row(this.anchor) : null;
    if (current) this.list.setAttribute("aria-activedescendant", current.id); else this.list.removeAttribute("aria-activedescendant");
  }

  // ---- Choosing

  private click(name: string, event: MouseEvent | KeyboardEvent): void {
    const names = this.shown.map(entry => entry.name);
    if (event.shiftKey && this.anchor && names.includes(this.anchor)) {
      const [a, b] = [names.indexOf(this.anchor), names.indexOf(name)].sort((x, y) => x - y);
      this.chosen = new Set(names.slice(a, b + 1));
    } else if (event.ctrlKey || event.metaKey) {
      if (this.chosen.has(name)) this.chosen.delete(name); else this.chosen.add(name);
      this.anchor = name;
    } else { this.chosen = new Set([name]); this.anchor = name; }
    this.paint();
  }

  private key(event: KeyboardEvent): void {
    const names = this.shown.map(entry => entry.name);
    const at = this.anchor ? names.indexOf(this.anchor) : -1;
    const step = ({ ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 } as Record<string, number>)[event.key];
    const chosen = this.selection();
    if (step !== undefined || event.key === "Home" || event.key === "End") {
      if (!names.length) return;
      event.preventDefault();
      const to = event.key === "Home" ? 0 : event.key === "End" ? names.length - 1 : Math.max(0, Math.min(names.length - 1, at < 0 ? 0 : at + step!));
      if (event.shiftKey) { const keep = this.anchor; this.click(names[to], event); this.anchor = keep ?? names[to]; this.chosen.add(names[to]); }
      else { this.chosen = new Set([names[to]]); this.anchor = names[to]; }
      this.paint();
      const row = this.row(names[to]);
      row?.scrollIntoView({ block: "nearest" });
      if (event.shiftKey) this.anchor = names[to];
      this.paint();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") { event.preventDefault(); this.chosen = new Set(names); this.paint(); return; }
    if (event.key === "Enter" && this.anchor === UP && this.chosen.has(UP)) { event.preventDefault(); this.up(); return; }
    if (event.key === "Enter" && chosen.length) { event.preventDefault(); this.actions.open(chosen); return; }
    if (event.key === "Backspace") { event.preventDefault(); this.up(); return; }
    if (event.key === "Delete" && chosen.length) { event.preventDefault(); this.actions.remove(chosen); return; }
    if (event.key === "F2" && chosen.length === 1) { event.preventDefault(); this.actions.rename(chosen[0]); return; }
    if (event.key === "F5") { event.preventDefault(); void this.refresh(); return; }
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const box = (this.anchor ? this.row(this.anchor) : this.list)!.getBoundingClientRect();
      this.actions.menu(new MouseEvent("contextmenu", { clientX: box.left + 24, clientY: box.bottom }), chosen);
    }
  }

  // ---- Dropping from the other side

  private over(event: DragEvent, folder: Entry | null): void {
    const from = document.body.dataset.serverDrag;
    if (!from || from === this.side || !this.path) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    (folder ? this.row(folder.name) : this.list)?.classList.add("is-target");
  }

  private drop(event: DragEvent, folder: Entry | null, to: string | null = null): void {
    const from = document.body.dataset.serverDrag;
    for (const marked of this.element.querySelectorAll(".is-target")) marked.classList.remove("is-target");
    if (!from || from === this.side || !this.path) return;
    event.preventDefault();
    event.stopPropagation();
    delete document.body.dataset.serverDrag;
    this.actions.dropped(to ?? (folder ? this.actions.join(this.path, folder.name) : this.path));
  }
}
