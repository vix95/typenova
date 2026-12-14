/** The margin of the document: a small map of the whole text at the right edge of the page. With room it shows the shape of the text, the names of the headings, bookmarks, highlights and changed fragments, and a click goes to the place; in a narrow pane it is a thin strip of marks, whose click opens the same places as a named list. Dragging moves through the document. */
import { $ } from "../app/dom";
import { changedLinesIn } from "../git-ui/git-gutter";
import { langText } from "../i18n/language";
import { LOOK_ATTRIBUTES } from "../layout/look";
import { marksOfDocument } from "../outline/document-marks-list";
import { navigateToHeadingLine, outlineHeadings } from "../outline/outline";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";
import { ICONS } from "../ui/icons";
import { closePopMenus } from "../ui/pop-menu";
import { groupLines, headingsWithRoom, inRanges, joinSpans, lastNotAfter, notesOfSections, type LineRange } from "./document-margin-model";
import { view } from "./editor-view";

/** The setting kept the name it had when this was a small picture of the text. */
const KEY = "typenova.minimap";
const MIN_PAGE_WIDTH = 320, DRAG_PX = 4;
/** In a document longer than this the map waits for a pause in the typing. */
const LONG_FROM = 20_000, LONG_PAUSE_MS = 250;
/** A pane this wide has room for the map with names beside the text. */
const WIDE_FROM = 820, NAME_HEIGHT = 15, MARK_ROOM = 5;
/** The shape of the text: a thin bar for every so many pixels, as long as the line there. */
const SHAPE_STEP = 3, SHAPE_LETTERS = 90, SHAPE_EDGE = 10;
/** In a long document a bar stands for hundreds of lines: it shows the mean of some of them, not one line picked by chance. */
const SHAPE_SAMPLES = 12;

let shown = readPreferenceFlag(KEY, true);
let host: HTMLElement | null = null;
let strip: HTMLButtonElement, shape: HTMLCanvasElement, marks: HTMLElement, viewport: HTMLElement, list: HTMLElement;
let frame = 0, pause = 0;
/** The heading drawn as the current one. */
let drawnHeading = -1;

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
  strip.classList.toggle("is-wide", !!host && host.clientWidth >= WIDE_FROM);
  window.clearTimeout(pause);
  if (view.state.doc.lines > LONG_FROM) pause = window.setTimeout(draw, LONG_PAUSE_MS);
  else if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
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
  return lastNotAfter(outlineHeadings, view.state.doc.lineAt(view.state.selection.main.head).number);
}

const isWide = (): boolean => strip.classList.contains("is-wide");

/** Draws the shape of the text: where it is dense, where it is empty, and where code stands. */
function drawShape(): void {
  const { clientWidth: width, clientHeight: height } = strip, ratio = window.devicePixelRatio || 1, context = shape.getContext("2d");
  shape.hidden = !isWide();
  if (!context || shape.hidden || !height) return;
  shape.width = Math.round(width * ratio);
  shape.height = Math.round(height * ratio);
  context.scale(ratio, ratio);
  const styles = getComputedStyle(strip), whole = Math.max(1, view.contentHeight, view.scrollDOM.clientHeight), doc = view.state.doc;
  const text = styles.getPropertyValue("--margin-text").trim(), code = styles.getPropertyValue("--margin-code").trim();
  const fences = codeLines();
  for (let top = 0; top < height; top += SHAPE_STEP) {
    let length = 0, indent = Infinity, inCode = 0, filled = 0;
    for (let sample = 0; sample < SHAPE_SAMPLES; sample++) {
      const at = (top + sample / SHAPE_SAMPLES * SHAPE_STEP) / height * whole;
      if (at > view.contentHeight) break;
      const block = view.lineBlockAtHeight(at), line = doc.lineAt(block.from), letters = line.text.trim().length;
      if (!letters) continue;
      // A wrapped paragraph is several rows on the page: all but the last one are full.
      const rows = Math.ceil(letters / SHAPE_LETTERS), row = Math.min(rows - 1, Math.floor((at - block.top) / Math.max(1, block.height) * rows));
      length += row < rows - 1 ? 1 : (letters - row * SHAPE_LETTERS) / SHAPE_LETTERS;
      indent = Math.min(indent, 24, (line.text.length - line.text.trimStart().length) * 2);
      filled++;
      if (inRanges(fences, line.number)) inCode++;
    }
    if (!filled) continue;
    context.fillStyle = inCode * 2 > filled ? code : text;
    context.fillRect(SHAPE_EDGE + indent, top, Math.max(4, (width - 2 * SHAPE_EDGE - indent) * length / SHAPE_SAMPLES), 1);
  }
  // The names stand on clear ground.
  for (const name of marks.querySelectorAll<HTMLElement>(".is-written")) context.clearRect(0, name.offsetTop, width, NAME_HEIGHT);
}

let codeOf: { doc: unknown; ranges: LineRange[] } = { doc: null, ranges: [] };

