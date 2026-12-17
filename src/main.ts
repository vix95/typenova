/** Application composition root: wires the feature modules together and runs the boot sequence. */
import "./settings/pending-import";
import "./style.css";
import "katex/dist/katex.min.css";
import { initWorkspaceDom } from "./app/workspace-dom";
import { initEditorView, view } from "./editor/editor-view";
import { initTabInteractions } from "./documents/tab-interactions";
import { initTabDropTarget } from "./documents/tab-drop-target";
import { initGroups, restoreGroupsAtStartup } from "./documents/groups";
import { initSectionVisibility } from "./documents/section-visibility";
import { initAppVersion } from "./app/app-version";
import { initTabs, renderTabs, configureLanguageForTab, persistOpenSession } from "./documents/tabs";
import { initPreviewObservers } from "./preview/preview-observers";
import { initPreviewContextMenu } from "./preview/preview-context-menu";
import { initMediaViewer } from "./preview/media-viewer";
import { initPagePreview } from "./preview/page-preview";
import { initTreePreview } from "./preview/tree-preview";
import { initDataPreview } from "./data/data-preview";
import { initViewPositionPersistence, rememberViewPosition } from "./documents/view-position";
import { initOutline } from "./outline/outline";
import { initExportPrint } from "./preview/export-print";
import { initProjectBindings, initProjectRestore } from "./project/project-bindings";
import { initProjectTreeSync } from "./project/project-tree-sync";
import { initExternalDrop } from "./app/external-drop";
import { initMenuBindings, initStatusDetails } from "./app/menu-bindings";
import { initSearch } from "./app/command-palette";
import { initSettingsWindow } from "./app/settings-nav";
import { initViewMode } from "./app/view-mode";
import { initWindowControls } from "./app/window-controls";
import { initWriterMode } from "./writer/writer-mode";
import { initPreviewCommands } from "./preview/preview-commands";
import { initPopMenus } from "./ui/pop-menu";
import { initChoices } from "./ui/choice";
import { initSelectionBubble } from "./editor/selection-bubble";
import { initSlashMenu } from "./editor/slash-menu";
import { initProjectTreeFocus } from "./project/project-tree-focus";
import { initGraphState } from "./graph-ui/graph-state";
import { initFilterPanel } from "./graph-ui/filter-panel";
import { initGraphControls } from "./graph-ui/graph-controls";
import { initPreviewResizer } from "./graph-ui/preview-resizer";
import { initGraphInteractions } from "./graph-ui/graph-interactions";
import { initSidebarBindings } from "./app/sidebar";
import { initToolbarBindings } from "./app/toolbar-bindings";
import { initMathEditor } from "./editor/math-editor";
import { initMermaidEditor } from "./editor/mermaid-editor";
import { initGitHistory } from "./git-ui/git-history";
import { initFormatStatus } from "./documents/format-status";
import { initFormatCommand } from "./editor/format-command";
import { initLaunchPaths } from "./app/launch-paths";
import { initToolbarLayout } from "./layout/toolbar-layout";
import { initSettingsBindings } from "./app/settings-bindings";
import { initImageInsert } from "./editor/image-insert";
import { initImagePaste } from "./editor/image-paste";
import { initPaneResize } from "./layout/pane-resize";
import { initScrollSync } from "./editor/scroll-sync";
import { initGlobalBindings, initDismissBindings, initNativeContextMenuGuard, initBrowserShortcutGuard } from "./app/global-bindings";
import { initExternalLinks } from "./app/external-links";
import { initTranslatableText, initLanguage } from "./i18n/language";
import { initTooltips } from "./ui/tooltip";
import { initEditorContextMenu } from "./editor/context-menu";
import { initDialogLabels } from "./ui/dialogs";
import { initCustomSelects } from "./ui/custom-select";
import { initDocumentMargin } from "./editor/document-margin";
import { setupImageHoverPreview } from "./editor/image-hover";
import { documentState } from "./documents/document-state";
import { updateStats } from "./documents/document-stats";
import { initLook } from "./layout/appearance";
import { applyWidths } from "./layout/layout";
import { syncPreviewForActiveDocument, guardStartup } from "./preview/preview-scheduler";
import { restoreOpenSessionAtStartup, offerRecovery } from "./documents/recovery";
import { initBookmarkSidebar } from "./app/bookmark-sidebar";
import { initHighlightMenu } from "./app/highlight-menu";
import { initHighlightSidebar } from "./app/highlight-sidebar";
import { initWhitespaceToggle } from "./app/whitespace-toggle";
import { initAiSettingsBindings } from "./app/ai-settings-bindings";
import { initChatPanel } from "./ai/chat-panel";
import { initSpellSettings } from "./spelling/spell-options";
import { initBookmarks } from "./editor/bookmarks";
import { initHighlights } from "./editor/highlights";
import { initTerminals } from "./terminal/terminal-panel";
import { initStartPage } from "./start/start-page";
import { initCodePage } from "./agent/code-page";
// Boot sequence. The order below is the original top-level execution order of the pre-0.5.113 monolithic main.ts; event-listener registration order is behaviour.
// DOM scaffolding
initWorkspaceDom();
// Editor
initEditorView();
setupImageHoverPreview();
document.documentElement.lang = "pl";
documentState.savedText = view.state.doc.toString();
documentState.tabs = [{ id: `tab-${documentState.tabSequence++}`, path: null, label: documentState.untitledLabel, state: view.state, savedText: documentState.savedText, dirty: false }];
documentState.activeTabId = documentState.tabs[0].id;
documentState.performanceMode = view.state.doc.length >= 1_000_000;
renderTabs();
void configureLanguageForTab(documentState.tabs[0]);
updateStats();
initLook();
applyWidths();
syncPreviewForActiveDocument();
guardStartup();
// Bookmarks and highlights are loaded before any tab (or the restored session) is shown
initBookmarks();
initHighlights();
// Document tabs
initTabs();
initTabInteractions();
initTabDropTarget();
initGroups();

