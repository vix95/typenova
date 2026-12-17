/**
 * Reading a Markdown document (the mode "Read"), as a page to scroll or as a book of two pages side by side, numbered, turned with a leaf.
 * Both stay fast on a text of many megabytes: the page is the preview itself, which draws only what is on screen; the book lays out only a
 * window of the text (a few dozen pages) and moves it on when the reader turns past it. The page numbers are exact within the window and the
 * number of all pages is reckoned from how much text the laid-out pages hold.
 */
import { $ } from "../app/dom";
import { readsOnly } from "../app/view-mode";
import { documentState } from "../documents/document-state";
import { view } from "../editor/editor-view";
import { isMarkdownPath } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { decorateCodeBlocks, resolveLocalImages } from "../preview/code-blocks";
import { observeMermaid, renderMermaidBlock } from "../preview/mermaid";
import { resolveNoteEmbeds } from "../preview/note-embeds";
import { ensurePreviewFallbackRenderer } from "../preview/preview-fallback";
import { previewRequest } from "../preview/preview-request";
import { observeCharts } from "../data/chart-embed";
import { el, iconButton } from "../ui/element";
import { blockAtLine, blocksOf, bookSize, clampSpread, pageCount, pagesBefore, spreadCount, spreadNumbers, spreadOffset, type BookSize, type TextBlock } from "./book-model";
import { closeReadingFind, installReadingFind, openReadingFind, readingFindOpen, refreshReadingFind } from "./reading-find";

const LAYOUT_KEY = "typenova.reading.layout";
/** "on" or "off" once the person chose; until then the leaf turns unless the system asks for less motion. */
const TURN_KEY = "typenova.reading.turn";
const TURN_MS = 650;
/** The space between the sheet of the book and the edges of the pane. */
const BOOK_MARGIN = 24;
type Layout = "page" | "book";

/** Characters of the source a window of the book holds: some dozens of pages, laid out in a moment however long the text is. */
const WINDOW_CHARS = 30_000;

const state = {
  layout: (localStorage.getItem(LAYOUT_KEY) === "book" ? "book" : "page") as Layout,
  drawn: { text: null as unknown, path: "" },
  /** The source in lines and blocks, with where each block starts in characters (for the guess of pages). */
  lines: [] as string[],
  blocks: [] as TextBlock[],
  charsAt: [] as number[],
  /** The blocks laid out now in the book: from `start` up to (not with) `end`. */
  window: { start: 0, end: 0 },
  /** Pages before the window (exact after turning through the book, guessed after a jump) and how much text a page holds. */
  pagesBefore: 0,
  charsPerPage: 0,
  /** The windows laid out so far (by their first block): how much text and how many pages; their sum makes the guess steady. */
  measured: new Map<number, { chars: number; pages: number }>(),
  spread: 0,
  pages: 1,
  size: null as BookSize | null,
  turning: false,
};

let root: HTMLElement | null = null;
const part = <T extends HTMLElement>(selector: string): T => root!.querySelector<T>(selector)!;

/** The text of the document as it is read; its marks of a search live in it too. */
export const readingContent = (): HTMLElement | null => root?.querySelector<HTMLElement>(".reading-content") ?? null;
export const readingLayout = (): Layout => state.layout;
export const readingShown = (): boolean => !!root && !root.hidden;

function build(): HTMLElement {
  const view_ = el("div", "reading-view");
  view_.id = "readingView";
  view_.hidden = true;
  view_.tabIndex = -1;
  view_.setAttribute("role", "document");
  const bar = el("div", "reading-bar"), switcher = el("div", "mode-switch reading-layouts");
  switcher.setAttribute("role", "group");
  for (const [layout, icon] of [["page", "note"], ["book", "layers"]] as const) {
    const button = el("button", "reading-layout");
    button.type = "button";
    button.dataset.layout = layout;
    button.addEventListener("click", () => setLayout(layout));
    button.insertAdjacentHTML("afterbegin", ICON[icon]);
    button.append(el("span"));
    switcher.append(button);
  }
  const nav = el("div", "book-nav");
  const animate = el("button", "icon-button book-animate");
  animate.type = "button";
  animate.insertAdjacentHTML("afterbegin", ICON.turn);
  animate.addEventListener("click", () => { try { localStorage.setItem(TURN_KEY, turnsAnimated() ? "off" : "on"); } catch { /* not remembered */ } label(); });
  nav.append(animate, iconButton("chevronLeft", "", () => void turn(-1), "icon-button book-back"), el("span", "book-where"), iconButton("chevronRight", "", () => void turn(1), "icon-button book-next"));
  bar.append(switcher, nav, iconButton("search", "", () => openFind(), "icon-button reading-search"));
  const content = el("article", "reading-content markdown-body");
  const book = el("div", "reading-book"), sheet = el("div", "book-sheet"), window_ = el("div", "book-window");
  window_.append(content);
  sheet.append(window_, el("span", "book-number book-number-left"), el("span", "book-number book-number-right"));
  sheet.addEventListener("click", event => { if (state.layout !== "book" || (event.target as HTMLElement).closest("a, button, input")) return; const box = sheet.getBoundingClientRect(); void turn(event.clientX > box.left + box.width / 2 ? 1 : -1); });
  book.append(sheet);
  view_.append(bar, book);
  view_.addEventListener("keydown", onKey);
  view_.addEventListener("wheel", onWheel, { passive: false });
  return view_;
}

