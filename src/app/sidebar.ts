/** The side panel with its three views (the files, the document in use, the changes) and the map of links, one of the pages that take the place of the document (`pages.ts`). The lists of all bookmarks and of all highlights are opened from the view of the document and belong to it. */
import { installSideFold } from "./side-fold";
import { installBrokenLinks } from "../documents/broken-links";
import { installTags } from "../search/tags-dialog";
import { installReplace } from "../search/replace-dialog";
import { $ } from "./dom";
import { documentState } from "../documents/document-state";
import { view } from "../editor/editor-view";
import { renderGraph } from "../graph-ui/graph-renderer";
import { graphUi } from "../graph-ui/graph-state";
import { buildGraph } from "../graph-ui/indexing";
import { restoreGraphPreviewRenderer } from "../graph-ui/preview-host";
import { selectGraphSection } from "../graph-ui/selection";
import { langText } from "../i18n/language";
import { applyWidths } from "../layout/layout";
import { installBacklinks } from "../outline/backlinks-panel";
import { installDocumentMarksList } from "../outline/document-marks-list";
import { outlineState, renderOutlineWindow } from "../outline/outline";
import { installPopMenu } from "../ui/pop-menu";
import { onPageChanged, registerPage, showPage, shownPage } from "./pages";
import { onViewModeChanged, syncModeSwitch } from "./view-mode";

export type SidebarTab = "files" | "document" | "bookmarks" | "highlights" | "git";
/** Which of the three buttons a view belongs to. */
const BUTTON_OF: Record<SidebarTab, string> = { files: "sidebarFilesTab", document: "sidebarDocumentTab", bookmarks: "sidebarDocumentTab", highlights: "sidebarDocumentTab", git: "sidebarChangesTab" };
const VIEW_OF: Record<SidebarTab, string> = { files: "filesView", document: "documentView", bookmarks: "bookmarksView", highlights: "highlightsView", git: "gitView" };
const TAB_KEY = "typenova.sidebarTab";

export let activeSidebarTab: SidebarTab = "files";

const tabListeners: ((tab: SidebarTab) => void)[] = [];
export function onSidebarTab(listener: (tab: SidebarTab) => void): void { tabListeners.push(listener); }

export function setSidebarTab(tab: SidebarTab): void {
  activeSidebarTab = tab;
  for (const name of Object.keys(VIEW_OF) as SidebarTab[]) $(VIEW_OF[name]).hidden = name !== tab;
  syncViews();
  if (tab === "document") renderOutlineWindow(true);
  if (tab === "files" || tab === "document" || tab === "git") { try { localStorage.setItem(TAB_KEY, tab); } catch { /* the view is just not remembered */ } }
  for (const listener of tabListeners) listener(tab);
}

/** Shows a view of the panel, also when the panel is hidden. */
export function openSidebarTab(tab: SidebarTab): void {
  if (!outlineState.outlineVisible) showSidebar();
  setSidebarTab(tab);
}

export function showSidebar(): void { setSidebarVisible(true); }
export function hideSidebar(): void { setSidebarVisible(false); }
export function toggleSidebar(): void { setSidebarVisible(!outlineState.outlineVisible); }

function setSidebarVisible(visible: boolean): void {
  outlineState.outlineVisible = visible;
  document.body.classList.toggle("side-hidden", !visible);
  syncViews();
  applyWidths();
  view.requestMeasure();
}

// ---- The map of links

export const graphShown = (): boolean => shownPage() === "map";

/** Shows the map, or with false the document again, whatever page is in its place. */
export const showGraph = (shown: boolean): void => showPage(shown ? "map" : null);

function mapHidden(): void {
  restoreGraphPreviewRenderer();
  graphUi.graphAmbientMotionStop?.();
  graphUi.graphAmbientMotionStop = null;
}

function mapShown(): void {
  graphUi.graphAutoFitNextRender = true;
  graphUi.graphAnimateNextRender = true;
  if (documentState.projectRoot && !graphUi.graphSections.length) void buildGraph();
  requestAnimationFrame(drawGraphAgain);
}

