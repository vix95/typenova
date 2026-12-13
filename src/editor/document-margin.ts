/** The margin of the document: a narrow strip at the right edge of the page with its headings, bookmarks and changed fragments, where they stand in the whole text. A click opens the same places as a named list; dragging moves through the document. */
import { $ } from "../app/dom";
import { changedLinesIn } from "../git-ui/git-gutter";
import { langText } from "../i18n/language";
import { marksOfDocument } from "../outline/document-marks-list";
import { navigateToHeadingLine, outlineHeadings } from "../outline/outline";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";
import { closePopMenus } from "../ui/pop-menu";
import { groupLines, notesOfSections } from "./document-margin-model";
import { view } from "./editor-view";

/** The setting kept the name it had when this was a small picture of the text. */
const KEY = "typenova.minimap";
const MIN_PAGE_WIDTH = 320, MAX_LINES = 400, DRAG_PX = 4;

let shown = readPreferenceFlag(KEY, true);
let host: HTMLElement | null = null;
let strip: HTMLButtonElement, marks: HTMLElement, viewport: HTMLElement, list: HTMLElement;
let frame = 0;

export const marginShown = (): boolean => shown;
export function setMarginShown(on: boolean): void {
  shown = on;
  writePreferenceFlag(KEY, on);
  updateMargin();
}

/** The margin belongs to the editor of a single group: there is none while there are several. */
export function setMarginHost(next: HTMLElement | null): void {
  if (!strip || next === host) return;
  host = next;
  if (host) host.append(strip); else strip.remove();
  updateMargin();
}

export function updateMargin(): void {
  if (!strip) return;
  strip.hidden = !shown || !host || host.clientWidth < MIN_PAGE_WIDTH || view.state.doc.lines < 2;
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
}

/** Where a line stands in the whole text, 0 (its beginning) to 1 (its end). */
function share(line: number): number {
  const doc = view.state.doc;
  const block = view.lineBlockAt(doc.line(Math.max(1, Math.min(line, doc.lines))).from);
  return block.top / Math.max(1, view.contentHeight, view.scrollDOM.clientHeight);
}

const percent = (value: number): string => `${(Math.max(0, Math.min(1, value)) * 100).toFixed(3)}%`;

function line(className: string, from: number, to?: number): HTMLElement {
  const node = document.createElement("span");
  node.className = className;
  node.style.top = percent(from);
  if (to !== undefined) node.style.height = percent(Math.max(0, to - from));
  return node;
}

/** The heading the caret is under. */
function currentHeading(): number {
  const at = view.state.doc.lineAt(view.state.selection.main.head).number;
  return outlineHeadings.reduce((found, heading, index) => (heading.line <= at ? index : found), -1);
}

function draw(): void {
  if (strip.hidden) return;
  const nodes = groupLines(changedLinesIn(view)).slice(0, MAX_LINES).map(range => line("margin-change", share(range.from), share(range.to + 1)));
  const here = currentHeading();
  outlineHeadings.slice(0, MAX_LINES).forEach((heading, index) => {
    const node = line(`margin-heading${index === here ? " is-here" : ""}`, share(heading.line));
    node.dataset.level = String(Math.min(heading.level, 3));
    nodes.push(node);
  });
  for (const mark of marksOfDocument().filter(item => item.kind === "bookmark")) nodes.push(line("margin-bookmark", share(mark.line)));
  marks.replaceChildren(...nodes);
  updateMarginViewport();
}

/** The part of the document that is on screen. */
export function updateMarginViewport(): void {
  if (!strip || strip.hidden) return;
  const { scrollTop, clientHeight, scrollHeight } = view.scrollDOM;
  viewport.hidden = scrollHeight <= clientHeight + 1;
  viewport.style.top = percent(scrollTop / scrollHeight);
  viewport.style.height = percent(clientHeight / scrollHeight);
}

// ---- The named list

interface Place { name: string; level: number; line: number; note: string; here: boolean }

function places(): Place[] {
  const changes = changedLinesIn(view), found = marksOfDocument();
  if (!outlineHeadings.length) {
    return [
      ...found.map(mark => ({ name: mark.title, level: 1, line: mark.line, note: langText("zakładka", "bookmark"), here: false })),
      ...groupLines(changes).map(range => ({ name: langText(`Wiersz ${range.from}`, `Line ${range.from}`), level: 1, line: range.from, note: langText("zmienione", "changed"), here: false })),
    ].sort((a, b) => a.line - b.line);
  }
  const here = currentHeading();
  const notes = notesOfSections(outlineHeadings.map(heading => heading.line), changes.map(change => change.line), found.filter(mark => mark.kind === "bookmark").map(mark => mark.line));
  return outlineHeadings.map((heading, index) => ({
    name: heading.text, level: heading.level, line: heading.line, here: index === here,
    note: [notes[index].bookmark ? langText("zakładka", "bookmark") : "", notes[index].changed ? langText("zmienione", "changed") : ""].filter(Boolean).join(", "),
  }));
}

