/** Searching the text being read (the mode "Read", as a page or a book): the matches are marked, counted, and walked; the book turns to the page of each. */
import { langText } from "../i18n/language";
import { el, iconButton } from "../ui/element";
import { matchesIn } from "./book-model";
import { readingContent, showPlace } from "./reading-view";

let bar: HTMLElement | null = null;
let field: HTMLInputElement | null = null;
let count: HTMLElement | null = null;
let marks: HTMLElement[] = [];
let at = -1;

export const readingFindOpen = (): boolean => !!bar && !bar.hidden;

function unmark(): void {
  for (const mark of marks) { const parent = mark.parentNode; if (!parent) continue; parent.replaceChild(document.createTextNode(mark.textContent ?? ""), mark); parent.normalize(); }
  marks = []; at = -1;
}

/** Marks every match of the words in the text (within one run of text: a word split by formatting is not found). */
function mark(query: string): void {
  unmark();
  const content = readingContent();
  if (!content || !query.trim()) return;
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, { acceptNode: node => (node.parentElement?.closest("script, style, .book-face") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
  const length = query.trim().length;
  for (const node of nodes) {
    const starts = matchesIn(node.data, query);
    // From the end, so that the earlier places stay where they are.
    for (const start of starts.reverse()) {
      const hit = node.splitText(start);
      hit.splitText(length);
      const element = el("mark", "reading-hit");
      hit.parentNode!.replaceChild(element, hit);
      element.append(hit);
      marks.push(element);
    }
  }
  marks.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

function show(index: number): void {
  if (!marks.length) { at = -1; tell(); return; }
  marks[at]?.classList.remove("is-current");
  at = (index + marks.length) % marks.length;
  marks[at].classList.add("is-current");
  showPlace(marks[at]);
  tell();
}

function tell(): void {
  if (!count || !field) return;
  count.textContent = !field.value.trim() ? "" : marks.length ? `${at + 1}/${marks.length}` : langText("brak", "none");
  field.classList.toggle("is-empty", !!field.value.trim() && !marks.length);
}

/** The text was drawn again: the same words are marked in it. */
export function refreshReadingFind(): void {
  if (!field) return;
  mark(field.value);
  show(0);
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
  field.addEventListener("input", () => { window.clearTimeout(typing); typing = window.setTimeout(refreshReadingFind, 120); });
  field.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === "F3") { event.preventDefault(); show(at + (event.shiftKey ? -1 : 1)); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeReadingFind(); root.focus({ preventScroll: true }); }
  });
  bar.append(field, count, iconButton("chevronUp", "", () => show(at - 1), "icon-button reading-find-back"), iconButton("chevronDown", "", () => show(at + 1), "icon-button reading-find-next"), iconButton("close", "", () => { closeReadingFind(); root.focus({ preventScroll: true }); }, "icon-button reading-find-close"));
  root.append(bar);
  label();
  document.addEventListener("typenova:language-changed", label);
}
