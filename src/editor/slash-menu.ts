/** "/" in an empty line while writing: what can be put there (a table, a picture, code, a diagram). Typing on narrows the list; the keys stay in the text. */
import { syntaxTree } from "@codemirror/language";
import { open } from "@tauri-apps/plugin-dialog";
import { $ } from "../app/dom";
import { rank, wordsOf } from "../app/search-model";
import { writesIn } from "../app/view-mode";
import { createDelimitedParser, detectDelimiter, NO_DELIMITER } from "../data/delimited-stream";
import { extensionOf } from "../data/data-source";
import { documentState } from "../documents/document-state";
import { loadTextFile } from "../filesystem/text-io";
import { langText } from "../i18n/language";
import { appAlert } from "../ui/dialogs";
import { ICONS } from "../ui/icons";
import { placeUnder } from "../ui/pop-menu";
import { showToast } from "../ui/toast";
import { insertAtCursor } from "./editing-commands";
import { registerViewSetup, view } from "./editor-view";
import { markdownTable } from "./inline-format-model";
import { snippetHooks } from "./snippet-hooks";
import { openMermaidEditor } from "./mermaid-editor";

const MAX_TABLE_ROWS = 300;

interface Item { name: () => string; icon: string; run: () => void; /** The word of an own snippet, shown at the end of its row. */ hint?: string }

/** Puts a block in the line of the caret, with the caret at a place inside it. */
function insertBlock(text: string, caret: number): void {
  const from = view.state.selection.main.from;
  view.dispatch({ changes: { from, insert: text }, selection: { anchor: from + caret }, scrollIntoView: true, userEvent: "input.insert" });
  view.focus();
}

function insertTable(): void {
  const first = langText("Kolumna 1", "Column 1"), second = langText("Kolumna 2", "Column 2");
  insertBlock(`${markdownTable([[first, second], ["", ""], ["", ""]])}\n`, 2);
}

async function insertTableFromFile(): Promise<void> {
  const chosen = await open({ multiple: false, filters: [{ name: langText("Dane (CSV, TSV, TXT)", "Data (CSV, TSV, TXT)"), extensions: ["csv", "tsv", "tab", "txt"] }] });
  if (typeof chosen !== "string") return;
  try {
    const { text } = await loadTextFile(chosen), rows: string[][] = [];
    const delimiter = detectDelimiter(text.slice(0, 64_000), extensionOf(chosen));
    const parser = createDelimitedParser(delimiter === NO_DELIMITER ? "," : delimiter, row => { if (row.some(cell => cell.trim())) rows.push(row); });
    parser.feed(text);
    parser.end();
    if (!rows.length) { showToast(langText("Ten plik jest pusty.", "That file is empty.")); return; }
    insertAtCursor(`${markdownTable(rows.slice(0, MAX_TABLE_ROWS + 1))}\n`);
    const left = rows.length - 1 - MAX_TABLE_ROWS;
    if (left > 0) showToast(langText(`Wstawiono pierwsze ${MAX_TABLE_ROWS} wierszy. Pominięto ${left}.`, `The first ${MAX_TABLE_ROWS} rows were inserted. ${left} were left out.`));
  } catch (error) { void appAlert(`${langText("Nie udało się odczytać pliku", "Could not read the file")}:\n${String(error)}`); }
}

export const insertTableFromCsv = (): void => { void insertTableFromFile(); };

const ITEMS: readonly Item[] = [
  { name: () => langText("Tabela", "Table"), icon: ICONS.table, run: insertTable },
  { name: () => langText("Tabela z pliku CSV", "Table from a CSV file"), icon: ICONS.table, run: insertTableFromCsv },
  { name: () => langText("Obraz", "Picture"), icon: ICONS.image, run: () => $("insertImage").click() },
  { name: () => langText("Blok kodu", "Code block"), icon: ICONS.code, run: () => insertBlock("```\n\n```\n", 4) },
  { name: () => langText("Diagram", "Diagram"), icon: ICONS.diagram, run: () => void openMermaidEditor() },
];

