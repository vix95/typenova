/** The views of the side panel (files, table of contents, open documents, bookmarks, highlights, Git) and the graph, chosen on the vertical bar at the left edge of the window; a click on the view that is shown hides the panel. */
import { $ } from "./dom";
import { installBacklinks } from "../outline/backlinks-panel";
import { documentState } from "../documents/document-state";
import { view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { renderGraph } from "../graph-ui/graph-renderer";
import { graphUi } from "../graph-ui/graph-state";
import { buildGraph } from "../graph-ui/indexing";
import { restoreGraphPreviewRenderer } from "../graph-ui/preview-host";
import { selectGraphSection } from "../graph-ui/selection";
import { updateGraphWorkspaceTop } from "../graph-ui/workspace-layout";
import { applyWidths } from "../layout/layout";
import { installOpenDocumentsView } from "../layout/open-documents-view";
import { outlineState, renderOutlineWindow } from "../outline/outline";

type SidebarTab = "files" | "outline" | "brain" | "bookmarks" | "highlights" | "git" | "open";
export let activeSidebarTab: SidebarTab = "files";
export let previousSidebarTab: "files" | "outline" = "files";
export function setSidebarTab(tab: SidebarTab) {
  if (tab !== "brain") restoreGraphPreviewRenderer();
  if (tab !== "brain" && graphUi.graphAmbientMotionStop) { graphUi.graphAmbientMotionStop(); graphUi.graphAmbientMotionStop = null; }
  if (tab === "brain" && activeSidebarTab !== "brain") { previousSidebarTab = activeSidebarTab === "outline" ? "outline" : "files"; graphUi.graphAutoFitNextRender = true; graphUi.graphAnimateNextRender = true; }
  activeSidebarTab = tab;
  syncActivityBar();
  $("openDocumentsView").hidden = tab !== "open";
  $("filesView").hidden = tab !== "files"; $("outlineView").hidden = tab !== "outline"; $("brainView").hidden = tab !== "brain"; $("bookmarksView").hidden = tab !== "bookmarks"; $("highlightsView").hidden = tab !== "highlights"; $("gitView").hidden = tab !== "git";
  const graphOpen = tab === "brain";
  document.body.classList.toggle("graph-mode", graphOpen);
  if (graphOpen) $("layout").setAttribute("aria-hidden", "true"); else $("layout").removeAttribute("aria-hidden");
  $("toggleOutline").classList.toggle("selected", outlineState.outlineVisible && tab === "outline");
  updateGraphWorkspaceTop();
  document.dispatchEvent(new CustomEvent("typenova:sidebar-tab-changed"));
  if (tab === "outline") renderOutlineWindow(true);
  if (tab === "brain" && documentState.projectRoot && !graphUi.graphSections.length) void buildGraph();
  if (tab === "brain") requestAnimationFrame(() => {
    if ($("brainView").hidden) return;
    // Moving to the editor restores #preview to its normal parent. Re-mount the
    // last graph section preview when the user returns to the graph workspace.
    const restoredSection = graphUi.selectedGraphSection ? graphUi.graphSections.find(item => item.id === graphUi.selectedGraphSection!.id) : undefined;
    if (restoredSection) selectGraphSection(restoredSection);
    else if (graphUi.graphSections.length) renderGraph();
    ($("brainFilter") as HTMLInputElement).focus({ preventScroll: true });
  });
}
export function showSidebar() {
  outlineState.outlineVisible = true;
  $("outlinePane").classList.remove("hidden");
  $("layout").classList.remove("outline-hidden");
  $("toggleOutline").classList.toggle("selected", activeSidebarTab === "outline");
  syncActivityBar(); applyWidths(); view.requestMeasure();
}
export function hideSidebar() {
  outlineState.outlineVisible = false;
  $("outlinePane").classList.add("hidden");
  $("layout").classList.add("outline-hidden");
  $("toggleOutline").classList.remove("selected");
  syncActivityBar(); applyWidths(); view.requestMeasure();
}

const viewButtons = (): HTMLButtonElement[] => Array.from($("activityBar").querySelectorAll<HTMLButtonElement>("button[data-view]"));
/** Whether the view of a button is on screen: the graph has the whole work area, the others need the panel to be open. */
const isShown = (button: HTMLElement): boolean => button.dataset.view === activeSidebarTab && (activeSidebarTab === "brain" || outlineState.outlineVisible);

function syncActivityBar(): void {
  for (const button of viewButtons()) { const shown = isShown(button); button.classList.toggle("active", shown); button.setAttribute("aria-pressed", String(shown)); }
  const toggle = $("sidebarToggle"), open = outlineState.outlineVisible;
  const label = open ? langText("Ukryj panel boczny", "Hide the side panel") : langText("Pokaż panel boczny", "Show the side panel");
  toggle.setAttribute("aria-expanded", String(open)); toggle.dataset.tooltip = label; toggle.setAttribute("aria-label", label);
}

function labels(): void {
  const label = (id: string, text: string): void => { const button = $(id); button.dataset.tooltip = text; button.setAttribute("aria-label", text); };
  $("activityBar").setAttribute("aria-label", langText("Widoki", "Views"));
  label("sidebarFilesTab", langText("Pliki projektu", "Project files"));
  label("sidebarOutlineTab", langText("Spis treści", "Table of contents"));
  label("sidebarBrainTab", langText("Graf sekcji", "Section graph"));
  syncActivityBar();
}

/** The keys of a vertical toolbar: the arrows move between its buttons. */
function moveFocus(event: KeyboardEvent): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const buttons = Array.from($("activityBar").querySelectorAll<HTMLButtonElement>("button"));
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  event.preventDefault();
  buttons[(at + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length].focus();
}

export function initSidebarBindings(): void {
  installBacklinks();
  installOpenDocumentsView();
  const bar = $("activityBar");
  // Before the button's own handler, which shows its view: the view that is on screen already is put away instead.
  bar.addEventListener("click", event => {
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>("button[data-view]") : null;
    if (!button || !isShown(button)) return;
    event.stopPropagation();
    if (activeSidebarTab === "brain") setSidebarTab(previousSidebarTab); else hideSidebar();
  }, true);
  bar.addEventListener("keydown", moveFocus);
  labels();
  document.addEventListener("typenova:language-changed", labels);
  $("sidebarFilesTab").addEventListener("click", () => { if (!outlineState.outlineVisible) showSidebar(); setSidebarTab("files"); });
  $("sidebarOutlineTab").addEventListener("click", () => { if (!outlineState.outlineVisible) showSidebar(); setSidebarTab("outline"); });
  $("sidebarBrainTab").addEventListener("click", () => setSidebarTab("brain"));
  $("sidebarToggle").addEventListener("click", () => {
    if (activeSidebarTab === "brain") setSidebarTab(previousSidebarTab);
    if (outlineState.outlineVisible) hideSidebar(); else showSidebar();
  });
}