/** The lines of the code blocks, read once for a text. */
function codeLines(): LineRange[] {
  const { doc } = view.state;
  if (codeOf.doc === doc) return codeOf.ranges;
  const ranges: LineRange[] = [];
  let open = 0, mark = "", number = 0;
  for (const text of doc.iterLines()) {
    number++;
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(text)?.[1];
    if (!fence) continue;
    if (!open) { open = number; mark = fence; } else if (fence[0] === mark[0] && fence.length >= mark.length) { ranges.push({ from: open, to: number }); open = 0; }
  }
  codeOf = { doc, ranges };
  return ranges;
}

/** A place that can be pressed: it knows its line and tells its name. */
function place(node: HTMLElement, at: number, name: string): HTMLElement {
  node.dataset.line = String(at);
  node.dataset.tooltip = name;
  return node;
}

/** The map has the names that fit; the thin strip has a mark for the headings that do not touch. */
function headingNodes(): HTMLElement[] {
  const here = drawnHeading = currentHeading(), height = strip.clientHeight, wide = isWide();
  const headings = outlineHeadings.map((heading, index) => { const top = share(heading.line) * height; return { ...heading, top, here: index === here }; });
  const room = headingsWithRoom(headings, wide ? NAME_HEIGHT : MARK_ROOM, height);
  return headings.filter((_, index) => room[index]).map(heading => {
    const node = line(`margin-heading${heading.here ? " is-here" : ""}${wide ? " is-written" : ""}`, Math.min(heading.top, height - (wide ? NAME_HEIGHT : 2)) / Math.max(1, height));
    node.dataset.level = String(Math.min(heading.level, 3));
    if (wide) { const name = document.createElement("span"); name.textContent = heading.text; node.append(name); }
    return place(node, heading.line, heading.text);
  });
}

function changeNodes(): HTMLElement[] {
  const height = Math.max(1, strip.clientHeight);
  const changes = groupLines(changedLinesIn(view)).map(({ from, to }) => ({ from, to, top: share(from) * height, bottom: share(to + 1) * height }));
  return joinSpans(changes, 1).map(({ from, to, top, bottom }) => place(line("margin-change", top / height, bottom / height), from, to > from ? langText(`Zmienione wiersze ${from}–${to}`, `Changed lines ${from}–${to}`) : langText(`Zmieniony wiersz ${from}`, `Changed line ${from}`)));
}

function draw(): void {
  if (strip.hidden) return;
  const nodes = [...changeNodes(), ...headingNodes()];
  for (const mark of marksOfDocument()) {
    if (mark.kind === "highlight" && !isWide()) continue;
    const node = place(line(`margin-${mark.kind}${mark.color ? ` tn-hl-${mark.color}` : ""}`, share(mark.line)), mark.line, `${mark.kind === "bookmark" ? langText("Zakładka", "Bookmark") : langText("Wyróżnienie", "Highlight")}: ${mark.title}`);
    if (mark.kind === "bookmark") node.innerHTML = ICONS.bookmarkFilled;
    nodes.push(node);
  }
  marks.replaceChildren(...nodes);
  drawShape();
  updateMarginViewport();
}

/** The part of the document that is on screen. */
export function updateMarginViewport(): void {
  if (!strip || strip.hidden) return;
  if (currentHeading() !== drawnHeading) updateMargin();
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
  const label = langText("Mapa dokumentu: nagłówki, zakładki, wyróżnienia i zmiany", "Map of the document: headings, bookmarks, highlights and changes");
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
  });
  strip.addEventListener("pointermove", event => {
    if (start === null || (!dragged && Math.abs(event.clientY - start) < DRAG_PX)) return;
    // Only a drag takes the pointer: a press has to reach the place it was made on.
    if (!dragged) strip.setPointerCapture(event.pointerId);
    dragged = true;
    scrollTo(event.clientY);
  });
  for (const name of ["pointerup", "pointercancel"]) strip.addEventListener(name, () => { start = null; });
  strip.addEventListener("click", event => {
    if (dragged) { dragged = false; return; }
    const keyboard = event.detail === 0, box = strip.getBoundingClientRect();
    // On the map a press goes to the place itself. The thin strip has no names, so it shows them first; so does the keyboard, which cannot point.
    if (isWide() && !keyboard) {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-line]") : null;
      if (target) navigateToHeadingLine(Number(target.dataset.line)); else scrollTo(event.clientY);
      return;
    }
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
  shape = document.createElement("canvas");
  shape.className = "margin-shape";
  shape.setAttribute("aria-hidden", "true");
  viewport = document.createElement("span");
  viewport.className = "margin-viewport";
  marks = document.createElement("span");
  marks.className = "margin-marks";
  strip.append(shape, viewport, marks);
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
  document.addEventListener("typenova:language-changed", () => { labels(); updateMargin(); });
  // The shape is drawn with the colours of the look.
  new MutationObserver(updateMargin).observe(document.documentElement, { attributes: true, attributeFilter: LOOK_ATTRIBUTES });
  setMarginHost($("editor"));
}