let menu: HTMLElement;
let chosen = 0;
/** The line that was closed with Escape: the menu does not come back in it until it is left. */
let closedAt = -1;

/** What was typed after "/" in a line that has nothing else, or null. */
function typed(): { from: number; query: string } | null {
  const { main } = view.state.selection, line = view.state.doc.lineAt(main.head);
  const match = main.empty && main.head === line.to ? /^\/([\p{L} ]{0,24})$/u.exec(line.text) : null;
  if (!match) { if (closedAt !== line.from) closedAt = -1; return null; }
  for (let node = syntaxTree(view.state).resolveInner(line.from, 1); ; node = node.parent) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") return null;
    if (!node.parent) break;
  }
  return closedAt === line.from ? null : { from: line.from, query: match[1] };
}

const rows = (): HTMLElement[] => Array.from(menu.querySelectorAll<HTMLElement>("button"));

function choose(index: number): void {
  const all = rows();
  if (!all.length) return;
  chosen = (index + all.length) % all.length;
  all.forEach((row, at) => row.setAttribute("aria-selected", String(at === chosen)));
  view.contentDOM.setAttribute("aria-activedescendant", all[chosen].id);
}

function hide(): void {
  if (menu.hidden) return;
  menu.hidden = true;
  view.contentDOM.removeAttribute("aria-activedescendant");
}

function run(item: Item): void {
  const at = typed();
  hide();
  if (at) view.dispatch({ changes: { from: at.from, to: view.state.selection.main.head, insert: "" }, userEvent: "delete.slash" });
  view.focus();
  item.run();
}

function itemRow(item: Item, index: number): HTMLElement {
  const row = document.createElement("button"), name = document.createElement("span");
  row.type = "button";
  row.id = `slashItem${index}`;
  row.className = "side-row";
  row.tabIndex = -1;
  row.setAttribute("role", "option");
  row.innerHTML = item.icon;
  name.textContent = item.name();
  row.append(name);
  if (item.hint) { const hint = document.createElement("kbd"); hint.textContent = item.hint; row.append(hint); }
  row.addEventListener("click", () => run(item));
  row.addEventListener("pointermove", () => choose(index));
  return row;
}

function sync(): void {
  const at = view.hasFocus && writesIn(documentState.currentPath || documentState.untitledLabel) ? typed() : null;
  // The person's own snippets come first: they are what they put in most.
  const own: Item[] = snippetHooks.items().map(snippet => ({ name: () => snippet.name, icon: ICONS.insertText, run: snippet.insert, hint: snippet.trigger || undefined }));
  const words = at ? wordsOf(at.query) : [], fitting = at ? [...own, ...ITEMS].filter(item => rank(item.name(), words) >= 0) : [];
  if (!at || !fitting.length) { hide(); return; }
  menu.replaceChildren(...fitting.map(itemRow));
  menu.hidden = false;
  const caret = view.coordsAtPos(at.from);
  if (caret) placeUnder(menu, new DOMRect(caret.left, caret.top, 0, caret.bottom - caret.top), 4);
  choose(0);
}

/** The keys of the menu are taken before the editor sees them. */
function onKey(event: KeyboardEvent): void {
  if (menu.hidden || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step) choose(chosen + step);
  else if (event.key === "Enter" || event.key === "Tab") rows()[chosen]?.click();
  else if (event.key === "Escape") { closedAt = typed()?.from ?? -1; hide(); }
  else return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

export function initSlashMenu(): void {
  menu = document.createElement("div");
  menu.id = "slashMenu";
  menu.className = "pop-menu slash-menu";
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  document.body.append(menu);
  const label = (): void => { menu.setAttribute("aria-label", langText("Wstaw", "Insert")); hide(); };
  label();
  menu.addEventListener("mousedown", event => event.preventDefault());
  let frame = 0;
  document.addEventListener("selectionchange", () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; sync(); }); });
  window.addEventListener("keydown", onKey, true);
  for (const name of ["resize", "blur"]) window.addEventListener(name, hide);
  document.addEventListener("typenova:language-changed", label);
  registerViewSetup(target => target.scrollDOM.addEventListener("scroll", hide, { passive: true }));
}
