/** Language switching: DOM text translation and the `langText` helper. */
import { $ } from "../app/dom";
import { documentMode, lastWordCount } from "../documents/document-stats";
import { renderRecentFiles } from "../documents/file-actions";
import { view } from "../editor/editor-view";
import { renderGraphFilterTree, syncGraphFilesButton } from "../graph-ui/filter-panel";
import { syncGraph3dButton, syncGraphColorModeButton, syncGraphLabelsButton, syncGraphMenuButton, syncGraphMotionButton } from "../graph-ui/graph-controls";
import { syncGraphSearchClear } from "../graph-ui/graph-interactions";
import { graphUi } from "../graph-ui/graph-state";
import { syncGraphPreviewResizer } from "../graph-ui/preview-resizer";
import { renderGraphTree } from "../graph-ui/tree-renderer";
import { syncGraphVisualModeUI } from "../graph-ui/visual-mode";
import { translations } from "./translations";
import { scheduleToolbarLayout } from "../layout/toolbar-layout";
import { relabelUnavailableImages } from "../preview/code-blocks";
import { schedulePreview, syncPreviewForActiveDocument } from "../preview/preview-scheduler";
import { previewState } from "../preview/preview-state";
import { syncAllCustomSelectControls } from "../ui/custom-select";

// Language selection: translate from stable Polish source labels on every change.
const languageSelect = $("languageSelect") as HTMLSelectElement;
const baseTextNodes = new WeakMap<Text, string>();
const translatableTextNodes: Text[] = [];
function effectiveLanguage(choice: string) { return choice === "auto" ? ((navigator.language || "en").toLowerCase().startsWith("pl") ? "pl" : "en") : choice; }
function applyLanguage(choice: string) {
  const lang = effectiveLanguage(choice); document.documentElement.lang = lang; document.documentElement.dataset.language = lang; localStorage.setItem("typenova.language", choice);
  // Explicitly localized labels use data-pl/data-en; this avoids destructive textContent rewrites.
  document.querySelectorAll<HTMLElement>("[data-pl][data-en]").forEach(el => { el.textContent = el.dataset[lang] || el.dataset.pl || ""; });
  const insertImageButton = $("insertImage"); if (insertImageButton) { insertImageButton.title = lang === "en" ? "Insert image" : "Wstaw grafikę"; insertImageButton.setAttribute("aria-label", insertImageButton.title); }

  const en = lang === "en";
  const graphFilter = $("brainFilter") as HTMLInputElement | null;
  if (graphFilter) { graphFilter.placeholder = en ? (graphFilter.dataset.placeholderEn || "Filter sections and files…") : (graphFilter.dataset.placeholderPl || "Filtruj sekcje i pliki…"); graphFilter.setAttribute("aria-label", graphFilter.placeholder); graphFilter.dataset.tooltip = en ? "Search the headings and files on the map" : "Szukaj nagłówków i plików na mapie"; graphFilter.removeAttribute("title"); graphFilter.autocomplete = "off"; graphFilter.setAttribute("name", "typenova-graph-query-ignore-autofill"); graphFilter.setAttribute("data-form-type", "other"); graphFilter.setAttribute("data-lpignore", "true"); graphFilter.setAttribute("data-1p-ignore", "true"); graphFilter.setAttribute("data-bwignore", "true"); }
  const graphClear = $("brainFilterClear") as HTMLButtonElement | null; if (graphClear) { const label = en ? "Clear the search" : "Wyczyść wyszukiwanie"; graphClear.dataset.tooltip = label; graphClear.setAttribute("aria-label", label); graphClear.removeAttribute("title"); }
  const graphSearchForm = $("brainSearchForm") as HTMLFormElement | null; if (graphSearchForm) { graphSearchForm.setAttribute("aria-label", en ? "Search on the map" : "Szukaj na mapie"); graphSearchForm.setAttribute("autocomplete", "off"); }
  const graphExit = $("brainExit") as HTMLButtonElement | null;
  if (graphExit) { const label = en ? "Close the map" : "Zamknij mapę"; graphExit.dataset.tooltip = label; graphExit.removeAttribute("title"); graphExit.setAttribute("aria-label", label); }
  const graphFilterButton = $("brainFilesButton") as HTMLButtonElement | null;
  if (graphFilterButton) { graphFilterButton.dataset.tooltip = en ? "Choose the files and folders on the map" : "Wybierz pliki i foldery na mapie"; graphFilterButton.removeAttribute("title"); }
  const filterPanelElement = $("brainFilterPanel");
  if (filterPanelElement) filterPanelElement.setAttribute("aria-label", en ? "Files and folders on the map" : "Pliki i foldery na mapie");
  const graphFilterTree = $("brainFilesList");
  if (graphFilterTree) graphFilterTree.setAttribute("aria-label", en ? "Files and folders on the map" : "Pliki i foldery na mapie");
  const filterTreeSearch = $("brainFilesSearch") as HTMLInputElement | null;
  if (filterTreeSearch) { filterTreeSearch.placeholder = en ? (filterTreeSearch.dataset.placeholderEn || "Find a file or folder…") : (filterTreeSearch.dataset.placeholderPl || "Szukaj pliku lub folderu…"); filterTreeSearch.setAttribute("aria-label", filterTreeSearch.placeholder); filterTreeSearch.dataset.tooltip = en ? "Search files and folders" : "Szukaj plików i folderów"; }
  const filterTreeSearchClear = $("brainFilesSearchClear") as HTMLButtonElement | null;
  if (filterTreeSearchClear) { const label = en ? "Clear document and folder search" : "Wyczyść wyszukiwanie dokumentów i katalogów"; filterTreeSearchClear.setAttribute("aria-label", label); filterTreeSearchClear.dataset.tooltip = label; }
  const closeGraphFilters = $("brainCloseFiltersButton") as HTMLButtonElement | null;
  if (closeGraphFilters) { const label = en ? "Close the filters" : "Zamknij filtry"; closeGraphFilters.dataset.tooltip = label; closeGraphFilters.setAttribute("aria-label", label); closeGraphFilters.removeAttribute("title"); }
  const closeRelatedSections = $("brainCloseRelatedButton") as HTMLButtonElement | null;
  if (closeRelatedSections) { const label = en ? "Close related sections" : "Zamknij powiązane sekcje"; closeRelatedSections.dataset.tooltip = label; closeRelatedSections.setAttribute("aria-label", label); closeRelatedSections.removeAttribute("title"); }
  syncGraphMenuButton();
  if (graphUi.graphAvailableFiles.length) renderGraphFilterTree(); else syncGraphFilesButton();
  const focusHint = document.getElementById("focusHint") as HTMLButtonElement | null;
  if (focusHint) {
    focusHint.textContent = en ? "Focus mode · press Esc to exit" : "Tryb skupienia · Esc, aby wyjść";
    focusHint.title = en ? "Exit focus mode (Esc)" : "Wyjdź z trybu skupienia (Esc)";
  }
  renderRecentFiles();
  const focusToggle = $("focusToggle") as HTMLInputElement | null; if (focusToggle) focusToggle.setAttribute("aria-label", en ? "Focus mode" : "Tryb skupienia");
  // Translate original static text nodes without destroying nested markup or keyboard hints.
  const englishToPolish = new Map<string, string>(Object.entries(translations).map(([polish, englishText]) => [englishText.trim(), polish.trim()]));
  for (const text of translatableTextNodes) {
    if (!text.isConnected) continue;
    const original = baseTextNodes.get(text) ?? text.data;
    const trimmed = original.trim();
    if (!trimmed) continue;
    const localized = en ? (translations[trimmed]?.trim() || trimmed) : (englishToPolish.get(trimmed) || trimmed);
    text.data = original.replace(trimmed, () => localized);
  }
  document.querySelectorAll<HTMLElement>("[title],[data-tooltip],[aria-label]").forEach(el => {
    for (const attr of ["data-tooltip", "title", "aria-label"]) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      const trimmed = value.trim();
      const translated = en ? translations[trimmed] : englishToPolish.get(trimmed);
      if (translated) el.setAttribute(attr, value.replace(trimmed, translated.trim()));
    }
  });
  // Context-menu labels and heading levels are explicit, so all six headings are available in both languages.
  document.querySelectorAll<HTMLButtonElement>("#editorContextMenu button[data-context]").forEach(button => { const key = button.dataset.context || ""; const labels: Record<string, [string, string]> = { bold: ["Pogrubienie", "Bold"], italic: ["Kursywa", "Italic"], strike: ["Przekreślenie", "Strikethrough"], h1: ["Nagłówek H1", "Heading H1"], h2: ["Nagłówek H2", "Heading H2"], h3: ["Nagłówek H3", "Heading H3"], h4: ["Nagłówek H4", "Heading H4"], h5: ["Nagłówek H5", "Heading H5"], h6: ["Nagłówek H6", "Heading H6"], code: ["Kod inline", "Inline code"], fence: ["Blok kodu", "Code block"], link: ["Wstaw link", "Insert link"], quote: ["Cytat", "Quote"], list: ["Lista", "List"], copy: ["Kopiuj", "Copy"], cut: ["Wytnij", "Cut"], paste: ["Wklej", "Paste"], selectAll: ["Zaznacz wszystko", "Select all"], bookmark: ["Dodaj lub usuń zakładkę", "Toggle bookmark"], bookmarkNote: ["Zakładka: nazwa i notatka…", "Bookmark: name and note…"], askClaude: ["Zapytaj AI…", "Ask AI…"], highlight: ["Wyróżnij zaznaczenie", "Highlight selection"], highlightNote: ["Wyróżnienie: kolor, grupa, notatka…", "Highlight: colour, group, note…"] }; const shortcuts: Record<string, string> = { bold: "Ctrl+B", italic: "Ctrl+I", strike: "Ctrl+Shift+X", copy: "Ctrl+C", cut: "Ctrl+X", paste: "Ctrl+V", selectAll: "Ctrl+A", bookmark: "Ctrl+F2", askClaude: "Ctrl+Shift+A", highlight: "Ctrl+Shift+H" }; const label = labels[key]; if (label) { const existingKbd = button.querySelector("kbd"); button.textContent = label[en ? 1 : 0]; if (key.startsWith("bookmark") || key === "askClaude" || key.startsWith("highlight")) button.dataset.tooltip = label[en ? 1 : 0] + (shortcuts[key] ? ` (${shortcuts[key]})` : ""); const shortcut = shortcuts[key]; if (shortcut) { const badge = existingKbd || document.createElement("kbd"); badge.textContent = shortcut; button.append(badge); } } });
  // Translate editor/document status and toolbar titles as well.
  const wordCount = $("wordCount"); if (wordCount) wordCount.textContent = en ? `${lastWordCount.toLocaleString("en-US")} words` : `${lastWordCount.toLocaleString("pl-PL")} słów`;
  const characterCount = $("characterCount"); if (characterCount) characterCount.textContent = en ? `${view.state.doc.length.toLocaleString("en-US")} characters` : `${view.state.doc.length.toLocaleString("pl-PL")} znaków`;
  scheduleToolbarLayout();
  syncPreviewForActiveDocument();
  syncAllCustomSelectControls();
  syncGraphMotionButton(); syncGraphLabelsButton(); syncGraph3dButton(); syncGraphColorModeButton(); syncGraphFilesButton(); syncGraphPreviewResizer(); syncGraphVisualModeUI(); syncGraphSearchClear();
  relabelUnavailableImages();
  if (documentMode() === "notebook" && previewState.previewVisible) schedulePreview();
  document.dispatchEvent(new CustomEvent("typenova:language-changed"));
}
export function langText(plText: string, enText: string) { return document.documentElement.lang === "en" ? enText : plText; }

export function initTranslatableText(): void {
  { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node: Node | null; while ((node = walker.nextNode())) { const text = node as Text; baseTextNodes.set(text, text.data); translatableTextNodes.push(text); } }
}

export function initLanguage(): void {
  languageSelect.value = localStorage.getItem("typenova.language") || "en";
  applyLanguage(languageSelect.value);
  languageSelect.addEventListener("change", () => { applyLanguage(languageSelect.value); if (graphUi.graphVisualMode === "tree" && document.body.classList.contains("graph-mode")) renderGraphTree(); });
}
