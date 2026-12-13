/** The formatting that appears by the selected text while writing: what is on is marked, and a second press takes it off. It never takes the focus from the text. */
import { writesIn } from "../app/view-mode";
import { aiEnabled } from "../ai/ai-enabled";
import { openAiEdit } from "../ai/edit-dialog";
import { documentState } from "../documents/document-state";
import { langText } from "../i18n/language";
import { ICONS } from "../ui/icons";
import { wrapSelection } from "./editing-commands";
import { registerViewSetup, view } from "./editor-view";
import { toggleHighlight } from "./highlights";
import { headingLevel, isListItem, markerAround, toggleList, toggleMarker, withHeading } from "./inline-format-model";

const SETTLE_MS = 140, GAP_PX = 8, EDGE_PX = 8, MAX_HEADING = 3;

interface Tool { name: string; face: string; keys?: string; isOn?: () => boolean; run: () => void; hidden?: () => boolean }

let bubble: HTMLElement;
let timer = 0;
let pressed = false;
let levels = false;

const selection = () => view.state.selection.main;
const around = (marker: string): boolean => { const { from, to } = selection(); return markerAround(view.state.doc.sliceString(0), from, to, marker) !== null; };

function mark(marker: string): void {
  const { from, to } = selection(), result = toggleMarker(view.state.doc.toString(), from, to, marker);
  view.dispatch({ changes: result.changes, selection: { anchor: result.from, head: result.to }, userEvent: "input.format" });
}

/** The lines the selection touches, changed as a whole and still selected. */
function changeLines(change: (lines: string[]) => string[]): void {
  const doc = view.state.doc, from = doc.lineAt(selection().from).from, to = doc.lineAt(selection().to).to;
  const insert = change(doc.sliceString(from, to).split("\n")).join("\n");
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from, head: from + insert.length }, userEvent: "input.format" });
}

const firstLine = (): string => view.state.doc.lineAt(selection().from).text;

function formats(): Tool[][] {
  return [
    [
      { name: langText("Pogrubienie", "Bold"), keys: "Ctrl+B", face: "<b>B</b>", isOn: () => around("**"), run: () => mark("**") },
      { name: langText("Kursywa", "Italic"), keys: "Ctrl+I", face: "<i>I</i>", isOn: () => around("*"), run: () => mark("*") },
      { name: langText("Przekreślenie", "Strikethrough"), keys: "Ctrl+Shift+X", face: "<s>S</s>", isOn: () => around("~~"), run: () => mark("~~") },
      { name: langText("Link", "Link"), face: ICONS.link, run: () => { wrapSelection("[", "](https://)"); } },
      { name: langText("Kod", "Code"), face: ICONS.code, isOn: () => around("`"), run: () => mark("`") },
      { name: langText("Wyróżnij markerem", "Highlight with the marker"), keys: "Ctrl+Shift+H", face: ICONS.highlighter, run: () => { void toggleHighlight(); } },
    ],
    [
      { name: langText("Nagłówek", "Heading"), face: langText("Nagłówek", "Heading"), isOn: () => headingLevel(firstLine()) > 0, run: () => { levels = true; } },
      { name: langText("Lista", "List"), face: langText("Lista", "List"), isOn: () => isListItem(firstLine()), run: () => changeLines(toggleList) },
    ],
    [{ name: langText("Zapytaj AI o ten tekst", "Ask AI about this text"), keys: "Ctrl+Shift+A", face: langText("Zapytaj AI", "Ask AI"), hidden: () => !aiEnabled(), run: () => { hide(); openAiEdit(); } }],
  ];
}

function headingLevels(): Tool[][] {
  const level = (value: number, face: string, name: string): Tool => ({ name, face, isOn: () => headingLevel(firstLine()) === value, run: () => { levels = false; changeLines(lines => lines.map(line => (line.trim() ? withHeading(line, value) : line))); } });
  return [
    [{ name: langText("Wróć do formatowania", "Back to the formatting"), face: ICONS.chevronLeft, run: () => { levels = false; } }],
    [level(0, langText("Zwykły tekst", "Plain text"), langText("Zwykły tekst", "Plain text")), ...Array.from({ length: MAX_HEADING }, (_, index) => level(index + 1, String(index + 1), langText(`Nagłówek ${index + 1}`, `Heading ${index + 1}`)))],
  ];
}

