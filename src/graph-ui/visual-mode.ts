/** Graph/Tree mode switch and its UI synchronisation. */
import type { GraphVisualMode } from "../graph/renderers";
import { $ } from "../app/dom";
import { langText } from "../i18n/language";
import { syncGraphSearchClear } from "./graph-interactions";
import { renderGraph } from "./graph-renderer";
import { graphUi } from "./graph-state";
import { graphTreeMinimapModel, syncGraphTreeMinimapViewport, syncGraphTreeZoomControls } from "./tree-navigation";

export function syncGraphVisualModeUI() {
  const workspace = $("brainView") as HTMLElement;
  const toolbar = workspace.querySelector<HTMLElement>(".brain-toolbar");
  const graph = $("brainGraph") as HTMLElement;
  const tree = $("brainTree") as HTMLElement;
  const legend = $("brainLegend") as HTMLElement;
  const graphButton = $("brainGraphModeButton") as HTMLButtonElement;
  const treeButton = $("brainTreeModeButton") as HTMLButtonElement;
  const isTree = graphUi.graphVisualMode === "tree";
  workspace.classList.toggle("tree-view-mode", isTree);
  workspace.classList.toggle("graph-flat-view-mode", !isTree && !graphUi.graphGlobeMode);
  workspace.setAttribute("aria-label", isTree ? (document.documentElement.lang === "en" ? "Tree of headings" : "Drzewo nagłówków") : (document.documentElement.lang === "en" ? "Map of links" : "Mapa powiązań"));
  toolbar?.classList.toggle("tree-view-mode", isTree);
  graph.hidden = isTree;
  tree.hidden = !isTree;
  legend.hidden = isTree;
  graphButton.setAttribute("aria-pressed", String(!isTree));
  treeButton.setAttribute("aria-pressed", String(isTree));
  const en = document.documentElement.lang === "en";
  const title = $("brainWorkspaceTitle") as HTMLElement;
  if (title) title.textContent = isTree ? langText("Drzewo sekcji", "Section tree") : langText("Mapa powiązań", "Map of links");
  const graphModeLabel = en ? "Show the map" : "Pokaż mapę";
  graphButton.setAttribute("aria-label", graphModeLabel); graphButton.dataset.tooltip = graphModeLabel; graphButton.removeAttribute("title");
  const treeModeLabel = en ? "Show tree view" : "Pokaż widok drzewa";
  treeButton.setAttribute("aria-label", treeModeLabel); treeButton.dataset.tooltip = treeModeLabel; treeButton.removeAttribute("title");
  const zoomOut = $("brainZoomOut") as HTMLButtonElement;
  const zoomOutLabel = en ? "Zoom out" : "Pomniejsz"; zoomOut.setAttribute("aria-label", zoomOutLabel); zoomOut.dataset.tooltip = zoomOutLabel; zoomOut.removeAttribute("title");
  const zoomIn = $("brainZoomIn") as HTMLButtonElement;
  const zoomInLabel = en ? "Zoom in" : "Powiększ"; zoomIn.setAttribute("aria-label", zoomInLabel); zoomIn.dataset.tooltip = zoomInLabel; zoomIn.removeAttribute("title");
  const treeZoomOut = $("brainTreeZoomOut") as HTMLButtonElement;
  const treeZoomOutLabel = en ? "Zoom out tree" : "Pomniejsz drzewo"; treeZoomOut.setAttribute("aria-label", treeZoomOutLabel); treeZoomOut.dataset.tooltip = treeZoomOutLabel; treeZoomOut.removeAttribute("title");
  const treeZoomIn = $("brainTreeZoomIn") as HTMLButtonElement;
  const treeZoomInLabel = en ? "Zoom in tree" : "Powiększ drzewo"; treeZoomIn.setAttribute("aria-label", treeZoomInLabel); treeZoomIn.dataset.tooltip = treeZoomInLabel; treeZoomIn.removeAttribute("title");
  const treeZoomControls = $("brainTreeZoomControls") as HTMLElement;
  treeZoomControls.setAttribute("aria-label", en ? "Tree zoom controls" : "Sterowanie powiększeniem drzewa");
  const treeMinimap = $("brainTreeMinimap") as HTMLElement;
  const treeMinimapTitle = $("brainTreeMinimapTitle") as HTMLElement;
  treeMinimapTitle.textContent = en ? "The whole tree" : "Całe drzewo";
  treeMinimap.setAttribute("aria-label", en ? "Tree minimap. Click or drag to reposition the view; use arrow keys when focused." : "Mini-mapa drzewa. Kliknij lub przeciągnij, aby przesunąć widok; użyj strzałek, gdy jest wybrany.");
  treeMinimap.hidden = !isTree || !graphTreeMinimapModel;
  const flatMinimap = $("brainGraphMinimap") as HTMLElement;
  const flatMinimapTitle = $("brainGraphMinimapTitle") as HTMLElement;
  flatMinimapTitle.textContent = en ? "The whole map" : "Cała mapa";
  flatMinimap.setAttribute("aria-label", en ? "A small view of the whole map. Click or drag to reposition the view; use arrow keys when focused." : "Mały widok całej mapy. Kliknij lub przeciągnij, aby przesunąć widok; użyj strzałek, gdy jest wybrany.");
  flatMinimap.hidden = isTree || graphUi.graphGlobeMode || !graphUi.graphFlatMinimapReady;
  syncGraphTreeMinimapViewport();
  syncGraphTreeZoomControls();
  graph.setAttribute("aria-label", en ? "Map of links between the notes" : "Mapa powiązań między notatkami");
  tree.setAttribute("aria-label", en ? "Tree of the headings of the notes. Drag the empty canvas to pan; use the mouse wheel to zoom in or out." : "Drzewo nagłówków notatek. Przeciągnij puste tło, aby przesunąć planszę; użyj rolki myszy, aby powiększyć lub pomniejszyć.");
  const searchInput = $("brainFilter") as HTMLInputElement;
  if (searchInput) { const label = en ? (isTree ? "Search the headings and files in the tree" : "Search the headings and files on the map") : (isTree ? "Szukaj nagłówków i plików w drzewie" : "Szukaj nagłówków i plików na mapie"); searchInput.placeholder = isTree ? (en ? "Search the tree" : "Szukaj w drzewie") : (en ? "Search the map" : "Szukaj na mapie"); searchInput.setAttribute("aria-label", label); searchInput.dataset.tooltip = label; }
  const searchForm = $("brainSearchForm") as HTMLFormElement;
  if (searchForm) searchForm.setAttribute("aria-label", en ? (isTree ? "Search in the tree" : "Search on the map") : (isTree ? "Szukaj w drzewie" : "Szukaj na mapie"));
  const searchClear = $("brainFilterClear") as HTMLButtonElement;
  if (searchClear) { const label = en ? "Clear section search" : "Wyczyść wyszukiwanie sekcji"; searchClear.setAttribute("aria-label", label); searchClear.dataset.tooltip = label; }
  const filterButton = $("brainFilesButton") as HTMLButtonElement;
  if (filterButton) { filterButton.dataset.tooltip = en ? "Choose the files and folders on the map" : "Wybierz pliki i foldery na mapie"; filterButton.removeAttribute("title"); }
  const filterPanel = $("brainFilterPanel") as HTMLElement;
  if (filterPanel) filterPanel.setAttribute("aria-label", en ? "Files and folders on the map" : "Pliki i foldery na mapie");
  const filterPanelTitle = filterPanel?.querySelector<HTMLElement>(".brain-filter-panel-title strong");
  if (filterPanelTitle) filterPanelTitle.textContent = en ? "Files on the map" : "Pliki na mapie";
  graph.parentElement?.setAttribute("aria-label", isTree ? (en ? "Section tree view" : "Widok drzewa sekcji") : (en ? "Map of links" : "Mapa powiązań"));
}
export function setGraphVisualMode(mode: GraphVisualMode) {
  if (graphUi.graphVisualMode === mode) { syncGraphVisualModeUI(); return; }
  graphUi.graphVisualMode = mode;
  try { localStorage.setItem("typenova.brain.visualMode", mode); } catch { }
  if (graphUi.stopGraphLayout) { graphUi.stopGraphLayout(); graphUi.stopGraphLayout = null; }
  if (graphUi.graphAmbientMotionStop) { graphUi.graphAmbientMotionStop(); graphUi.graphAmbientMotionStop = null; }
  graphUi.graphAmbientMotionStart = null;
  syncGraphVisualModeUI();
  syncGraphSearchClear();
  renderGraph();
}
