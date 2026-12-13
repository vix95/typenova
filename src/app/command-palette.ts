/** Ctrl+K command palette: command catalogue, filtering and keyboard navigation. */
import { formatActiveDocument } from "../editor/format-command";
import { openGitHistory } from "../git-ui/git-history";
import { showGitPanel } from "../git-ui/git-panel";
import { openGitSync } from "../git-ui/git-sync-dialog";
import { openSearchPanel } from "@codemirror/search";
import { undo, redo } from "@codemirror/commands";
import { $ } from "./dom";
import { openDocument } from "../documents/file-actions";
import { saveDocument, saveDocumentAs } from "../documents/save-document";
import { showVersionHistory } from "../documents/recovery";
import { wrapSelection } from "../editor/editing-commands";
import { view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { applyTheme, setWrapping } from "../layout/appearance";
import { toggleFocus } from "../layout/focus-mode";
import { exportHtml, printDocument } from "../preview/export-print";
import { toggleShowHiddenSections } from "../documents/section-visibility";
import { editBookmarkAtCaret } from "../editor/bookmark-dialogs";
import { showBookmarksPanel } from "./bookmark-sidebar";
import { toggleShowWhitespace } from "./whitespace-toggle";
import { goToMisspelling, openSpellSuggestionsAtCaret, toggleSpellChecking } from "../spelling/spell-commands";
import { openSpellWordsDialog } from "../spelling/spell-options";
import { showHighlightsPanel } from "./highlight-sidebar";
import { editHighlightAtSelection } from "../editor/highlight-dialogs";
import { copyHighlightsAsMarkdown, getHighlights, goToNeighbourHighlight, toggleHighlight } from "../editor/highlights";
import { aiEnabled } from "../ai/ai-enabled";
import { openAiEdit } from "../ai/edit-dialog";
import { toggleAiPane } from "../ai/chat-panel";
import { focusNeighborGroup, toggleSplit } from "../documents/groups";
import { goToNeighbourBookmark, toggleBookmark } from "../editor/bookmarks";
import { insertChartFromFile, openActiveFileInDataViewer } from "../data/data-open";
import { toggleSideMode, closeActiveTerminal, newTerminal, openTerminalSettings, renameActiveTerminal, restartActiveTerminal, showTerminalHistory, splitActiveTerminal, toggleTerminalFullscreen, toggleTerminalPanel } from "../terminal/terminal-panel";

type CommandItem = { labelPl: string; labelEn: string; shortcut?: string; run: () => void; ai?: true };
const commandItems: CommandItem[] = [
  { labelPl: "Plik: nowy dokument", labelEn: "File: new document", shortcut: "Ctrl+N", run: () => ($("menuNew") as HTMLButtonElement).click() },
  { labelPl: "Plik: otwórz dokument", labelEn: "File: open document", shortcut: "Ctrl+O", run: () => void openDocument() },
  { labelPl: "Plik: zapisz", labelEn: "File: save", shortcut: "Ctrl+S", run: () => void saveDocument() },
  { labelPl: "Plik: zapisz jako", labelEn: "File: save as", shortcut: "Ctrl+Shift+S", run: () => void saveDocumentAs() },
  { labelPl: "Eksportuj HTML", labelEn: "Export HTML", run: exportHtml },
  { labelPl: "Historia wersji", labelEn: "Version history", run: () => void showVersionHistory() },
  { labelPl: "Formatuj dokument (JSON, YAML, XML, tabele)", labelEn: "Format document (JSON, YAML, XML, tables)", shortcut: "Shift+Alt+F", run: () => formatActiveDocument() },
  { labelPl: "Importuj dokument Word/HTML jako Markdown…", labelEn: "Import Word/HTML document as Markdown…", run: () => void import("../documents/import-document").then(module => module.importDocument()) },
  { labelPl: "Git: zatwierdź i wypchnij zmiany repozytorium", labelEn: "Git: commit and push the changes of the repository", run: () => void openGitSync() },
  { labelPl: "Git: zmiany, stage, commit i gałęzie", labelEn: "Git: changes, stage, commit and branches", run: () => showGitPanel() },
  { labelPl: "Historia Git: commity i gałęzie", labelEn: "Git history: commits and branches", run: () => void openGitHistory() },
  { labelPl: "Linki: zamień [[Tytuł]] na [[plik#Tytuł]] w projekcie", labelEn: "Links: write [[Title]] as [[file#Title]] across the project", run: () => void import("../documents/link-rename-apply").then(module => module.qualifyProjectLinks()) },
  { labelPl: "Terminal: pokaż lub ukryj panel", labelEn: "Terminal: show or hide the panel", shortcut: "Ctrl+`", run: () => toggleTerminalPanel() },
  { labelPl: "Wstaw wykres z pliku danych do notatki…", labelEn: "Insert a chart from a data file into the note…", run: () => { void insertChartFromFile(); } },
  { labelPl: "Podgląd danych: otwórz bieżący plik CSV/TXT", labelEn: "Data view: open the current CSV/TXT file", run: () => openActiveFileInDataViewer() },
  { labelPl: "Terminal po lewej, podgląd po prawej (50/50): włącz / wyłącz", labelEn: "Terminal on the left, preview on the right (50/50): toggle", run: () => toggleSideMode() },
  { labelPl: "Terminal: nowy terminal", labelEn: "Terminal: new terminal", shortcut: "Ctrl+Shift+`", run: () => newTerminal() },
  { labelPl: "Terminal: podziel w prawo (nowy terminal obok)", labelEn: "Terminal: split right (a new terminal beside)", shortcut: "Ctrl+Shift+5", run: () => splitActiveTerminal("columns") },
  { labelPl: "Terminal: podziel w dół (nowy terminal poniżej)", labelEn: "Terminal: split down (a new terminal below)", shortcut: "Ctrl+Shift+6", run: () => splitActiveTerminal("rows") },
  { labelPl: "Terminal: tryb pełnoekranowy", labelEn: "Terminal: full screen", shortcut: "F11", run: () => toggleTerminalFullscreen() },
  { labelPl: "Terminal: historia poleceń", labelEn: "Terminal: command history", run: () => showTerminalHistory() },
  { labelPl: "Terminal: zmień nazwę aktywnego terminala", labelEn: "Terminal: rename the active terminal", run: () => renameActiveTerminal() },
  { labelPl: "Terminal: uruchom ponownie aktywny terminal", labelEn: "Terminal: restart the active terminal", run: () => restartActiveTerminal() },
  { labelPl: "Terminal: zamknij aktywny terminal", labelEn: "Terminal: close the active terminal", run: () => closeActiveTerminal() },
  { labelPl: "Terminal: ustawienia i własne powłoki", labelEn: "Terminal: settings and your own shells", run: () => openTerminalSettings() },
  { labelPl: "Zakładki: dodaj lub usuń zakładkę", labelEn: "Bookmarks: toggle bookmark", shortcut: "Ctrl+F2", run: () => void toggleBookmark() },
  { labelPl: "Zakładki: nazwa i notatka", labelEn: "Bookmarks: name and note", run: () => editBookmarkAtCaret() },
  { labelPl: "Zakładki: następna zakładka", labelEn: "Bookmarks: next bookmark", shortcut: "F2", run: () => goToNeighbourBookmark(1) },
  { labelPl: "Zakładki: poprzednia zakładka", labelEn: "Bookmarks: previous bookmark", shortcut: "Shift+F2", run: () => goToNeighbourBookmark(-1) },
  { labelPl: "Zakładki: pokaż panel zakładek", labelEn: "Bookmarks: show the bookmarks panel", run: () => showBookmarksPanel() },
  { labelPl: "Edytor: podziel w prawo / scal grupy", labelEn: "Editor: split to the right / merge the groups", shortcut: "Ctrl+\\", run: () => toggleSplit() },
  { labelPl: "Edytor: przejdź do następnej grupy", labelEn: "Editor: go to the next group", run: () => focusNeighborGroup(1) },
  { labelPl: "Edytor: przejdź do poprzedniej grupy", labelEn: "Editor: go to the previous group", run: () => focusNeighborGroup(-1) },
  { labelPl: "Asystent AI: zapytaj o zaznaczenie lub wygeneruj tekst", labelEn: "AI assistant: ask about the selection or generate text", shortcut: "Ctrl+Shift+A", run: () => openAiEdit(), ai: true },
  { labelPl: "Asystent AI: pokaż / ukryj czat", labelEn: "AI assistant: show / hide the chat", shortcut: "Ctrl+Shift+M", run: () => toggleAiPane(), ai: true },
  { labelPl: "Wyróżnienia: wyróżnij zaznaczenie lub usuń wyróżnienie", labelEn: "Highlights: highlight the selection or remove the highlight", shortcut: "Ctrl+Shift+H", run: () => void toggleHighlight() },
  { labelPl: "Wyróżnienia: kolor, grupa i notatka", labelEn: "Highlights: colour, group and note", run: () => editHighlightAtSelection() },
  { labelPl: "Wyróżnienia: następne wyróżnienie", labelEn: "Highlights: next highlight", shortcut: "F4", run: () => goToNeighbourHighlight(1) },
  { labelPl: "Wyróżnienia: poprzednie wyróżnienie", labelEn: "Highlights: previous highlight", shortcut: "Shift+F4", run: () => goToNeighbourHighlight(-1) },
  { labelPl: "Wyróżnienia: pokaż panel wyróżnień", labelEn: "Highlights: show the highlights panel", run: () => showHighlightsPanel() },
  { labelPl: "Wyróżnienia: skopiuj wszystkie jako Markdown", labelEn: "Highlights: copy all as Markdown", run: () => void copyHighlightsAsMarkdown(getHighlights(), "file") },
  { labelPl: "Pisownia: włącz / wyłącz sprawdzanie", labelEn: "Spelling: turn spell checking on / off", run: () => toggleSpellChecking() },
  { labelPl: "Pisownia: podpowiedzi dla słowa przy kursorze", labelEn: "Spelling: suggestions for the word at the caret", shortcut: "Ctrl+.", run: () => openSpellSuggestionsAtCaret() },
  { labelPl: "Pisownia: następny błąd", labelEn: "Spelling: next mistake", shortcut: "F8", run: () => goToMisspelling(1) },
  { labelPl: "Pisownia: poprzedni błąd", labelEn: "Spelling: previous mistake", shortcut: "Shift+F8", run: () => goToMisspelling(-1) },
  { labelPl: "Pisownia: słownik osobisty", labelEn: "Spelling: personal dictionary", run: () => openSpellWordsDialog() },
  { labelPl: "Pokaż / ukryj znaki białe (spacje, tabulatory, końce wierszy)", labelEn: "Show / hide white space (spaces, tabs, line ends)", run: () => toggleShowWhitespace() },
  { labelPl: "Pokaż / ukryj ukryte sekcje", labelEn: "Show / hide hidden sections", run: () => toggleShowHiddenSections() },
  { labelPl: "Drukuj / eksportuj PDF", labelEn: "Print / export PDF", run: () => void printDocument() },
  { labelPl: "Szukaj w dokumencie", labelEn: "Find in document", shortcut: "Ctrl+F", run: () => openSearchPanel(view) },
  { labelPl: "Cofnij", labelEn: "Undo", shortcut: "Ctrl+Z", run: () => undo(view) },
  { labelPl: "Ponów", labelEn: "Redo", shortcut: "Ctrl+Y", run: () => redo(view) },
  { labelPl: "Zaznacz wszystko", labelEn: "Select all", shortcut: "Ctrl+A", run: () => { view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } }); view.focus(); } },
  { labelPl: "Pogrubienie", labelEn: "Bold", shortcut: "Ctrl+B", run: () => wrapSelection("**", "**") },
  { labelPl: "Kursywa", labelEn: "Italic", shortcut: "Ctrl+I", run: () => wrapSelection("*", "*") },
  { labelPl: "Przekreślenie", labelEn: "Strikethrough", shortcut: "Ctrl+Shift+X", run: () => wrapSelection("~~", "~~") },
  { labelPl: "Paleta poleceń", labelEn: "Command palette", shortcut: "Ctrl+Shift+P", run: openCommandPalette },
  { labelPl: "Motyw: Midnight", labelEn: "Theme: Midnight", run: () => applyTheme("midnight") },
  { labelPl: "Motyw: Paper", labelEn: "Theme: Paper", run: () => applyTheme("light") },
  { labelPl: "Motyw: Terminal", labelEn: "Theme: Terminal", run: () => applyTheme("retro") },
  { labelPl: "Motyw: wysoki kontrast", labelEn: "Theme: high contrast", run: () => applyTheme("contrast") },
  { labelPl: "Przełącz zawijanie tekstu", labelEn: "Toggle word wrap", run: () => setWrapping(localStorage.getItem("typenova.wrap") !== "true") },
  { labelPl: "Przełącz tryb skupienia", labelEn: "Toggle focus mode", run: toggleFocus },
  { labelPl: "Pokaż / ukryj spis treści", labelEn: "Show / hide table of contents", run: () => ($("toggleOutline") as HTMLButtonElement).click() },
  { labelPl: "Pokaż / ukryj podgląd", labelEn: "Show / hide preview", run: () => ($("togglePreview") as HTMLButtonElement).click() },
  { labelPl: "Wstaw snippet", labelEn: "Insert snippet", run: () => ($("snippetDialog") as HTMLDialogElement).showModal() },
  { labelPl: "Pomoc i ściągawka", labelEn: "Help and shortcuts", shortcut: "F1", run: () => ($("helpDialog") as HTMLDialogElement).showModal() }
];
export function openCommandPalette() {
  const dialog = $("commandDialog") as HTMLDialogElement;
  if (!dialog.open) dialog.showModal();
  const query = $("commandQuery") as HTMLInputElement;
  query.value = "";
  renderCommandResults("");
  query.focus();
}
export function renderCommandResults(query: string) {
  const root = $("commandResults") as HTMLElement;
  root.replaceChildren();
  const en = document.documentElement.lang === "en";
  const normalized = query.trim().toLocaleLowerCase(en ? "en" : "pl");
  const items = commandItems.filter(item => (!item.ai || aiEnabled()) &&
    `${item.labelPl} ${item.labelEn} ${item.shortcut || ""}`.toLocaleLowerCase(en ? "en" : "pl").includes(normalized)
  );
  for (const item of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "command-result";
    const label = document.createElement("span");
    label.className = "command-result-label";
    label.textContent = en ? item.labelEn : item.labelPl;
    button.append(label);
    if (item.shortcut) {
      const shortcut = document.createElement("kbd");
      shortcut.textContent = item.shortcut;
      button.append(shortcut);
    }
    button.addEventListener("click", () => {
      ($("commandDialog") as HTMLDialogElement).close();
      item.run();
    });
    root.append(button);
  }
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "command-empty";
    empty.textContent = langText("Brak pasujących poleceń.", "No matching commands.");
    root.append(empty);
  }
}