function toolButton(tool: Tool): HTMLButtonElement {
  const button = document.createElement("button"), name = tool.keys ? `${tool.name} (${tool.keys})` : tool.name;
  button.type = "button";
  button.innerHTML = tool.face;
  button.dataset.tooltip = name;
  button.setAttribute("aria-label", name);
  if (tool.isOn) button.setAttribute("aria-pressed", String(tool.isOn()));
  button.addEventListener("click", () => { tool.run(); if (!bubble.hidden) show(); });
  return button;
}

function place(): void {
  const { from, to } = selection(), start = view.coordsAtPos(from, 1), end = view.coordsAtPos(to, -1);
  if (!start || !end) { hide(); return; }
  const page = view.scrollDOM.getBoundingClientRect(), box = bubble.getBoundingClientRect();
  if (end.bottom < page.top || start.top > page.bottom) { hide(); return; }
  const sameLine = Math.abs(start.top - end.top) < 4, middle = sameLine ? (start.left + end.left) / 2 : page.left + page.width / 2;
  const above = start.top - box.height - GAP_PX, top = above >= page.top ? above : Math.min(end.bottom + GAP_PX, page.bottom - box.height - GAP_PX);
  bubble.style.left = `${Math.round(Math.max(page.left + EDGE_PX, Math.min(middle - box.width / 2, window.innerWidth - box.width - EDGE_PX)))}px`;
  bubble.style.top = `${Math.round(top)}px`;
}

function show(): void {
  bubble.replaceChildren(...(levels ? headingLevels() : formats()).map(group => group.filter(tool => !tool.hidden?.()).map(toolButton)).filter(group => group.length).flatMap((group, index) => (index ? [document.createElement("hr"), ...group] : group)));
  bubble.hidden = false;
  place();
}

function hide(): void { bubble.hidden = true; levels = false; }

const wanted = (): boolean => writesIn(documentState.currentPath || documentState.untitledLabel) && view.hasFocus && !pressed && !selection().empty && /\S/.test(view.state.sliceDoc(selection().from, selection().to));

/** Waits until the selection stands still, so that the bubble does not follow the mouse or the held Shift key. */
function later(): void {
  window.clearTimeout(timer);
  if (!bubble.hidden && selection().empty) hide();
  timer = window.setTimeout(() => { if (wanted()) show(); else hide(); }, SETTLE_MS);
}

export function initSelectionBubble(): void {
  bubble = document.createElement("div");
  bubble.className = "pop-menu selection-bubble";
  bubble.setAttribute("role", "toolbar");
  bubble.hidden = true;
  document.body.append(bubble);
  const label = (): void => { bubble.setAttribute("aria-label", langText("Formatowanie zaznaczenia", "Formatting of the selection")); hide(); };
  label();
  // A press on the bubble must not move the focus (and with it the selection) out of the text.
  bubble.addEventListener("mousedown", event => event.preventDefault());
  document.addEventListener("selectionchange", later);
  document.addEventListener("pointerdown", event => { if (!(event.target instanceof Node && bubble.contains(event.target))) { pressed = true; hide(); } }, true);
  for (const name of ["pointerup", "pointercancel"]) document.addEventListener(name, () => { pressed = false; later(); }, true);
  document.addEventListener("keydown", event => { if (event.key === "Escape") hide(); });
  window.addEventListener("resize", hide);
  window.addEventListener("blur", hide);
  for (const name of ["typenova:document-shown", "focusout"]) document.addEventListener(name, later);
  document.addEventListener("typenova:language-changed", label);
  registerViewSetup(target => target.scrollDOM.addEventListener("scroll", () => { if (!bubble.hidden && target === view) place(); }, { passive: true }));
}