const ICON = {
  note: '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 2.5h9v11h-9z"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/></svg>',
  turn: '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h5v10h-5z"/><path d="M8.5 13.5c2-.6 3.8-2.4 4.6-5.2.3-1.1.4-2.3.4-3.3-1.7.2-3.6.9-5 2.4"/></svg>',
  layers: '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 4c-1.6-1-3.6-1.5-6-1.5v10c2.4 0 4.4.5 6 1.5 1.6-1 3.6-1.5 6-1.5v-10c-2.4 0-4.4.5-6 1.5z"/><path d="M8 4v10"/></svg>',
};

function label(): void {
  if (!root) return;
  for (const button of root.querySelectorAll<HTMLButtonElement>(".reading-layout")) {
    const book = button.dataset.layout === "book";
    button.querySelector("span")!.textContent = book ? langText("Książka", "Book") : langText("Strona", "Page");
    button.dataset.tooltip = book ? langText("Dwie strony obok siebie, przewracane jak w książce", "Two pages side by side, turned as in a book") : langText("Jedna strona, przewijana", "One page, scrolled");
    button.setAttribute("aria-pressed", String(state.layout === button.dataset.layout));
  }
  root.querySelector(".reading-layouts")?.setAttribute("aria-label", langText("Układ czytania", "Reading layout"));
  const back = part<HTMLButtonElement>(".book-back"), next = part<HTMLButtonElement>(".book-next"), search = part<HTMLButtonElement>(".reading-search");
  for (const [button, text] of [[back, langText("Poprzednie strony (strzałka w lewo)", "Previous pages (left arrow)")], [next, langText("Następne strony (strzałka w prawo)", "Next pages (right arrow)")], [search, langText("Szukaj w tekście (Ctrl+F)", "Search the text (Ctrl+F)")]] as const) { button.dataset.tooltip = text; button.setAttribute("aria-label", text); }
  const animate = part<HTMLButtonElement>(".book-animate"), words = langText("Animacja przewracania kartek", "Pages turn with a leaf");
  animate.setAttribute("aria-pressed", String(turnsAnimated()));
  animate.setAttribute("aria-label", words);
  animate.dataset.tooltip = turnsAnimated() ? langText("Animacja przewracania kartek: włączona", "Pages turn with a leaf: on") : langText("Animacja przewracania kartek: wyłączona", "Pages turn with a leaf: off");
  root.setAttribute("aria-label", state.layout === "book" ? langText("Dokument jako książka", "The document as a book") : langText("Dokument do czytania", "The document to read"));
  drawNumbers();
}

// ---- The text

/** Cuts a changed text into lines and blocks (one quick pass); the book is laid out again from the same place. */
function draw(force = false): void {
  const text = view.state.doc, path = documentState.currentPath ?? "";
  if (!force && state.drawn.text === text && state.drawn.path === path) return;
  const samePath = state.drawn.path === path;
  state.drawn = { text, path };
  const source = text.toString();
  state.lines = source.split(/\r?\n/);
  state.blocks = blocksOf(source);
  state.charsAt = [];
  let chars = 0, line = 0;
  for (const block of state.blocks) { while (line < block.start) chars += state.lines[line++].length + 1; state.charsAt.push(chars); }
  state.charsAt.push(source.length);
  state.measured.clear();
  if (state.layout === "book" && root && !root.hidden) { const keep = samePath ? state.window.start : 0; requestAnimationFrame(() => openWindowAt(Math.min(keep, Math.max(0, state.blocks.length - 1)))); }
  if (readingFindOpen()) refreshReadingFind();
}

