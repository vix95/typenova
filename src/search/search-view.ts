/** The results of a search in the notes: the list on the left and, beside it, the text around the chosen one. One click reads, a double click (or Enter) goes to the place. Used by the window (Ctrl+Shift+F) and by the start page. */
import { showGraph } from "../app/sidebar";
import { documentState } from "../documents/document-state";
import { basename } from "../filesystem/path-utils";
import { rootContaining } from "../filesystem/project-roots";
import { openGraphSection } from "../graph-ui/selection";
import { langText } from "../i18n/language";
import { resolveLocalImages } from "../preview/code-blocks";
import { ensurePreviewFallbackRenderer } from "../preview/preview-fallback";
import { el, skeleton } from "../ui/element";
import { isPdfPath, pageOf, withoutPageHeading } from "./pdf-text-model";
import { onReading, prepareSearch, readingState, searchNotes, textAround, type NotePart, type NoteResult } from "./notes-search";

export interface NoteSearchView { element: HTMLElement; /** Searches for what is in the field now. */ update: () => void }
export interface NoteSearchOptions {
  field: HTMLInputElement;
  /** Called before a result is opened. */
  onOpen: () => void;
  /** Called when there is something to show, or nothing any more. */
  onActive?: (active: boolean) => void;
}

const TYPING_MS = 45, AGAIN_MS = 900, SLOW_MS = 150;
let views = 0;

export const withoutEnding = (name: string): string => name.replace(/\.(?:md|markdown|mdown|mkd)$/i, "");

const titleOf = (result: NoteResult): string => result.section.split(" › ").pop() || withoutEnding(result.name);

/** Where a result comes from: the project and the folders, the note, and the headings above the passage. What the title says already is not repeated. */
function sourceOf(result: NoteResult): string {
  const root = rootContaining(documentState.projectRoots, result.path), note = withoutEnding(result.name), title = titleOf(result);
  const folders = (root ? result.path.slice(root.length) : "").split(/[\\/]/).filter(Boolean).slice(0, -1);
  return [root ? basename(root) : "", ...folders, ...(note === title ? [] : [note]), ...result.section.split(" › ").slice(0, -1).filter(heading => heading !== note)].filter(Boolean).join(" › ");
}

/** What is worth knowing under the list: that the notes are still being read, or why the meaning is not searched. */
function statusText(): string {
  const { loading, reading, waiting, problem, tooLarge, pdf } = readingState();
  if (tooLarge) return langText("Projekty mają za dużo plików, żeby przeszukać wszystkie.", "The projects have too many files to search them all.");
  if (reading && !waiting) return langText("Czytam notatki…", "Reading the notes…");
  if (pdf) return langText(`Czytam PDF: ${pdf}…`, `Reading a PDF: ${pdf}…`);
  if (problem) return langText("Szukam po słowach. Szukanie po znaczeniu jest teraz niedostępne.", "Searching by words. Searching by meaning is not available now.");
  if (loading) return langText("Na razie po słowach, za chwilę także po znaczeniu…", "By words for now, by meaning too in a moment…");
  if (waiting) return langText(`Poznaję notatki, zostało ${waiting}. Wyniki będą coraz trafniejsze.`, `Getting to know the notes, ${waiting} left. The results will get better.`);
  return langText("Klik pokazuje fragment, podwójny klik otwiera go w notatce", "A click shows the passage, a double click opens it in the note");
}

/** A result in the list: its title, where it comes from, and the introduction with the matching words marked. */
function resultRow(result: NoteResult, id: string): HTMLElement {
  const row = el("div", "note-result"), text = el("p");
  row.id = id;
  row.setAttribute("role", "option");
  text.append(...result.pieces.map(piece => (piece.hit ? el("mark", "", piece.text) : document.createTextNode(piece.text))));
  row.append(el("b", "", titleOf(result)), el("small", "", sourceOf(result)), text);
  return row;
}

/** The text around a result, drawn as in the preview. */
function readingPage(result: NoteResult, parts: readonly NotePart[]): HTMLElement {
  const page = el("div", "markdown-body note-search-page"), markdown = ensurePreviewFallbackRenderer();
  for (const part of parts) {
    const block = el("section", part.index === result.index ? "is-found" : "");
    if (isPdfPath(result.path)) block.append(...withoutPageHeading(part.text).split(/\n{2,}/).map(text => el("p", "", text)));
    else block.innerHTML = markdown.render(part.text);
    page.append(block);
  }
  // The text is for reading here: its links and boxes belong to the note.
  page.addEventListener("click", event => { if (event.target instanceof Element && event.target.closest("a, input, button")) event.preventDefault(); event.stopPropagation(); });
  resolveLocalImages(page, result.path);
  return page;
}

/** Shows that an answer is on its way. Most answers are faster than `SLOW_MS`, and bars that only flash would disturb. */
function waitingBars(element: HTMLElement, list: HTMLElement, nothingYet: () => boolean): (on: boolean) => void {
  let slow = 0;
  return on => {
    window.clearTimeout(slow);
    element.setAttribute("aria-busy", String(on));
    if (on && nothingYet()) slow = window.setTimeout(() => { if (nothingYet()) list.replaceChildren(skeleton(5, [44, 86, 70], "is-results")); }, SLOW_MS);
  };
}

