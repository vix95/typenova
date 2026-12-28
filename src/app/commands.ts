/** Every command of the program, by name: what the search (Ctrl+K) offers. A command that has no button of its own is reached only from here, so nothing may be left out. */
import { incognitoOn, setIncognito } from "../privacy/incognito";
import { openSearchPanel } from "@codemirror/search";
import { redo, undo } from "@codemirror/commands";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { toggleAiPane } from "../ai/chat-panel";
import { openAiEdit } from "../ai/edit-dialog";
import { insertChartFromFile, openActiveFileInDataViewer } from "../data/data-open";
import { documentState } from "../documents/document-state";
import { openDocument } from "../documents/file-actions";
import { focusNeighborGroup, toggleSplit } from "../documents/groups";
import { showVersionHistory } from "../documents/version-history";
import { saveDocument, saveDocumentAs } from "../documents/save-document";
import { toggleShowHiddenSections } from "../documents/section-visibility";
import { editBookmarkAtCaret } from "../editor/bookmark-dialogs";
import { goToNeighbourBookmark, toggleBookmark } from "../editor/bookmarks";
import { insertAtCursor, prefixLine, wrapSelection } from "../editor/editing-commands";
import { view } from "../editor/editor-view";
import { formatActiveDocument } from "../editor/format-command";
import { editHighlightAtSelection } from "../editor/highlight-dialogs";
import { copyHighlightsAsMarkdown, getHighlights, goToNeighbourHighlight, toggleHighlight } from "../editor/highlights";
import { openMathEditor } from "../editor/math-editor";
import { openMermaidEditor } from "../editor/mermaid-editor";
import { insertTableFromCsv } from "../editor/slash-menu";
import { snippetHooks } from "../editor/snippet-hooks";
import { showBranchChooser, showGitPanel } from "../git-ui/git-panel";
import { openGitHistory } from "../git-ui/git-history";
import { openNoteSearch } from "../search/search-dialog";
import { openMottos } from "../start/mottos";
import { openDailyNote } from "../start/daily-notes";
import { dayKey } from "../start/daily-note-model";
import { toggleDictation } from "../dictation/dictation";
import { openStickyNotes } from "../start/sticky-notes";
import { openTaskArchive } from "../tasks/task-archive";
import { showPage } from "./pages";
import { cloneRepository, createRepository, pullChanges } from "../git-ui/git-repo-actions";
import { langText } from "../i18n/language";
import { applyLook, setWrapping } from "../layout/appearance";
import { toggleFocus } from "../layout/focus-mode";
import { look } from "../layout/look";
import { exportHtml, printDocument } from "../preview/export-print";
import { readFullscreen, refreshPreview } from "../preview/preview-commands";
import { goToMisspelling, openSpellSuggestionsAtCaret, toggleSpellChecking } from "../spelling/spell-commands";
import { openSpellWordsDialog } from "../spelling/spell-options";
import { openAgentFiles, openClaudeInTerminal, openCode, openTeamPage, openTeamsWindow } from "../agent/code-page";
import { openChatPage } from "../agent/chat-page";
import { closeActiveTerminal, newTerminal, openTerminalSettings, renameActiveTerminal, restartActiveTerminal, showTerminalHistory, splitActiveTerminal, toggleSideMode, toggleTerminalFullscreen, toggleTerminalPanel } from "../terminal/terminal-panel";
import { showToast } from "../ui/toast";
import { showBookmarksPanel } from "./bookmark-sidebar";
import { $ } from "./dom";
import { showHighlightsPanel } from "./highlight-sidebar";
import { openSettings } from "./settings-nav";
import { openSidebarTab, showGraph, toggleSidebar } from "./sidebar";
import { setViewMode } from "./view-mode";
import { toggleShowWhitespace } from "./whitespace-toggle";

export interface Command { pl: string; en: string; shortcut?: string; run: () => void; /** Only with the AI features on. */ ai?: true }

const press = (id: string) => (): void => $(id).click();
const show = (id: string) => (): void => $<HTMLDialogElement>(id).showModal();

function revealFile(): void {
  const path = documentState.currentPath;
  if (!path) { showToast(langText("Zapisz dokument, żeby zobaczyć go w eksploratorze.", "Save the document to see it in the file explorer.")); return; }
  void revealItemInDir(path).catch(() => showToast(langText("Nie można pokazać tego pliku w eksploratorze.", "That file could not be shown in the file explorer.")));
}

