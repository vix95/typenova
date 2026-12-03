/** Graph toolbar controls: motion, labels, 3D globe and layout reset. */
import { writePreferenceFlag } from "../settings/preferences";
import { $ } from "../app/dom";
import type { GraphCanvasSurface } from "./flat-canvas-renderer";
import { renderGraph } from "./graph-renderer";
import { graphUi } from "./graph-state";
import { syncGraphVisualModeUI } from "./visual-mode";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";
import { graphColorMode, setGraphColorMode, themeIsLight } from "./node-style";
import { levelColor, nodeRadius, type GraphColorMode } from "../graph/visual-encoding";

export const graphPositionsStorageKey = "typenova.brain.positions.v3";
const graphMotionButton = $("brainPhysics") as HTMLButtonElement;
const graphLabelsButton = $("brainLabelsButton") as HTMLButtonElement;
const graph3dButton = $("brain3dButton") as HTMLButtonElement;
const graphResetLayoutButton = $("brainResetLayout") as HTMLButtonElement;
const graphColorModeButton = $("brainColorModeButton") as HTMLButtonElement;
const COLOR_MODES: GraphColorMode[] = ["level", "file", "uniform"];
const colorModeName = (mode: GraphColorMode) => mode === "level" ? langText("poziom", "level") : mode === "file" ? langText("plik", "file") : langText("jeden", "single");

/** The colour button names the mode in use; a click moves to the next one (by heading level, by file, one colour). */
export function syncGraphColorModeButton() {
  const mode = graphColorMode(), next = COLOR_MODES[(COLOR_MODES.indexOf(mode) + 1) % COLOR_MODES.length];
  $("brainColorModeLabel").textContent = langText(`Kolory: ${colorModeName(mode)}`, `Colours: ${colorModeName(mode)}`);
  const label = langText(`Kolory węzłów według: ${colorModeName(mode)}. Kliknij, aby zmienić na: ${colorModeName(next)}`, `Node colours by: ${colorModeName(mode)}. Click to change to: ${colorModeName(next)}`);
  graphColorModeButton.setAttribute("aria-label", label); graphColorModeButton.dataset.tooltip = label; graphColorModeButton.removeAttribute("title");
  syncGraphColorLegend();
}

/** The legend of the colours in use: the heading levels with their dot sizes, or a note that a colour stands for a file. */
export function syncGraphColorLegend() {
  const legend = $("brainColorLegend"), mode = graphColorMode();
  legend.replaceChildren();
  legend.hidden = mode === "uniform";
  if (mode === "file") {
    const dot = document.createElement("i"); dot.className = "brain-dot file-group";
    const text = document.createElement("span"); text.textContent = langText("Kolor = plik", "Colour = file");
    legend.append(dot, text); return;
  }
  if (mode !== "level") return;
  const light = themeIsLight();
  for (const level of [1, 2, 3, 4]) {
    const item = document.createElement("span"); item.className = "brain-level-key";
    const dot = document.createElement("i"); dot.className = "brain-level-dot";
    const size = Math.round(nodeRadius(level, 0) * 2 * 0.8);
    dot.style.width = dot.style.height = `${size}px`; dot.style.background = levelColor(level, light);
    item.append(dot, document.createTextNode(level === 4 ? "H4+" : `H${level}`));
    legend.append(item);
  }
}

function applyGraphColorMode() {
  const canvasSurface = $("brainGraph").querySelector(".brain-canvas") as GraphCanvasSurface | null;
  if (canvasSurface?.__typenovaRecolor) canvasSurface.__typenovaRecolor(); else if ($("brainGraph").querySelector(".brain-svg")) renderGraph();
  syncGraphColorModeButton();
}
export function syncGraphMotionButton() {
  graphMotionButton.setAttribute("aria-pressed", String(graphUi.graphMotion)); graphMotionButton.setAttribute("aria-checked", String(graphUi.graphMotion)); graphMotionButton.classList.toggle("is-on", graphUi.graphMotion);
  graphMotionButton.setAttribute("aria-label", langText(graphUi.graphMotion ? "Ruch węzłów włączony" : "Ruch węzłów wyłączony", graphUi.graphMotion ? "Node motion on" : "Node motion off"));
  graphMotionButton.dataset.tooltip = langText(graphUi.graphMotion ? "Wyłącz ruch węzłów" : "Włącz ruch węzłów", graphUi.graphMotion ? "Turn node motion off" : "Turn node motion on");
  graphMotionButton.removeAttribute("title");
}
export function syncGraphLabelsButton() {
  graphLabelsButton.setAttribute("aria-pressed", String(graphUi.graphShowLabels)); graphLabelsButton.setAttribute("aria-checked", String(graphUi.graphShowLabels)); graphLabelsButton.classList.toggle("is-on", graphUi.graphShowLabels);
  graphLabelsButton.setAttribute("aria-label", langText(graphUi.graphShowLabels ? "Ukryj etykiety węzłów" : "Pokaż etykiety węzłów", graphUi.graphShowLabels ? "Hide node labels" : "Show node labels"));
  graphLabelsButton.dataset.tooltip = langText(graphUi.graphShowLabels ? "Ukryj etykiety węzłów" : "Pokaż etykiety węzłów", graphUi.graphShowLabels ? "Hide node labels" : "Show node labels");
  graphLabelsButton.removeAttribute("title");
}
export function syncGraph3dButton() { graph3dButton.setAttribute("aria-pressed", String(graphUi.graphGlobeMode)); graph3dButton.setAttribute("aria-checked", String(graphUi.graphGlobeMode)); graph3dButton.classList.toggle("is-on", graphUi.graphGlobeMode); graph3dButton.setAttribute("aria-label", langText(graphUi.graphGlobeMode ? "Widok globu 3D włączony" : "Włącz widok globu 3D", graphUi.graphGlobeMode ? "3D globe view on" : "Enable 3D globe view")); graph3dButton.dataset.tooltip = langText("Przełącz widok globu 3D", "Toggle 3D globe view"); graph3dButton.removeAttribute("title"); }
export function syncGraphResetLayoutButton() { const label = langText("Zresetuj układ grafu", "Reset graph layout"); graphResetLayoutButton.dataset.tooltip = label; graphResetLayoutButton.removeAttribute("title"); graphResetLayoutButton.setAttribute("aria-label", label); }

