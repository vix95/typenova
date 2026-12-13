/** Settings dialog controls (theme, auto-save, wrapping, line numbers, minimap, fonts, welcome) and help dialogs. */
import { installWhatsNew } from "./whats-new";
import { installEmptyWorkspace } from "../documents/empty-workspace";
import { installUpdater } from "../updates/updater";
import { aiEnabled, setAiEnabled } from "../ai/ai-enabled";
import { followActiveDocument, revealActiveDocument, setFollowActiveDocument } from "../project/reveal-active-document";
import { $ } from "./dom";
import { documentState } from "../documents/document-state";
import { renderRecentFiles } from "../documents/file-actions";
import { cancelAutoSave, scheduleAutoSave } from "../documents/save-document";
import { bookmarkFilesEnabled } from "../editor/bookmark-files";
import { autoRenameLinksEnabled, setAutoRenameLinks } from "../documents/link-rename-apply";
import { hideOwnFilesEnabled, setHideOwnFiles } from "../project/own-files-setting";
import { refreshProjectTree } from "../project/project-tree-sync";
import { applyBookmarkFilesSetting } from "../editor/bookmarks";
import { applyHighlightFilesSetting } from "../editor/highlights";
import { insertAtCursor } from "../editor/editing-commands";
import { minimapState, scheduleMinimapDraw, updateMinimapLayout } from "../editor/minimap";
import { scrollSyncIdleTimer, scrollSyncState, syncPreviewToEditor } from "../editor/scroll-sync";
import { langText } from "../i18n/language";
import { applyFontSize, applyTheme, lineNumbersEnabled, setLineNumbers, setWrapping } from "../layout/appearance";
import { applyWidths, layoutState, preferences, saveWidths } from "../layout/layout";
import { applyOutlineCollapse, collapsedHeadings, outlineHeadings, persistCollapsed } from "../outline/outline";

const lineNumbersToggle = $("lineNumbersToggle") as HTMLInputElement;
const minimapToggle = $("minimapToggle") as HTMLInputElement;
const showWelcomeWhenNoSessionToggle = $("showWelcomeWhenNoSessionToggle") as HTMLInputElement;
const editorFontSizeSelect = $("editorFontSizeSelect") as HTMLSelectElement;
const previewFontSizeSelect = $("previewFontSizeSelect") as HTMLSelectElement;