/** The source of blocks from..to as one text, rendered and made ready (pictures, code, diagrams). */
function renderBlocks(from: number, to: number): void {
  const content = readingContent()!, path = state.drawn.path;
  const first = state.blocks[from], last = state.blocks[Math.max(from, to - 1)];
  const source = first && last ? state.lines.slice(first.start, last.end).join("\n") : "";
  content.style.transform = "";
  content.innerHTML = ensurePreviewFallbackRenderer().render(previewRequest(source).text);
  content.dataset.firstLine = String(first?.start ?? 0);
  resolveLocalImages(content, path || null);
  void resolveNoteEmbeds(content, path || null);
  decorateCodeBlocks(content);
  observeMermaid(content);
  observeCharts(content);
  for (const pre of Array.from(content.querySelectorAll<HTMLElement>("pre"))) if (pre.querySelector("code.language-mermaid")) void renderMermaidBlock(pre);
  // Pictures change the length of the text when they come.
  for (const image of Array.from(content.querySelectorAll("img"))) if (!image.complete) image.addEventListener("load", () => layoutBook(), { once: true });
}

/** The end of a window that starts at a block: blocks up to about WINDOW_CHARS of source. */
function windowEnd(start: number): number {
  let end = start + 1;
  while (end < state.blocks.length && state.charsAt[end] - state.charsAt[start] < WINDOW_CHARS) end++;
  return Math.min(end, state.blocks.length);
}

/** The start of a window that ends at a block (for turning back past the start of the window). */
function windowStart(end: number): number {
  let start = Math.max(0, end - 1);
  while (start > 0 && state.charsAt[end] - state.charsAt[start - 1] < WINDOW_CHARS) start--;
  return start;
}

/** Lays out the window from block `start` and shows its first spread (or the last, `atEnd`); `pagesBefore` when it is known exactly. */
function openWindowAt(start: number, atEnd = false, pagesBefore_: number | null = null, end = windowEnd(start)): void {
  if (!state.blocks.length) { readingContent()!.replaceChildren(); state.window = { start: 0, end: 0 }; state.pages = 1; state.spread = 0; drawNumbers(); return; }
  state.window = { start, end };
  renderBlocks(start, end);
  measure();
  state.pagesBefore = pagesBefore_ ?? pagesBefore(state.charsAt[start], state.charsPerPage);
  state.spread = atEnd ? spreadCount(state.pages) - 1 : 0;
  place();
}

// ---- The book

/** Sizes the pages for the pane and counts the pages of the window; how much text a page holds is learnt from it. */
function measure(): void {
  if (!root) return;
  const book = part<HTMLElement>(".reading-book"), content = readingContent()!;
  const area = book.getBoundingClientRect();
  // The sheet keeps a margin from the edges of the pane on every side.
  const size = bookSize(area.width - 2 * BOOK_MARGIN, area.height - 2 * BOOK_MARGIN);
  if (state.size && (state.size.pageWidth !== size.pageWidth || state.size.pageHeight !== size.pageHeight)) state.measured.clear();
  state.size = size;
  root.style.setProperty("--book-page-width", `${size.pageWidth}px`);
  root.style.setProperty("--book-page-height", `${size.pageHeight}px`);
  root.style.setProperty("--book-gap", `${size.gap}px`);
  content.style.transform = "";
  state.pages = pageCount(content.scrollWidth, size);
  const chars = state.charsAt[state.window.end] - state.charsAt[state.window.start];
  // A window that ends the text may have a half-empty last page; the others are full, and all of them together give the guess.
  if (state.pages > 1 && state.window.end < state.blocks.length) state.measured.set(state.window.start, { chars, pages: state.pages });
  let allChars = 0, allPages = 0;
  for (const window of state.measured.values()) { allChars += window.chars; allPages += window.pages; }
  state.charsPerPage = allPages ? allChars / allPages : Math.max(1, chars / Math.max(1, state.pages));
}

/** The pane changed its size (or pictures came): the same window laid out again, at the spread that holds what was read. */
function layoutBook(): void {
  if (!root || state.layout !== "book" || root.hidden) return;
  const before = state.pages, spread = state.spread;
  measure();
  state.spread = clampSpread(before > 1 ? Math.round((spread * 2) / Math.max(1, before - 1) * (state.pages - 1) / 2) : 0, state.pages);
  place();
}

function place(): void {
  if (!state.size) return;
  readingContent()!.style.transform = `translateX(${-spreadOffset(state.spread, state.size)}px)`;
  drawNumbers();
}

