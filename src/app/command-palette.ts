/** The search (Ctrl+K): one field for the headings of the document, the files, the text in them, every command, and a question to the assistant. */
import { aiEnabled } from "../ai/ai-enabled";
import { setAiPaneOpen } from "../ai/chat-panel";
import { displayPath } from "../ai/project-reader";
import { showFileTab } from "../documents/file-navigation";
import { openGraphSection } from "../graph-ui/selection";
import { langText } from "../i18n/language";
import { navigateToHeadingLine, outlineHeadings } from "../outline/outline";
import { ICONS } from "../ui/icons";
import { commands, type Command } from "./commands";
import { $ } from "./dom";
import { searchFiles, type FileResult } from "./file-search";
import { best, wordsOf } from "./search-model";
import { showGraph } from "./sidebar";

const MAX_HEADINGS = 5, MAX_COMMANDS = 8, FILES_DELAY_MS = 90;

interface Result { label: string; note?: string; shortcut?: string; icon?: string; run: () => void }
interface Group { title: string; results: Result[] }

const dialog = (): HTMLDialogElement => $<HTMLDialogElement>("commandDialog");
const field = (): HTMLInputElement => $<HTMLInputElement>("commandQuery");

let chosen = 0;
let asked = 0;
let timer = 0;
let files: { query: string; names: FileResult[]; texts: FileResult[] } = { query: "", names: [], texts: [] };

const nameOf = (command: Command): string => langText(command.pl, command.en);

function headingResults(words: readonly string[]): Result[] {
  return best(outlineHeadings, words, heading => heading.text, MAX_HEADINGS).map(heading => ({ label: heading.text, note: langText("nagłówek", "heading"), run: () => { showGraph(false); navigateToHeadingLine(heading.line); } }));
}

function fileResults(): Result[] {
  const folderOf = (path: string): string => displayPath(path).split("/").slice(0, -1).join("/");
  return [
    ...files.names.map((file): Result => ({ label: file.name, note: folderOf(file.path), icon: ICONS.note, run: () => { showGraph(false); void showFileTab(file.path); } })),
    ...files.texts.map((file): Result => ({ label: file.name, note: langText(`„${file.excerpt}”`, `“${file.excerpt}”`), icon: ICONS.note, run: () => void openGraphSection({ path: file.path, line: file.line }) })),
  ];
}

function commandResults(words: readonly string[]): Result[] {
  const offered = commands.filter(command => !command.ai || aiEnabled());
  // The other language works too: the name that is remembered may come from there.
  const found = words.length ? best(offered, words, command => `${nameOf(command)} ${langText(command.en, command.pl)} ${command.shortcut ?? ""}`, MAX_COMMANDS) : offered;
  return found.map(command => ({ label: nameOf(command), shortcut: command.shortcut, run: command.run }));
}

function askAssistant(question: string): void {
  setAiPaneOpen(true);
  const input = $<HTMLTextAreaElement>("aiInput");
  input.value = question;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.focus();
}

function groupsFor(query: string): Group[] {
  const words = wordsOf(query), question = query.trim();
  const groups: Group[] = [{ title: langText("W tym dokumencie", "In this document"), results: words.length ? headingResults(words) : [] }];
  if (words.length) groups.push({ title: langText("W plikach", "In the files"), results: fileResults() });
  groups.push({ title: langText("Polecenia", "Commands"), results: commandResults(words) });
  if (question && aiEnabled()) groups.push({ title: langText("Nie ma tego, czego szukasz?", "Not what you are looking for?"), results: [{ label: langText(`Zapytaj AI: „${question}”`, `Ask AI: “${question}”`), icon: ICONS.sparkle, run: () => askAssistant(question) }] });
  return groups.filter(group => group.results.length);
}