/** The map takes the preview for the section that was chosen in it; on the way back from the editor it has to take it again. */
function drawGraphAgain(): void {
  if (!graphShown()) return;
  const chosen = graphUi.selectedGraphSection && graphUi.graphSections.find(item => item.id === graphUi.selectedGraphSection!.id);
  if (chosen) selectGraphSection(chosen);
  else if (graphUi.graphSections.length) renderGraph();
  $("brainFilter").focus({ preventScroll: true });
}

// ---- The buttons

const viewButtons = (): HTMLButtonElement[] => Array.from($("views").querySelectorAll<HTMLButtonElement>("button[data-view]"));

function label(id: string, text: string): void {
  const button = $(id);
  button.dataset.tooltip = text;
  button.setAttribute("aria-label", text);
}

function syncViews(): void {
  for (const button of viewButtons()) button.setAttribute("aria-pressed", String(button.id === BUTTON_OF[activeSidebarTab]));
  const open = outlineState.outlineVisible;
  $("sidebarToggle").setAttribute("aria-expanded", String(open));
  label("sidebarToggle", open ? langText("Ukryj panel boczny", "Hide the side panel") : langText("Pokaż panel boczny", "Show the side panel"));
}

function labels(): void {
  $("views").setAttribute("aria-label", langText("Widoki panelu bocznego", "Views of the side panel"));
  label("sidebarFilesTab", langText("Pliki: foldery z notatkami", "Files: the folders with your notes"));
  label("sidebarDocumentTab", langText("Dokument: spis treści, zakładki i linki", "Document: table of contents, bookmarks and links"));
  label("sidebarChangesTab", langText("Zmiany: zapisz wersję i wyślij", "Changes: save a version and send it"));
  label("sidebarMapTab", langText("Mapa powiązań między notatkami", "Map of the links between the notes"));
  label("sidebarGitHistory", langText("Historia Git: graf wersji, gałęzie i szczegóły", "Git history: the graph of versions, branches and details"));
  label("viewMore", langText("Więcej poleceń tego widoku", "More commands of this view"));
  $("viewMoreMenu").setAttribute("aria-label", langText("Więcej poleceń tego widoku", "More commands of this view"));
  syncViews();
}

/** The arrows move between the three views. */
function moveFocus(event: KeyboardEvent): void {
  const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  const buttons = viewButtons(), at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (!step || at < 0) return;
  event.preventDefault();
  buttons[(at + step + buttons.length) % buttons.length].focus();
}

/** The menu of the panel holds the commands of the view that is shown. */
function showCommandsOfView(): void {
  const of = activeSidebarTab === "files" || activeSidebarTab === "git" ? activeSidebarTab : "document";
  for (const item of $("viewMoreMenu").querySelectorAll<HTMLElement>("[data-of]")) item.hidden = item.dataset.of !== of;
}

export function initSidebarBindings(): void {
  installSideFold();
  installBacklinks();
  installDocumentMarksList();
  installPopMenu($("viewMore"), $("viewMoreMenu"), showCommandsOfView);
  installBrokenLinks();
  installReplace();
  installTags();
  labels();
  document.addEventListener("typenova:language-changed", labels);
  $("views").addEventListener("keydown", moveFocus);
  for (const button of viewButtons()) button.addEventListener("click", () => setSidebarTab(button.dataset.view as SidebarTab));
  registerPage("map", { element: "brainView", button: "sidebarMapTab", shown: mapShown, hidden: mapHidden });
  onPageChanged(syncModeSwitch);
  // A way of working with the document shows the document.
  onViewModeChanged(() => showGraph(false));
  $("sidebarToggle").addEventListener("click", toggleSidebar);
  const last = localStorage.getItem(TAB_KEY);
  setSidebarTab(last === "document" || last === "git" ? last : "files");
}
