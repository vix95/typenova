/**
 * Searching the text being read (the mode "Read", as a page or a book). The matches are found in the source (instant and exact on a text of
 * megabytes, and counted whole although only a part is drawn); going to one shows its place (the page scrolls there, the book lays out the
 * part of the text that holds it) and marks the words where they are drawn.
 */
import { preview } from "../app/workspace-dom";
import { view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { blockElements, previewState } from "../preview/preview-state";
import { el, iconButton } from "../ui/element";
import { matchesIn } from "./book-model";
import { bookShowsLine, readingContent, readingLayout, showPlace } from "./reading-view";

let bar: HTMLElement | null = null;
let field: HTMLInputElement | null = null;
let count: HTMLElement | null = null;
/** The matches: their line in the source (from 0) and which match they are on that line. */
let found: { line: number; nth: number }[] = [];
let at = -1;
let marks: HTMLElement[] = [];

export const readingFindOpen = (): boolean => !!bar && !bar.hidden;

function unmark(): void {
  for (const mark of marks) { const parent = mark.parentNode; if (!parent) continue; parent.replaceChild(document.createTextNode(mark.textContent ?? ""), mark); parent.normalize(); }
  marks = [];
}

/** Marks every match of the words drawn inside `host` (within one run of text: a word split by formatting is not found). */
function markIn(host: HTMLElement, query: string): HTMLElement[] {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, { acceptNode: node => (node.parentElement?.closest("script, style, .book-face, mark.reading-hit") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  const length = query.trim().length, made: HTMLElement[] = [];
  for (const node of nodes) {
    for (const start of matchesIn(node.data, query).reverse()) {
      const hit = node.splitText(start);
      hit.splitText(length);
      const element = el("mark", "reading-hit");
      hit.parentNode!.replaceChild(element, hit);
      element.append(hit);
      made.push(element);
    }
  }
  return made.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

/** Finds the words in the source: one pass over its lines. */
function search(query: string): void {
  found = [];
  if (!query.trim()) return;
  const lines = view.state.doc.toString().split(/\r?\n/);
  for (let line = 0; line < lines.length; line++) matchesIn(lines[line], query).forEach((_, nth) => found.push({ line, nth }));
}

/** The index of the block of the page (the preview) a source line (from 0) is drawn in. */
function pageBlockIndex(line: number): number {
  const blocks = previewState.previewBlocks;
  let lo = 0, hi = blocks.length - 1, index = 0;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (blocks[mid].startLine <= line + 1) { index = mid; lo = mid + 1; } else hi = mid - 1; }
  return index;
}

/** Marks the match where it is drawn now, and brings it into view. */
function markShown(query: string, match: { line: number; nth: number }, tries = 10): void {
  unmark();
  if (readingLayout() === "book") {
    const content = readingContent();
    if (!content) return;
    marks = markIn(content, query);
    // The matches of the source before the window's first line are not drawn in it.
    const first = Number(content.dataset.firstLine ?? 0);
    const before = found.filter(item => item.line < first).length;
    const current = marks[Math.min(marks.length - 1, Math.max(0, found.indexOf(match) - before))];
    current?.classList.add("is-current");
    if (current) showPlace(current);
    return;
  }
  const index = pageBlockIndex(match.line), key = previewState.previewBlocks[index]?.key;
  const block = key ? blockElements.get(key) : undefined;
  // The preview draws the block a moment after it scrolled there.
  if (!block) { if (tries > 0) requestAnimationFrame(() => markShown(query, match, tries - 1)); return; }
  marks = markIn(block, query);
  const before = found.filter(item => item.line < match.line && pageBlockIndex(item.line) === index).length;
  const current = marks[Math.min(marks.length - 1, before + match.nth)];
  current?.classList.add("is-current");
  current?.scrollIntoView({ block: "center" });
}

function show(index: number): void {
  if (!found.length || !field) { at = -1; tell(); unmark(); return; }
  at = (index + found.length) % found.length;
  const match = found[at], query = field.value;
  if (readingLayout() === "book") { bookShowsLine(match.line); requestAnimationFrame(() => markShown(query, match)); }
  else {
    preview.scrollTop = Math.max(0, (previewState.blockOffsets[pageBlockIndex(match.line)] ?? 0) - 40);
    requestAnimationFrame(() => requestAnimationFrame(() => markShown(query, match)));
  }
  tell();
}

function tell(): void {
  if (!count || !field) return;
  count.textContent = !field.value.trim() ? "" : found.length ? `${at + 1}/${found.length}` : langText("brak", "none");
  field.classList.toggle("is-empty", !!field.value.trim() && !found.length);
}

/** The text changed or was laid out again: the same words are found again. */
export function refreshReadingFind(): void {
  if (!field) return;
  search(field.value);
  if (found.length) show(0); else { unmark(); at = -1; tell(); }
}

export function openReadingFind(): void {
  if (!bar || !field) return;
  bar.hidden = false;
  field.focus();
  field.select();
  if (field.value) refreshReadingFind();
}

export function closeReadingFind(): void {
  if (!bar) return;
  unmark();
  found = []; at = -1;
  bar.hidden = true;
  tell();
}

function label(): void {
  if (!bar || !field) return;
  const text = langText("Szukaj w czytanym tekście", "Search the text being read");
  field.placeholder = langText("Szukaj…", "Search…");
  field.setAttribute("aria-label", text);
  bar.setAttribute("aria-label", text);
  for (const [selector, words] of [[".reading-find-back", langText("Poprzednie (Shift+Enter)", "Previous (Shift+Enter)")], [".reading-find-next", langText("Następne (Enter)", "Next (Enter)")], [".reading-find-close", langText("Zamknij wyszukiwanie (Esc)", "Close the search (Esc)")]] as const) {
    const button = bar.querySelector<HTMLElement>(selector)!;
    button.dataset.tooltip = words;
    button.setAttribute("aria-label", words);
  }
}

export function installReadingFind(root: HTMLElement): void {
  bar = el("div", "reading-find");
  bar.hidden = true;
  bar.setAttribute("role", "search");
  field = el("input");
  field.type = "text";
  field.spellcheck = false;
  count = el("span", "reading-find-count");
  count.setAttribute("aria-live", "polite");
  let typing = 0;
  field.addEventListener("input", () => { window.clearTimeout(typing); typing = window.setTimeout(refreshReadingFind, 160); });
  field.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === "F3") { event.preventDefault(); show(at + (event.shiftKey ? -1 : 1)); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeReadingFind(); root.focus({ preventScroll: true }); }
  });
  bar.append(field, count, iconButton("chevronUp", "", () => show(at - 1), "icon-button reading-find-back"), iconButton("chevronDown", "", () => show(at + 1), "icon-button reading-find-next"), iconButton("close", "", () => { closeReadingFind(); root.focus({ preventScroll: true }); }, "icon-button reading-find-close"));
  root.append(bar);
  label();
  document.addEventListener("typenova:language-changed", label);
}