export function initSettingsBindings(): void {
  $("themeSelect").addEventListener("change", (e: Event) => applyTheme((e.target as HTMLSelectElement).value));
  $<HTMLInputElement>("autoSaveToggle").checked = localStorage.getItem("typenova.autoSave") === "true";
  $("autoSaveToggle").addEventListener("change", (e: Event) => { const enabled = (e.target as HTMLInputElement).checked; localStorage.setItem("typenova.autoSave", String(enabled)); if (enabled) { scheduleAutoSave(); $("statusText").textContent = documentState.currentPath ? langText("Automatyczny zapis włączony", "Auto-save enabled") : langText("Zapisz dokument raz, aby aktywować automatyczny zapis", "Save the document once to enable auto-save"); } else { cancelAutoSave(); $("statusText").textContent = langText("Automatyczny zapis wyłączony", "Auto-save disabled"); } });
  renderRecentFiles();
  $<HTMLInputElement>("aiEnabledToggle").checked = aiEnabled();
  $("aiEnabledToggle").addEventListener("change", (e: Event) => setAiEnabled((e.target as HTMLInputElement).checked));
  $<HTMLInputElement>("treeFollowToggle").checked = followActiveDocument();
  $("treeFollowToggle").addEventListener("change", (e: Event) => { setFollowActiveDocument((e.target as HTMLInputElement).checked); if (followActiveDocument()) void revealActiveDocument(); });
  $<HTMLInputElement>("wrapToggle").checked = localStorage.getItem("typenova.wrap") === "true";
  $("wrapToggle").addEventListener("change", (e: Event) => setWrapping((e.target as HTMLInputElement).checked));
  lineNumbersToggle.checked = lineNumbersEnabled;
  lineNumbersToggle.addEventListener("change", (e: Event) => setLineNumbers((e.target as HTMLInputElement).checked));
  minimapToggle.checked = minimapState.minimapEnabled;
  minimapToggle.addEventListener("change", (e: Event) => {
    minimapState.minimapEnabled = (e.target as HTMLInputElement).checked;
    localStorage.setItem("typenova.minimap", String(minimapState.minimapEnabled));
    updateMinimapLayout();
    scheduleMinimapDraw();
  });
  showWelcomeWhenNoSessionToggle.checked = localStorage.getItem("typenova.showWelcomeWhenNoSession") === "true";
  showWelcomeWhenNoSessionToggle.addEventListener("change", (event: Event) => {
    const enabled = (event.target as HTMLInputElement).checked;
    localStorage.setItem("typenova.showWelcomeWhenNoSession", String(enabled));
    $("statusText").textContent = enabled
      ? langText("Welcome.md pojawi się przy następnym uruchomieniu, jeśli nie będzie plików do przywrócenia.", "Welcome.md will appear on next launch if there are no files to restore.")
      : langText("Przy braku plików do przywrócenia otworzy się pusty Untitled.md.", "If there are no files to restore, a blank Untitled.md will open.");
  });
  const autoRenameLinksToggle = $<HTMLInputElement>("autoRenameLinksToggle");
  autoRenameLinksToggle.checked = autoRenameLinksEnabled();
  autoRenameLinksToggle.addEventListener("change", (event: Event) => {
    const enabled = (event.target as HTMLInputElement).checked;
    setAutoRenameLinks(enabled);
    $("statusText").textContent = enabled
      ? langText("Linki do nagłówka będą zmieniane automatycznie, gdy zmienisz jego nazwę.", "Links to a heading will be changed automatically when you rename it.")
      : langText("Linki nie będą zmieniane po zmianie nagłówka.", "Links will not be changed when a heading is renamed.");
  });
  const bookmarkFilesToggle = $<HTMLInputElement>("bookmarkFilesToggle");
  bookmarkFilesToggle.checked = bookmarkFilesEnabled();
  bookmarkFilesToggle.addEventListener("change", (event: Event) => {
    const enabled = (event.target as HTMLInputElement).checked;
    applyBookmarkFilesSetting(enabled);
    applyHighlightFilesSetting(enabled);
    $("statusText").textContent = enabled
      ? langText("Zakładki i wyróżnienia będą zapisywane w pliku .config.json obok dokumentu Markdown.", "Bookmarks and highlights will be saved in a .config.json file next to the Markdown document.")
      : langText("Zakładki i wyróżnienia zostają tylko w programie. Istniejące pliki .config.json nie są zmieniane.", "Bookmarks and highlights stay only in the program. Existing .config.json files are left unchanged.");
  });
  const hideOwnFilesToggle = $<HTMLInputElement>("hideOwnFilesToggle");
  hideOwnFilesToggle.checked = hideOwnFilesEnabled();
  hideOwnFilesToggle.addEventListener("change", (event: Event) => {
    const enabled = (event.target as HTMLInputElement).checked;
    setHideOwnFiles(enabled);
    void refreshProjectTree();
    $("statusText").textContent = enabled
      ? langText("Pliki TypeNova są ukryte w drzewie projektu.", "TypeNova's files are hidden in the project tree.")
      : langText("Pliki TypeNova są widoczne w drzewie projektu.", "TypeNova's files are shown in the project tree.");
  });
  applyFontSize("editor", localStorage.getItem("typenova.editorFontSize") || "small", false);
  applyFontSize("preview", localStorage.getItem("typenova.previewFontSize") || "small", false);
  editorFontSizeSelect.addEventListener("change", (event: Event) => applyFontSize("editor", (event.target as HTMLSelectElement).value));
  previewFontSizeSelect.addEventListener("change", (event: Event) => applyFontSize("preview", (event.target as HTMLSelectElement).value));
  $<HTMLInputElement>("syncToggle").checked = scrollSyncState.syncScroll;
  $("syncToggle").addEventListener("change", (e: Event) => { scrollSyncState.syncScroll = (e.target as HTMLInputElement).checked; localStorage.setItem("typenova.syncScroll", String(scrollSyncState.syncScroll)); if (!scrollSyncState.syncScroll) { window.clearTimeout(scrollSyncIdleTimer); scrollSyncState.scrollSyncOwner = null; scrollSyncState.expectedPreviewScrollTop = null; scrollSyncState.expectedEditorScrollTop = null; } else requestAnimationFrame(() => syncPreviewToEditor()); });
  $("collapseAll").addEventListener("click", () => { outlineHeadings.forEach((h, i) => { if (i + 1 < outlineHeadings.length && outlineHeadings[i + 1].level > h.level) collapsedHeadings.add(h.key); }); persistCollapsed(); applyOutlineCollapse(); });
  $("expandAll").addEventListener("click", () => { collapsedHeadings.clear(); persistCollapsed(); applyOutlineCollapse(); });
  $("resetLayout").addEventListener("click", () => { layoutState.savedWidthRatios = null; const w = ($("layout") as HTMLElement).getBoundingClientRect().width; const usable = Math.max(1, w - 10); Object.assign(preferences, { outline: Math.round(usable * .20), editor: Math.round(usable * .49), preview: Math.round(usable * .31) }); applyWidths(); saveWidths(); });
  $("helpOpen").addEventListener("click", () => ($("helpDialog") as HTMLDialogElement).showModal());
  $("helpClose").addEventListener("click", () => ($("helpDialog") as HTMLDialogElement).close());
  $("shortcutsOpen").addEventListener("click", () => ($("shortcutsDialog") as HTMLDialogElement).showModal());
  $("shortcutsClose").addEventListener("click", () => ($("shortcutsDialog") as HTMLDialogElement).close());
  $("aboutOpen").addEventListener("click", () => ($("aboutDialog") as HTMLDialogElement).showModal());
  $("aboutClose").addEventListener("click", () => ($("aboutDialog") as HTMLDialogElement).close());
  installWhatsNew();
  installEmptyWorkspace();
  installUpdater();
  $("cheatsheetOpen").addEventListener("click", () => ($("cheatsheetDialog") as HTMLDialogElement).showModal());
  $("helpCheatsheet").addEventListener("click", () => { ($("helpDialog") as HTMLDialogElement).close(); ($("cheatsheetDialog") as HTMLDialogElement).showModal(); });
  $("cheatsheetClose").addEventListener("click", () => ($("cheatsheetDialog") as HTMLDialogElement).close());
  $("insertImageSnippet").addEventListener("click", () => insertAtCursor("![Alt text](./path/to/image.png)"));
}