function drawNumbers(): void {
  if (!root) return;
  const local = spreadNumbers(state.spread, state.pages), base = state.pagesBefore;
  const left = local.left + base, right = local.right === null ? null : local.right + base;
  const last = state.window.end >= state.blocks.length;
  const after = last ? 0 : pagesBefore(state.charsAt[state.blocks.length] - state.charsAt[state.window.end], state.charsPerPage);
  const total = base + state.pages + after;
  // Exact when the window reaches both ends of the text; otherwise reckoned, and shown so.
  const exact = state.window.start === 0 && last;
  part(".book-number-left").textContent = String(left);
  part(".book-number-right").textContent = right === null ? "" : String(right);
  const where = part(".book-where");
  where.textContent = langText(`${right ? `${left}–${right}` : left} z ${exact ? "" : "~"}${total}`, `${right ? `${left}–${right}` : left} of ${exact ? "" : "~"}${total}`);
  where.setAttribute("aria-live", "polite");
  part<HTMLButtonElement>(".book-back").disabled = state.spread <= 0 && state.window.start === 0;
  part<HTMLButtonElement>(".book-next").disabled = state.spread >= spreadCount(state.pages) - 1 && last;
}

/**
 * One page of the book drawn on its own, for the leaf that turns. Only the blocks of the text that reach that page are copied (not the whole
 * book): from the last block that starts before the page to the last one that starts on it, laid out in the same columns from the same height,
 * so they break into pages exactly as in the book.
 */
function pageFace(page: number, side: "front" | "back"): HTMLElement {
  const face = el("div", `book-face book-face-${side}`), clip = el("div", "book-face-clip");
  face.append(clip);
  if (page >= state.pages || !state.size) { face.classList.add("is-blank"); return face; }
  const stride = state.size.pageWidth + state.size.gap;
  const blocks = Array.from(readingContent()!.children) as HTMLElement[];
  const pageOf = (block: HTMLElement): number => Math.floor((block.offsetLeft + state.size!.gap / 2) / stride);
  let start = 0;
  for (let index = 0; index < blocks.length && pageOf(blocks[index]) < page; index++) start = index;
  let end = start;
  while (end < blocks.length && pageOf(blocks[end]) <= page) end++;
  const first = blocks[start];
  const copy = el("div", "reading-content markdown-body book-face-text");
  if (first) {
    const spacer = el("div", "book-face-spacer");
    spacer.style.height = `${Math.max(0, first.offsetTop - parseFloat(getComputedStyle(first).marginTop || "0"))}px`;
    copy.append(spacer, ...blocks.slice(start, Math.max(end, start + 1)).map(block => block.cloneNode(true)));
    copy.style.transform = `translateX(${-(page - pageOf(first)) * stride}px)`;
  }
  clip.append(copy);
  return face;
}

const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The leaf turns when the person turned it on; without a choice, unless the system asks for less motion. */
function turnsAnimated(): boolean {
  let chosen: string | null = null;
  try { chosen = localStorage.getItem(TURN_KEY); } catch { /* not stored */ }
  return chosen === "on" || (chosen !== "off" && !reducedMotion());
}

/** Turns to the next (1) or the previous (-1) spread; the leaf turns over unless the system asks for less motion. */
export async function turn(step: 1 | -1): Promise<void> {
  if (state.layout !== "book" || state.turning || !state.size) return;
  const to = clampSpread(state.spread + step, state.pages);
  if (to !== state.spread) { await showSpread(to); return; }
  // Past the window: the next (or the previous) part of the text is laid out, and the page numbers go on from these.
  if (step > 0 && state.window.end < state.blocks.length) openWindowAt(state.window.end, false, state.pagesBefore + state.pages);
  else if (step < 0 && state.window.start > 0) {
    const end = state.window.start, start = windowStart(end), base = state.pagesBefore;
    openWindowAt(start, true, null, end);
    state.pagesBefore = Math.max(0, base - state.pages);
    place();
  }
}

async function showSpread(to: number): Promise<void> {
  const from = state.spread, sheet = part<HTMLElement>(".book-sheet");
  if (!turnsAnimated() || Math.abs(to - from) !== 1) { state.spread = to; place(); return; }
  state.turning = true;
  const forward = to > from;
  // What stays still while the leaf turns: the page on the other side, as it was.
  const still = pageFace(forward ? from * 2 : from * 2 + 1, "front");
  still.classList.add("book-still", forward ? "is-left" : "is-right");
  const leaf = el("div", `book-leaf ${forward ? "is-right" : "is-left"}`);
  leaf.append(pageFace(forward ? from * 2 + 1 : from * 2, "front"), pageFace(forward ? to * 2 : to * 2 + 1, "back"));
  state.spread = to;
  place();
  sheet.append(still, leaf);
  try {
    await leaf.animate([{ transform: "rotateY(0deg)" }, { transform: `rotateY(${forward ? -180 : 180}deg)` }], { duration: TURN_MS, easing: "cubic-bezier(.35, .1, .25, 1)" }).finished;
  } catch { /* stopped: the spread is shown anyway */ }
  still.remove(); leaf.remove();
  state.turning = false;
}