export function initGraphControls(): void {
  syncGraphMotionButton();
  syncGraphLabelsButton();
  syncGraph3dButton();
  syncGraphColorModeButton();
  // The level colours differ between light and dark themes.
  new MutationObserver(syncGraphColorLegend).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
  graphColorModeButton.addEventListener("click", () => {
    const mode = graphColorMode();
    setGraphColorMode(COLOR_MODES[(COLOR_MODES.indexOf(mode) + 1) % COLOR_MODES.length]);
    applyGraphColorMode();
  });
  graphMotionButton.addEventListener("click", () => {
    graphUi.graphMotion = !graphUi.graphMotion; writePreferenceFlag("typenova.brain.motion", graphUi.graphMotion, "on-off"); syncGraphMotionButton();
    const svg = $("brainGraph").querySelector(".brain-svg") as SVGSVGElement | null;
    const canvasSurface = $("brainGraph").querySelector(".brain-canvas") as GraphCanvasSurface | null;
    if (svg) { svg.classList.toggle("no-motion", !graphUi.graphMotion); svg.classList.toggle("no-node-enter", !graphUi.graphMotion); const scene = svg.querySelector(".brain-scene") as SVGGElement | null; if (scene) scene.style.transition = graphUi.graphMotion ? "transform 150ms cubic-bezier(.2,.7,.2,1)" : "none"; }
    if (canvasSurface) canvasSurface.__typenovaSetMotion?.(graphUi.graphMotion);
    if (!graphUi.graphMotion) { if (graphUi.graphAmbientMotionStop) graphUi.graphAmbientMotionStop(); }
    else if (graphUi.graphAmbientMotionStart) graphUi.graphAmbientMotionStart();
  });
  graphLabelsButton.addEventListener("click", () => {
    graphUi.graphShowLabels = !graphUi.graphShowLabels; writePreferenceFlag("typenova.brain.labels", graphUi.graphShowLabels, "on-off"); syncGraphLabelsButton();
    const scene = $("brainGraph").querySelector(".brain-scene") as SVGGElement | null; if (scene) { scene.classList.toggle("labels-hidden", !graphUi.graphShowLabels); scene.classList.toggle("labels-enabled", graphUi.graphShowLabels); }
    const svg = $("brainGraph").querySelector(".brain-svg") as SVGSVGElement | null; if (svg) { const updater = (svg as SVGSVGElement & { __typenovaUpdateLabels?: () => void }).__typenovaUpdateLabels; updater?.(); }
    const canvasSurface = $("brainGraph").querySelector(".brain-canvas") as GraphCanvasSurface | null; if (canvasSurface) canvasSurface.__typenovaSetLabels?.(graphUi.graphShowLabels);
  });
  graph3dButton.addEventListener("click", () => { graphUi.graphGlobeMode = !graphUi.graphGlobeMode; writePreferenceFlag("typenova.brain.globe3d", graphUi.graphGlobeMode, "on-off"); syncGraph3dButton(); syncGraphVisualModeUI(); graphUi.graphAutoFitNextRender = true; graphUi.graphAnimateNextRender = false; if (graphUi.graphGlobeMode) { graphUi.graphPanX = 0; graphUi.graphPanY = 0; } renderGraph(); });
  syncGraphResetLayoutButton();
  graphResetLayoutButton.addEventListener("click", () => {
    if (graphUi.stopGraphLayout) { graphUi.stopGraphLayout(); graphUi.stopGraphLayout = null; }
    if (graphUi.graphAmbientMotionStop) { const stop = graphUi.graphAmbientMotionStop; stop(); graphUi.graphAmbientMotionStop = null; }
    try { localStorage.removeItem(graphPositionsStorageKey); localStorage.setItem("typenova.brain.globeRotationX", "0"); localStorage.setItem("typenova.brain.globeRotationY", "0"); } catch { }
    graphUi.graphGlobeRotationX = 0; graphUi.graphGlobeRotationY = 0; graphUi.graphZoom = 1; graphUi.graphPanX = 28; graphUi.graphPanY = 26; graphUi.graphAutoFitNextRender = true; graphUi.graphAnimateNextRender = true;
    renderGraph(); showToast(langText("Układ grafu został zresetowany.", "Graph layout has been reset."));
  });
}