/** Goes to the place of a result: a line of a note, a page of a PDF. */
function openResult(result: NoteResult): void {
  if (isPdfPath(result.path)) { void import("../preview/pdf-viewer").then(module => module.openPdfFile(result.path, pageOf(result.section))); return; }
  showGraph(false);
  void openGraphSection({ path: result.path, line: result.line });
}

export function createNoteSearch({ field, onOpen, onActive }: NoteSearchOptions): NoteSearchView {
  const id = `noteSearch${++views}`;
  const element = el("div", "note-search"), list = el("div", "note-search-list"), reading = el("div", "note-search-reading"), status = el("p", "note-search-status");
  list.id = `${id}List`;
  list.setAttribute("role", "listbox");
  reading.tabIndex = 0;
  status.setAttribute("role", "status");
  element.append(list, reading, status);
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-controls", list.id);
  field.setAttribute("aria-autocomplete", "list");
  field.setAttribute("aria-expanded", "false");

  let results: NoteResult[] = [], chosen = -1, asked = 0, shown = 0, timer = 0, picked = false;

  const open = (result: NoteResult | undefined): void => {
    if (!result) return;
    onOpen();
    openResult(result);
  };

  /** Draws the text around a result, with the result itself in view. */
  const read = async (result: NoteResult): Promise<void> => {
    const mine = ++shown, parts = await textAround(result);
    if (mine !== shown) return;
    const page = readingPage(result, parts);
    reading.replaceChildren(el("p", "note-search-source", sourceOf(result)), page);
    const found = page.querySelector<HTMLElement>(".is-found");
    reading.scrollTop = found && found !== page.firstElementChild ? found.offsetTop - 24 : 0;
  };

  const choose = (index: number, scroll = true): void => {
    chosen = results.length ? Math.max(0, Math.min(index, results.length - 1)) : -1;
    Array.from(list.children).forEach((row, at) => row.setAttribute("aria-selected", String(at === chosen)));
    const row = list.children[chosen] as HTMLElement | undefined;
    if (row) { field.setAttribute("aria-activedescendant", row.id); if (scroll) row.scrollIntoView({ block: "nearest" }); void read(results[chosen]); }
    else { field.removeAttribute("aria-activedescendant"); shown++; reading.replaceChildren(); }
  };

  const draw = (): void => {
    list.replaceChildren(...results.map((result, index) => {
      const row = resultRow(result, `${id}Result${index}`);
      row.addEventListener("click", () => { picked = true; choose(index, false); });
      row.addEventListener("dblclick", () => open(result));
      return row;
    }));
  };

  const wait = waitingBars(element, list, () => !results.length);

  const take = (next: NoteResult[], complete: boolean): void => {
    const done = next.length > 0 || (complete && !readingState().reading);
    if (!done) { results = []; choose(-1); if (!list.querySelector(".skeleton")) { list.replaceChildren(); wait(true); } return; }
    wait(false);
    const before = picked ? results[chosen] : undefined;
    results = next;
    draw();
    // The better order that comes a moment later does not take away what the person has chosen meanwhile.
    const again = before ? results.findIndex(result => result.path === before.path && result.index === before.index) : 0;
    choose(Math.max(0, again));
    element.classList.toggle("is-empty", !results.length);
    if (!results.length) list.replaceChildren(el("p", "muted", documentState.projectRoots.length ? langText("Nic nie pasuje. Spróbuj opisać to inaczej.", "Nothing fits. Try to describe it in another way.") : langText("Dodaj folder z notatkami, a będzie można w nim szukać.", "Add a folder with your notes to search in it.")));
  };

  const ask = (): void => { const mine = ++asked; wait(true); void searchNotes(field.value.trim(), () => mine !== asked, take); };
  const update = (): void => {
    window.clearTimeout(timer);
    const active = field.value.trim().length > 1;
    asked++;
    picked = false;
    field.setAttribute("aria-expanded", String(active));
    onActive?.(active);
    if (!active) { wait(false); results = []; draw(); choose(-1); return; }
    timer = window.setTimeout(ask, TYPING_MS);
  };

  field.addEventListener("input", update);
  field.addEventListener("focus", prepareSearch);
  field.addEventListener("keydown", event => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[event.key];
    if (step && results.length) { event.preventDefault(); picked = true; choose(chosen + step); }
    else if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); open(results[chosen]); }
  });
  const label = (): void => {
    list.setAttribute("aria-label", langText("Znalezione fragmenty notatek", "Passages found in the notes"));
    reading.setAttribute("aria-label", langText("Tekst wokół znalezionego fragmentu", "The text around the passage"));
    status.textContent = statusText();
  };
  // Notes that arrive while a question is open may answer it: it is asked again now and then, unless a result is being read.
  let again = 0;
  onReading(() => {
    status.textContent = statusText();
    if (again || picked || field.value.trim().length < 2 || !element.isConnected || !element.getClientRects().length) return;
    again = window.setTimeout(() => { again = 0; if (!picked) ask(); }, AGAIN_MS);
  });
  document.addEventListener("typenova:language-changed", () => { label(); if (results.length) draw(); });
  label();
  return { element, update };
}

export const searchHint = (): string => langText("Szukaj we wszystkich notatkach, także własnymi słowami", "Search all notes, also in your own words");