/** Shows the spread a marked place of the laid-out window is on. */
export function showPlace(element: HTMLElement): void {
  if (state.layout !== "book" || !state.size) { element.scrollIntoView({ block: "center" }); return; }
  const content = readingContent()!;
  const left = element.getBoundingClientRect().left - content.getBoundingClientRect().left;
  const page = Math.max(0, Math.floor((left + state.size.gap / 2) / (state.size.pageWidth + state.size.gap)));
  const to = clampSpread(Math.floor(page / 2), state.pages);
  if (to !== state.spread) { state.spread = to; place(); }
}

/** The book laid out so that a line of the source (0-based) is in its window; true when the window was changed. */
export function bookShowsLine(line: number): boolean {
  if (state.layout !== "book") return false;
  const block = blockAtLine(state.blocks, line);
  if (block >= state.window.start && block < state.window.end) return false;
  openWindowAt(block);
  return true;
}

// ---- Keys and the wheel

function onKey(event: KeyboardEvent): void {
  if ((event.target as HTMLElement).closest("input, textarea")) return;
  if (state.layout !== "book") return;
  const forward = ["ArrowRight", "PageDown", " "].includes(event.key) && !event.shiftKey;
  const back = ["ArrowLeft", "PageUp"].includes(event.key) || (event.key === " " && event.shiftKey);
  if (forward || back) { event.preventDefault(); void turn(forward ? 1 : -1); }
  else if (event.key === "Home") { event.preventDefault(); if (state.window.start > 0) openWindowAt(0, false, 0); else void showSpread(0); }
  else if (event.key === "End") { event.preventDefault(); if (state.window.end < state.blocks.length) openWindowAt(windowStart(state.blocks.length), true, null, state.blocks.length); else void showSpread(spreadCount(state.pages) - 1); }
}

let wheelAt = 0;
function onWheel(event: WheelEvent): void {
  if (state.layout !== "book" || Math.abs(event.deltaY) < 4) return;
  event.preventDefault();
  // One turn for one movement of the wheel, not one for each of its little steps.
  if (performance.now() - wheelAt < TURN_MS) return;
  wheelAt = performance.now();
  void turn(event.deltaY > 0 ? 1 : -1);
}

// ---- Showing it

export function setLayout(layout: Layout): void {
  if (!root) return;
  state.layout = layout;
  try { localStorage.setItem(LAYOUT_KEY, layout); } catch { /* not remembered */ }
  root.classList.toggle("is-book", layout === "book");
  $("previewPane").classList.toggle("reading-page", layout === "page");
  label();
  if (layout === "book") requestAnimationFrame(() => openWindowAt(state.window.start < state.blocks.length ? state.window.start : 0));
  else readingContent()!.replaceChildren();
  (layout === "book" ? root : $("preview")).focus({ preventScroll: true });
}

/** The mode "Read" of a Markdown document shows this view in the place of the preview; anything else keeps the preview. */
export function syncReading(): void {
  if (!root) { if (!readsOnly()) return; setUp(); }
  if (!root) return;
  const shown = readsOnly() && isMarkdownPath(documentState.currentPath || documentState.untitledLabel);
  const was = !root.hidden;
  root.hidden = !shown;
  document.body.classList.toggle("reading-view-shown", shown);
  $("previewPane").classList.toggle("reading-page", shown && state.layout === "page");
  if (!shown) { if (was) { closeReadingFind(); readingContent()?.replaceChildren(); } return; }
  draw();
  if (!was) setLayout(state.layout);
}

function openFind(): void { openReadingFind(); }

/** Made the first time a document is read. */
function setUp(): void {
  root = build();
  $("previewPane").append(root);
  root.classList.toggle("is-book", state.layout === "book");
  label();
  new ResizeObserver(() => layoutBook()).observe(part(".reading-book"));
  readingContent()!.replaceChildren();
  document.addEventListener("typenova:language-changed", label);
  installReadingFind(root);
}