export const commands: readonly Command[] = [
  { pl: "Plik: nowy dokument", en: "File: new document", shortcut: "Ctrl+N", run: press("menuNew") },
  { pl: "Plik: otwórz dokument", en: "File: open document", shortcut: "Ctrl+O", run: () => void openDocument() },
  { pl: "Plik: zapisz", en: "File: save", shortcut: "Ctrl+S", run: () => void saveDocument() },
  { pl: "Plik: zapisz jako", en: "File: save as", shortcut: "Ctrl+Shift+S", run: () => void saveDocumentAs() },
  { pl: "Eksportuj HTML", en: "Export HTML", run: exportHtml },
  { pl: "Historia wersji", en: "Version history", run: () => void showVersionHistory() },
  { pl: "Formatuj dokument (JSON, YAML, XML, tabele)", en: "Format document (JSON, YAML, XML, tables)", shortcut: "Shift+Alt+F", run: () => formatActiveDocument() },
  { pl: "Importuj dokument Word/HTML jako Markdown…", en: "Import Word/HTML document as Markdown…", run: () => void import("../documents/import-document").then(module => module.importDocument()) },
  { pl: "Plik: porównaj z plikiem…", en: "File: compare with a file…", run: () => void import("../documents/compare-view").then(module => module.compareDocumentWithFile()) },
  { pl: "Eksport: dokument DOCX", en: "Export: a DOCX document", run: () => $("menuExportDocx").click() },
  { pl: "Notatki: szybka notatka", en: "Notes: quick note", run: () => void import("../start/quick-note").then(module => module.openQuickNote()) },
  { pl: "Projekt: znajdź i zamień we wszystkich plikach", en: "Project: find and replace in all files", shortcut: "Ctrl+Alt+H", run: () => void import("../search/replace-dialog").then(module => module.openReplace()) },
  { pl: "Projekt: tagi i właściwości notatek", en: "Project: tags and properties of the notes", run: () => void import("../search/tags-dialog").then(module => module.openTags()) },
  { pl: "Linki: sprawdź zepsute linki w projekcie", en: "Links: check the broken links of the project", run: () => void import("../documents/broken-links").then(module => module.openBrokenLinks()) },
  { pl: "Linki: zamień [[Tytuł]] na [[plik#Tytuł]] w projekcie", en: "Links: write [[Title]] as [[file#Title]] across the project", run: () => void import("../documents/link-rename-apply").then(module => module.qualifyProjectLinks()) },
  { pl: "Terminal: pokaż lub ukryj panel", en: "Terminal: show or hide the panel", shortcut: "Ctrl+`", run: () => toggleTerminalPanel() },
  { pl: "Wstaw wykres z pliku danych do notatki…", en: "Insert a chart from a data file into the note…", run: () => { void insertChartFromFile(); } },
  { pl: "Podgląd danych: otwórz bieżący plik CSV/TXT", en: "Data view: open the current CSV/TXT file", run: () => openActiveFileInDataViewer() },
  { pl: "Terminal po lewej, podgląd po prawej (50/50): włącz / wyłącz", en: "Terminal on the left, preview on the right (50/50): toggle", run: () => toggleSideMode() },
  { pl: "Terminal: nowy terminal", en: "Terminal: new terminal", shortcut: "Ctrl+Shift+`", run: () => newTerminal() },
  { pl: "Terminal: podziel w prawo (nowy terminal obok)", en: "Terminal: split right (a new terminal beside)", shortcut: "Ctrl+Shift+5", run: () => splitActiveTerminal("columns") },
  { pl: "Terminal: podziel w dół (nowy terminal poniżej)", en: "Terminal: split down (a new terminal below)", shortcut: "Ctrl+Shift+6", run: () => splitActiveTerminal("rows") },
  { pl: "Terminal: pełny ekran (do czterech obok siebie)", en: "Terminal: full screen (up to four side by side)", shortcut: "F11", run: () => toggleTerminalFullscreen() },
  { pl: "Terminal: historia poleceń", en: "Terminal: command history", run: () => showTerminalHistory() },
  { pl: "Terminal: zmień nazwę aktywnego terminala", en: "Terminal: rename the active terminal", run: () => renameActiveTerminal() },
  { pl: "Terminal: uruchom ponownie aktywny terminal", en: "Terminal: restart the active terminal", run: () => restartActiveTerminal() },
  { pl: "Terminal: zamknij aktywny terminal", en: "Terminal: close the active terminal", run: () => closeActiveTerminal() },
  { pl: "Terminal: ustawienia i własne powłoki", en: "Terminal: settings and your own shells", run: () => openTerminalSettings() },
  { pl: "Zakładki: dodaj lub usuń zakładkę", en: "Bookmarks: toggle bookmark", shortcut: "Ctrl+F2", run: () => void toggleBookmark() },
  { pl: "Notatki: szukaj we wszystkich, także po znaczeniu", en: "Notes: search all of them, also by meaning", shortcut: "Ctrl+Shift+F", run: () => openNoteSearch() },
  { pl: "Start: najczęściej używane notatki i zadania", en: "Start: the notes used most and the tasks", run: () => showPage("start") },
  { pl: "Zadania: tablica projektów", en: "Tasks: the board of the projects", run: () => showPage("tasks") },
  { pl: "Zadania: archiwum", en: "Tasks: archive", run: () => openTaskArchive(null) },
  { pl: "Karteczki: nowa karteczka", en: "Sticky notes: new note", run: () => openStickyNotes(true) },
  { pl: "Karteczki: pokaż wszystkie", en: "Sticky notes: show all", run: () => openStickyNotes() },
  { pl: "Start: moje motta", en: "Start: my mottos", run: () => openMottos(() => undefined) },
  { pl: "Dziennik: notatka na dziś", en: "Journal: today's note", shortcut: "Ctrl+Alt+D", run: () => void openDailyNote() },
  { pl: "Dziennik: notatka na wczoraj", en: "Journal: yesterday's note", run: () => { const day = new Date(); day.setDate(day.getDate() - 1); void openDailyNote(dayKey(day)); } },
  { pl: "Zakładki: nazwa i notatka", en: "Bookmarks: name and note", run: () => editBookmarkAtCaret() },
  { pl: "Zakładki: następna zakładka", en: "Bookmarks: next bookmark", shortcut: "F2", run: () => goToNeighbourBookmark(1) },
  { pl: "Zakładki: poprzednia zakładka", en: "Bookmarks: previous bookmark", shortcut: "Shift+F2", run: () => goToNeighbourBookmark(-1) },
  { pl: "Zakładki: pokaż panel zakładek", en: "Bookmarks: show the bookmarks panel", run: () => showBookmarksPanel() },
  { pl: "Edytor: podziel w prawo / scal grupy", en: "Editor: split to the right / merge the groups", shortcut: "Ctrl+\\", run: () => toggleSplit() },
  { pl: "Edytor: przejdź do następnej grupy", en: "Editor: go to the next group", run: () => focusNeighborGroup(1) },
  { pl: "Edytor: przejdź do poprzedniej grupy", en: "Editor: go to the previous group", run: () => focusNeighborGroup(-1) },
  { pl: "Asystent AI: zapytaj o zaznaczenie lub wygeneruj tekst", en: "AI assistant: ask about the selection or generate text", shortcut: "Ctrl+Shift+A", run: () => openAiEdit(), ai: true },
  { pl: "Asystent AI: pokaż / ukryj czat", en: "AI assistant: show / hide the chat", shortcut: "Ctrl+Shift+M", run: () => toggleAiPane(), ai: true },
  { pl: "Wyróżnienia: wyróżnij zaznaczenie lub usuń wyróżnienie", en: "Highlights: highlight the selection or remove the highlight", shortcut: "Ctrl+Shift+H", run: () => void toggleHighlight() },
  { pl: "Wyróżnienia: kolor, grupa i notatka", en: "Highlights: colour, group and note", run: () => editHighlightAtSelection() },
  { pl: "Wyróżnienia: następne wyróżnienie", en: "Highlights: next highlight", shortcut: "F4", run: () => goToNeighbourHighlight(1) },
  { pl: "Wyróżnienia: poprzednie wyróżnienie", en: "Highlights: previous highlight", shortcut: "Shift+F4", run: () => goToNeighbourHighlight(-1) },
  { pl: "Wyróżnienia: pokaż panel wyróżnień", en: "Highlights: show the highlights panel", run: () => showHighlightsPanel() },
  { pl: "Wyróżnienia: skopiuj wszystkie jako Markdown", en: "Highlights: copy all as Markdown", run: () => void copyHighlightsAsMarkdown(getHighlights(), "file") },
  { pl: "Pisownia: włącz / wyłącz sprawdzanie", en: "Spelling: turn spell checking on / off", run: () => toggleSpellChecking() },
  { pl: "Pisownia: podpowiedzi dla słowa przy kursorze", en: "Spelling: suggestions for the word at the caret", shortcut: "Ctrl+.", run: () => openSpellSuggestionsAtCaret() },
  { pl: "Pisownia: następny błąd", en: "Spelling: next mistake", shortcut: "F8", run: () => goToMisspelling(1) },
  { pl: "Pisownia: poprzedni błąd", en: "Spelling: previous mistake", shortcut: "Shift+F8", run: () => goToMisspelling(-1) },
  { pl: "Pisownia: słownik osobisty", en: "Spelling: personal dictionary", run: () => openSpellWordsDialog() },
  { pl: "Pokaż / ukryj znaki białe (spacje, tabulatory, końce wierszy)", en: "Show / hide white space (spaces, tabs, line ends)", run: () => toggleShowWhitespace() },
  { pl: "Pokaż / ukryj ukryte sekcje", en: "Show / hide hidden sections", run: () => toggleShowHiddenSections() },
  { pl: "Drukuj / eksportuj PDF", en: "Print / export PDF", run: () => void printDocument() },
  { pl: "Szukaj w dokumencie", en: "Find in document", shortcut: "Ctrl+F", run: () => openSearchPanel(view) },
  { pl: "Cofnij", en: "Undo", shortcut: "Ctrl+Z", run: () => undo(view) },
  { pl: "Ponów", en: "Redo", shortcut: "Ctrl+Y", run: () => redo(view) },
  { pl: "Zaznacz wszystko", en: "Select all", shortcut: "Ctrl+A", run: () => { view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } }); view.focus(); } },
  { pl: "Przełącz zawijanie tekstu", en: "Toggle word wrap", run: () => setWrapping(localStorage.getItem("typenova.wrap") !== "true") },
  { pl: "Przełącz tryb skupienia", en: "Toggle focus mode", run: toggleFocus },
  { pl: "Plik: pokaż w eksploratorze", en: "File: show in the file explorer", run: revealFile },
  { pl: "Eksportuj lub drukuj", en: "Export or print", run: show("exportDialog") },
  { pl: "Widok: Pisanie", en: "View: Write", shortcut: "Ctrl+/", run: () => setViewMode("write") },
  { pl: "Widok: Źródło", en: "View: Source", run: () => setViewMode("source") },
  { pl: "Widok: Podział (źródło i podgląd)", en: "View: Split (the source and the preview)", run: () => setViewMode("split") },
  { pl: "Incognito: włącz lub wyłącz", en: "Incognito: turn on or off", run: () => setIncognito(!incognitoOn()) },
  { pl: "Widok: Podgląd (sama gotowa treść)", en: "View: Read (the finished text alone)", run: () => setViewMode("read") },
  { pl: "Widok: pokaż jako slajdy", en: "View: show as slides", shortcut: "F5", run: () => void import("../preview/slides").then(module => module.startSlides()) },
  { pl: "Widok: czytanie na pełnym ekranie", en: "View: read in full screen", shortcut: "Shift+F11", run: readFullscreen },
  { pl: "Widok: odśwież podgląd", en: "View: refresh the preview", run: refreshPreview },
  { pl: "Panel: pokaż lub ukryj", en: "Side panel: show or hide", shortcut: "Ctrl+Shift+B", run: toggleSidebar },
  { pl: "Panel: Pliki", en: "Side panel: Files", run: () => openSidebarTab("files") },
  { pl: "Panel: Dokument (spis treści)", en: "Side panel: Document (table of contents)", run: () => openSidebarTab("document") },
  { pl: "Panel: Zmiany", en: "Side panel: Changes", run: () => showGitPanel() },
  { pl: "Mapa powiązań", en: "Map of links", run: () => showGraph(true) },
  { pl: "Czat: rozmowa z modelem", en: "Chat: talk with a model", ai: true, run: () => openChatPage() },
  { pl: "Czat: nowy czat", en: "Chat: new chat", ai: true, run: () => openChatPage(true) },
  { pl: "Kod: praca z agentem", en: "Code: work with the agent", ai: true, run: () => openCode() },
  { pl: "Kod: nowa sesja agenta", en: "Code: new session of the agent", ai: true, run: () => openCode(true) },
  { pl: "Kod: pliki agenta (instrukcje, umiejętności, polecenia)…", en: "Code: agent files (instructions, skills, commands)…", ai: true, run: () => void openAgentFiles() },
  { pl: "Mój zespół: praca zespołu agentów", en: "My team: the work of a team of agents", ai: true, run: () => openTeamPage() },
  { pl: "Mój zespół: nowa sesja zespołu", en: "My team: new session of a team", ai: true, run: () => openTeamPage(true) },
  { pl: "Mój zespół: zespoły agentów (członkowie, przepływ)…", en: "My team: teams of agents (members, flow)…", ai: true, run: () => openTeamsWindow() },
  { pl: "Kod: otwórz Claude w terminalu", en: "Code: open Claude in the terminal", ai: true, run: () => openClaudeInTerminal() },
  { pl: "Kod: wróć do ostatniej rozmowy z Claude w terminalu", en: "Code: go on with the last conversation with Claude in the terminal", ai: true, run: () => openClaudeInTerminal(undefined, true) },
  { pl: "Foldery: otwórz folder zamiast obecnych…", en: "Folders: open a folder instead of the current ones…", run: press("openProject") },
  { pl: "Foldery: dodaj folder…", en: "Folders: add a folder…", run: press("addProjectFolder") },
  { pl: "Foldery: zamknij wszystkie", en: "Folders: close all", run: press("closeProject") },
  { pl: "Git: zapisz wersję i wyślij (commit i push)", en: "Git: save a version and send it (commit and push)", run: () => showGitPanel(true) },
  { pl: "Git: pobierz zmiany innych (pull)", en: "Git: get changes from others (pull)", run: () => void pullChanges() },
  { pl: "Git: cała historia i gałęzie", en: "Git: full history and branches", run: () => void openGitHistory() },
  { pl: "Git: przełącz albo utwórz gałąź", en: "Git: switch or create a branch", run: showBranchChooser },
  { pl: "Git: utwórz repozytorium…", en: "Git: create a repository…", run: () => void createRepository() },
  { pl: "Git: klonuj repozytorium…", en: "Git: clone a repository…", run: () => void cloneRepository() },
  { pl: "Dyktowanie: zacznij lub zakończ", en: "Dictation: begin or end", shortcut: "Ctrl+Alt+M", run: () => toggleDictation() },
  { pl: "Pogrubienie", en: "Bold", shortcut: "Ctrl+B", run: () => wrapSelection("**", "**") },
  { pl: "Kursywa", en: "Italic", shortcut: "Ctrl+I", run: () => wrapSelection("*", "*") },
  { pl: "Przekreślenie", en: "Strikethrough", shortcut: "Ctrl+Shift+X", run: () => wrapSelection("~~", "~~") },
  { pl: "Nagłówek 1", en: "Heading 1", run: () => prefixLine("# ") },
  { pl: "Nagłówek 2", en: "Heading 2", run: () => prefixLine("## ") },
  { pl: "Nagłówek 3", en: "Heading 3", run: () => prefixLine("### ") },
  { pl: "Wstaw: obraz z pliku…", en: "Insert: an image from a file…", run: press("insertImage") },
  { pl: "Wstaw: zapis obrazu", en: "Insert: the code of an image", run: press("insertImageSnippet") },
  { pl: "Wstaw: tabela", en: "Insert: a table", run: press("insertTable") },
  { pl: "Wstaw: tabela z pliku CSV…", en: "Insert: a table from a CSV file…", run: insertTableFromCsv },
  { pl: "Wstaw: linia pozioma", en: "Insert: a horizontal line", run: () => insertAtCursor("\n---\n") },
  { pl: "Wstaw: diagram", en: "Insert: a diagram", run: () => void openMermaidEditor() },
  { pl: "Wstaw: wzór matematyczny", en: "Insert: a formula", run: () => void openMathEditor() },
  { pl: "Wstaw: gotowy fragment…", en: "Insert: a snippet…", run: () => snippetHooks.openDialog() },
  { pl: "Ustawienia: własne fragmenty", en: "Settings: your own snippets", run: () => openSettings("write") },
  { pl: "Wygląd: jasny", en: "Look: light", run: () => applyLook({ mode: "light" }) },
  { pl: "Wygląd: ciemny", en: "Look: dark", run: () => applyLook({ mode: "dark" }) },
  { pl: "Wygląd: jak w systemie", en: "Look: the same as the system", run: () => applyLook({ mode: "system" }) },
  { pl: "Wygląd: wysoki kontrast", en: "Look: high contrast", run: () => applyLook({ contrast: !look.contrast }) },
  { pl: "Ustawienia", en: "Settings", shortcut: "Ctrl+,", run: () => openSettings() },
  { pl: "Ustawienia: szerokości paneli od nowa", en: "Settings: reset the widths of the panels", run: press("resetLayout") },
  { pl: "Pomoc: jak to działa", en: "Help: how it works", run: show("helpDialog") },
  { pl: "Pomoc: skróty klawiszowe", en: "Help: keyboard shortcuts", run: show("shortcutsDialog") },
  { pl: "Pomoc: ściągawka (LaTeX, fragmenty, diagramy)", en: "Help: cheat sheet (LaTeX, snippets, diagrams)", run: show("cheatsheetDialog") },
  { pl: "Pomoc: co nowego", en: "Help: what is new", run: press("menuWhatsNew") },
  { pl: "Pomoc: sprawdź aktualizacje", en: "Help: check for updates", run: press("menuCheckUpdates") },
  { pl: "Pomoc: o programie", en: "Help: about the program", run: show("aboutDialog") },
];