// Preview
initPreviewObservers();
initPreviewContextMenu();
initMediaViewer();
initPagePreview();
initTreePreview();
initDataPreview();
initViewPositionPersistence();
initPreviewCommands();
initOutline();
initDocumentMargin();
initSectionVisibility();
initAppVersion();
initExportPrint();
// Project tree and menu bindings
initProjectBindings();
initProjectTreeSync();
initExternalDrop();
initMenuBindings();
initStatusDetails();
initBookmarkSidebar();
initHighlightMenu();
initHighlightSidebar();
initWhitespaceToggle();
initAiSettingsBindings();
initChatPanel();
initSpellSettings();
initProjectRestore();
initProjectTreeFocus();
// Section graph
initGraphState();
initFilterPanel();
initGraphControls();
initPreviewResizer();
initGraphInteractions();
// Sidebar, toolbar and settings
initSidebarBindings();
initToolbarBindings();
initMathEditor();
initMermaidEditor();
initGitHistory();
initFormatStatus();
initFormatCommand();
initLaunchPaths();
initToolbarLayout();
initWindowControls();
initSettingsWindow();
initSettingsBindings();
initImageInsert();
initImagePaste();
// Panes and scrolling
initPaneResize();
initScrollSync();
// Global listeners
initPopMenus();
initSearch();
initSelectionBubble();
initSlashMenu();
initGlobalBindings();
initTerminals();
initStartPage();
initCodePage();
// The way the document is shown comes after the terminals, which may take the place of the editor
initViewMode();
initWriterMode();
// Session restore and unload handling
void (async () => {
  await restoreOpenSessionAtStartup();
  restoreGroupsAtStartup();
  await offerRecovery();
})();
// No "reload the site?" question from the web view: the session is stored and unsaved text is offered back by the recovery.
window.addEventListener("beforeunload", () => {
  const active = documentState.tabs.find(tab => tab.id === documentState.activeTabId);
  if (active && documentState.startupSessionReady) rememberViewPosition(active);
  persistOpenSession();
});
// External links, language, tooltips, context menus and dialogs
initExternalLinks();
initDismissBindings();
initTranslatableText();
initLanguage();
initTooltips();
initNativeContextMenuGuard();
initBrowserShortcutGuard();
initEditorContextMenu();
initDialogLabels();
// Custom selects and choices wrap the final DOM, so they run last
initChoices();
initCustomSelects();