function resultRow(result: Result, index: number): HTMLElement {
  const row = document.createElement("button"), label = document.createElement("span");
  row.type = "button";
  row.id = `commandResult${index}`;
  row.className = "side-row command-result";
  row.setAttribute("role", "option");
  // The focus stays in the field; the rows are walked with the arrows and pressed with Enter or the mouse.
  row.tabIndex = -1;
  if (result.icon) row.insertAdjacentHTML("afterbegin", result.icon);
  label.className = "command-result-label";
  label.textContent = result.label;
  row.append(label);
  if (result.note) { const note = document.createElement("small"); note.textContent = result.note; row.append(note); }
  if (result.shortcut) { const keys = document.createElement("kbd"); keys.textContent = result.shortcut; row.append(keys); }
  row.addEventListener("click", () => { dialog().close(); result.run(); });
  row.addEventListener("pointermove", () => choose(index, false));
  return row;
}

const rows = (): HTMLElement[] => Array.from($("commandResults").querySelectorAll<HTMLElement>(".command-result"));

function choose(index: number, scroll = true): void {
  const all = rows();
  chosen = all.length ? (index + all.length) % all.length : 0;
  all.forEach((row, at) => row.setAttribute("aria-selected", String(at === chosen)));
  if (all.length) field().setAttribute("aria-activedescendant", all[chosen].id); else field().removeAttribute("aria-activedescendant");
  if (scroll) all[chosen]?.scrollIntoView({ block: "nearest" });
}

function draw(query: string): void {
  const root = $("commandResults"), nodes: HTMLElement[] = [];
  let index = 0;
  for (const group of groupsFor(query)) {
    const box = document.createElement("div"), title = document.createElement("div");
    box.setAttribute("role", "group");
    title.className = "side-label";
    title.textContent = group.title;
    title.id = `commandGroup${nodes.length}`;
    box.setAttribute("aria-labelledby", title.id);
    box.append(title, ...group.results.map(result => resultRow(result, index++)));
    nodes.push(box);
  }
  if (!nodes.length) {
    const empty = document.createElement("p");
    empty.className = "muted command-empty";
    empty.textContent = langText("Nic takiego nie ma.", "There is nothing like that.");
    nodes.push(empty);
  }
  root.replaceChildren(...nodes);
}

/** Looks for the query at once in the headings and the commands, and a moment later in the files (what was found for the last query stays until then, so the list does not jump). */
export function renderCommandResults(query: string): void {
  const mine = ++asked, stopped = (): boolean => mine !== asked || !dialog().open;
  window.clearTimeout(timer);
  if (!query.trim()) files = { query: "", names: [], texts: [] };
  draw(query);
  choose(0);
  if (!query.trim() || query === files.query) return;
  timer = window.setTimeout(() => {
    void searchFiles(query, stopped).catch(() => ({ names: [], texts: [] })).then(found => {
      if (stopped()) return;
      files = { query, ...found };
      const at = chosen;
      draw(query);
      choose(at);
    });
  }, FILES_DELAY_MS);
}

export function openCommandPalette(): void {
  if (!dialog().open) dialog().showModal();
  field().value = "";
  renderCommandResults("");
  field().focus();
}

function label(): void {
  const button = $("commandButton"), text = langText("Szukaj nagłówków, plików i poleceń (Ctrl+K)", "Search headings, files and commands (Ctrl+K)");
  button.dataset.tooltip = text;
  button.setAttribute("aria-label", text);
  field().placeholder = langText("Szukaj w dokumencie, plikach i poleceniach", "Search the document, files and commands");
  field().setAttribute("aria-label", field().placeholder);
  if (dialog().open) renderCommandResults(field().value);
}

export function initSearch(): void {
  label();
  document.addEventListener("typenova:language-changed", label);
  $("commandButton").addEventListener("click", openCommandPalette);
  field().addEventListener("input", () => renderCommandResults(field().value));
  field().addEventListener("keydown", event => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key];
    if (step) { event.preventDefault(); choose(chosen + step); }
    else if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); rows()[chosen]?.click(); }
  });
}