function placeRow(place: Place): HTMLElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "side-row";
  button.setAttribute("role", "menuitem");
  button.style.setProperty("--depth", String(Math.min(place.level, 4) - 1));
  if (place.here) button.setAttribute("aria-current", "true");
  const name = document.createElement("span"), note = document.createElement("small");
  name.textContent = place.name;
  note.textContent = place.note;
  button.append(name, note);
  button.addEventListener("click", () => { closeList(); navigateToHeadingLine(place.line); });
  return button;
}

function closeList(): void {
  list.hidden = true;
  strip.setAttribute("aria-expanded", "false");
}

function openList(clientY: number): void {
  closePopMenus();
  const items = places().map(placeRow);
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = langText("Ten dokument nie ma jeszcze nagłówków ani zakładek.", "This document has no headings or bookmarks yet.");
    items.push(empty);
  }
  list.replaceChildren(...items);
  list.hidden = false;
  strip.setAttribute("aria-expanded", "true");
  const box = strip.getBoundingClientRect(), { width, height } = list.getBoundingClientRect();
  list.style.left = `${Math.round(box.left - width - 6)}px`;
  list.style.top = `${Math.round(Math.max(box.top + 8, Math.min(clientY - height / 3, box.bottom - height - 8)))}px`;
  (list.querySelector<HTMLElement>("[aria-current]") ?? list.querySelector("button"))?.focus({ preventScroll: true });
}

function labels(): void {
  const label = langText("Margines dokumentu: nagłówki, zakładki i zmiany", "Margin of the document: headings, bookmarks and changes");
  strip.dataset.tooltip = label;
  strip.setAttribute("aria-label", label);
  list.setAttribute("aria-label", langText("Miejsca w dokumencie", "Places in the document"));
}

function installPointer(): void {
  let start: number | null = null, dragged = false;
  const scrollTo = (clientY: number): void => {
    const box = strip.getBoundingClientRect(), scroll = view.scrollDOM;
    scroll.scrollTop = (clientY - box.top) / Math.max(1, box.height) * scroll.scrollHeight - scroll.clientHeight / 2;
  };
  strip.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    start = event.clientY; dragged = false;
    strip.setPointerCapture(event.pointerId);
  });
  strip.addEventListener("pointermove", event => {
    if (start === null || (!dragged && Math.abs(event.clientY - start) < DRAG_PX)) return;
    dragged = true;
    scrollTo(event.clientY);
  });
  for (const name of ["pointerup", "pointercancel"]) strip.addEventListener(name, () => { start = null; });
  strip.addEventListener("click", event => {
    if (dragged) { dragged = false; return; }
    const keyboard = event.detail === 0, box = strip.getBoundingClientRect();
    if (list.hidden) openList(keyboard ? box.top + box.height / 2 : event.clientY); else closeList();
  });
  strip.addEventListener("wheel", event => { view.scrollDOM.scrollTop += event.deltaY; }, { passive: true });
}

function installList(): void {
  document.addEventListener("pointerdown", event => { if (!list.hidden && event.target instanceof Node && !list.contains(event.target) && !strip.contains(event.target)) closeList(); }, true);
  window.addEventListener("resize", closeList);
  list.addEventListener("keydown", event => {
    const items = Array.from(list.querySelectorAll<HTMLElement>("button")), at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeList(); strip.focus(); }
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus(); }
    else if (event.key === "Tab") closeList();
  });
}

export function initDocumentMargin(): void {
  strip = document.createElement("button");
  strip.type = "button";
  strip.id = "documentMargin";
  strip.className = "document-margin";
  strip.setAttribute("aria-haspopup", "menu");
  strip.setAttribute("aria-expanded", "false");
  viewport = document.createElement("span");
  viewport.className = "margin-viewport";
  marks = document.createElement("span");
  marks.className = "margin-marks";
  strip.append(viewport, marks);
  list = document.createElement("div");
  list.id = "documentMarginList";
  list.className = "pop-menu margin-list";
  list.setAttribute("role", "menu");
  list.hidden = true;
  document.body.append(list);
  installPointer();
  installList();
  labels();
  new ResizeObserver(updateMargin).observe($("editorPane"));
  for (const name of ["typenova:document-shown", "typenova:outline-built", "typenova:git-markers"]) document.addEventListener(name, updateMargin);
  document.addEventListener("typenova:language-changed", labels);
  setMarginHost($("editor"));
}
