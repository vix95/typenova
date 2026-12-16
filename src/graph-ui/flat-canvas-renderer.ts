/** Flat Canvas 2D graph renderer with viewport culling and level of detail. */
import { LOOK_ATTRIBUTES } from "../layout/look";
import { projectSectionGraphModel, buildSectionGraphModel, preferredSectionRelationKind } from "../graph/section-model";
import { readPreferenceJson, isRecord } from "../settings/storage";
import { orderGraphLodNodes, getGraphLodBudget } from "../graph/lod-policy";
import { segmentMayIntersectBounds } from "../graph/spatial-query";
import { screenToGraphPoint, graphNodeHitDistanceSquared, zoomGraphAtPoint } from "../graph/interaction-geometry";
import { startForceLayoutWorker } from "../graph/layout-client";
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { normalizedFsPath } from "../filesystem/project-tree-operations";
import { closeGraphPreview } from "./filter-panel";
import { graphPositionsStorageKey } from "./graph-controls";
import { graphUi, type GraphSection } from "./graph-state";
import { graphSectionTooltipExcerpt } from "./related-panel";
import { selectGraphSection } from "./selection";
import { langText } from "../i18n/language";
import { hideAppTooltip, showAppTooltip } from "../ui/tooltip";
import type { Node, Edge, CanvasScene } from "./canvas-scene";
import { labelVisibleAtZoom, nodeRadius, stableHash } from "../graph/visual-encoding";
import { graphColorMode, sectionColor, themeIsLight } from "./node-style";

/** Up to this many sections every dot is drawn at every zoom (they are drawn in a few batches, so it is cheap); above it the overview shows the most important ones. */
const FLAT_LOD_THRESHOLD = 8000;
/** Most section positions kept in the settings. */
const MAX_SAVED_POSITIONS = 30000;

export type GraphCanvasSurface = HTMLCanvasElement & {
  __typenovaSelectSection?: (sectionId: string, fitToViewport: boolean) => void;
  __typenovaUpdateLabels?: () => void;
  __typenovaSetLabels?: (enabled: boolean) => void;
  __typenovaRecolor?: () => void;
  __typenovaSetMotion?: (enabled: boolean) => void;
};

/** Creates the nodes (colour, seed position, saved layout), the deduplicated edges, adjacency and the level-of-detail ordering. */
function buildCanvasModel(scene: CanvasScene): void {
  scene.palette = [];
  scene.hashFor = stableHash;
  scene.headingLevelColor = hex => hex;
  scene.sectionsById = new Map(graphUi.graphSections.map(section => [section.id, section] as const));
  scene.colorFor = (section: GraphSection) => sectionColor(section, graphColorMode(), themeIsLight(), scene.theme?.accent ?? "#69a9ff");
  scene.nodes = scene.visible.map((s, i) => {
    const key = `${s.path.replace(/\\/g, "/")}::${s.line}::${s.title.toLocaleLowerCase()}`; const angle = (scene.hashFor(key) % 100000) / 100000 * Math.PI * 2 + i * 2.399963229728653; const spread = 24 + Math.sqrt(i + 1) * 15; const sphereZ = 1 - 2 * (i + .5) / Math.max(1, scene.visible.length); const sphereR = Math.sqrt(Math.max(0, 1 - sphereZ * sphereZ)); const sphereTheta = i * Math.PI * (3 - Math.sqrt(5)); const gx = Math.cos(sphereTheta) * sphereR, gy = Math.sin(sphereTheta) * sphereR;
    return { s, key, index: i, lodRank: i, x: Math.cos(angle) * spread, y: Math.sin(angle) * spread, gx, gy, gz: sphereZ, depth: sphereZ, vx: 0, vy: 0, radius: 4.2, color: scene.colorFor(s), dragging: false, suppressClick: false, degree: 0, el: null };
  });
  scene.byId = new Map(scene.nodes.map(n => [n.s.id, n] as const));
  scene.sectionGraphModel = graphUi.graphSectionGraphModel ? projectSectionGraphModel(graphUi.graphSectionGraphModel, scene.visible) : buildSectionGraphModel(scene.visible);
  scene.saved = {};
  scene.storedPositions = readPreferenceJson(graphPositionsStorageKey, isRecord, {});
  for (const [key, value] of Object.entries(scene.storedPositions)) { if (isRecord(value) && typeof value.x === "number" && Number.isFinite(value.x) && typeof value.y === "number" && Number.isFinite(value.y)) scene.saved[key] = { x: value.x, y: value.y }; }
  scene.needsLayout = false;
  for (const n of scene.nodes) { const pos = scene.saved[n.key]; if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) { n.x = pos.x; n.y = pos.y; } else scene.needsLayout = true; }
  scene.edgeList = [];
  scene.edgeByPair = new Map<number, Edge>();
  scene.addEdge = (a: Node, b: Node, kind: Edge["kind"]) => { if (a === b) return; const pair = a.index < b.index ? a.index * scene.nodes.length + b.index : b.index * scene.nodes.length + a.index; const existing = scene.edgeByPair.get(pair); if (existing) { const preferred = preferredSectionRelationKind(existing.kind, kind); if (preferred !== existing.kind) { existing.kind = preferred; existing.color = preferred === "link" ? "accent" : "border"; } return; } const edge: Edge = { a, b, kind, color: kind === "link" ? "accent" : "border", drawStamp: 0 }; scene.edgeList.push(edge); scene.edgeByPair.set(pair, edge); };
  for (const relation of scene.sectionGraphModel.relations) {
    const source = scene.byId.get(relation.sourceId), target = scene.byId.get(relation.targetId);
    if (source && target) scene.addEdge(source, target, relation.kind);
  }
  scene.edgesByNode = new Map<Node, Edge[]>();
  for (const node of scene.nodes) scene.edgesByNode.set(node, []);
  for (const edge of scene.edgeList) { edge.a.degree++; edge.b.degree++; scene.edgesByNode.get(edge.a)?.push(edge); scene.edgesByNode.get(edge.b)?.push(edge); }
  // Size: the level of the heading, grown by the explicit links (the heading tree and the order of sections say nothing about importance).
  const links = new Map<Node, number>();
  for (const edge of scene.edgeList) if (edge.kind === "link") { links.set(edge.a, (links.get(edge.a) ?? 0) + 1); links.set(edge.b, (links.get(edge.b) ?? 0) + 1); }
  for (const node of scene.nodes) node.radius = nodeRadius(node.s.level, links.get(node) ?? 0);
  scene.adjByNode = new Map<Node, Set<Node>>();
  for (const node of scene.nodes) scene.adjByNode.set(node, new Set());
  for (const edge of scene.edgeList) { scene.adjByNode.get(edge.a)?.add(edge.b); scene.adjByNode.get(edge.b)?.add(edge.a); }
  // Level-of-detail (LOD): all vertices remain in the graph model. At 200+ nodes,
  // reveal the document hierarchy in strict heading-level order (H1, H2, H3, H4...).
  // Degree prioritizes nodes only within a level; a stable key breaks ties.
  scene.lodEnabled = scene.nodes.length >= FLAT_LOD_THRESHOLD;
  scene.lodOrder = orderGraphLodNodes(scene.nodes, node => ({ level: node.s.level, degree: node.degree, key: node.key }), scene.lodEnabled);
  scene.lodOrder.forEach((node, index) => { node.lodRank = index; });
  scene.emptyRelatedNodes = new Set<Node>();
  scene.edgeDrawGroups = [[], [], [], [], [], []];
}

/** Interaction state (focus, hover, gestures, LOD tier), frame scratch buffers, theme colours and viewport helpers. */
function initInteractionState(scene: CanvasScene): void {
  scene.focusedNode = scene.nodes.find(node => node.s.id === graphUi.selectedGraphSection?.id) || null;
  scene.keyboardNode = scene.focusedNode;
  scene.hoveredNode = null;
  scene.relatedNode = null;
  scene.labelsVisible = new Set<string>();
  scene.drawFrame = 0;
  scene.labelLayoutDirty = true;
  scene.panGesture = null;
  scene.fastViewportInteraction = false;
  scene.renderedPanX = graphUi.graphPanX;
  scene.renderedPanY = graphUi.graphPanY;
  scene.renderedZoom = graphUi.graphZoom;
  scene.layoutInProgress = false;
  scene.lodZoomBase = Math.max(0.001, graphUi.graphZoom);
  scene.lodBudget = -1;
  scene.lodTierNodes = scene.nodes;
  scene.lodTierSet = null;
  scene.lodStatusText = "";
  scene.isImportantLodNode = (node: Node) => node === scene.hoveredNode || node === scene.relatedNode || node === scene.focusedNode || node === scene.keyboardNode || node.s.id === graphUi.selectedGraphSection?.id;
  scene.isNodeInLod = function (node: Node): boolean {
    if (!scene.lodTierSet || scene.lodTierSet.has(node) || scene.isImportantLodNode(node)) return true;
    // Preserve immediate relationship context around the current focus when the degree is modest.
    const anchor = scene.hoveredNode || scene.relatedNode || scene.focusedNode || (graphUi.selectedGraphSection ? scene.byId.get(graphUi.selectedGraphSection.id) || null : null);
    return !!anchor && anchor.degree <= 28 && (scene.adjByNode.get(anchor)?.has(node) || false);
  };
  scene.updateLodTier = function () {
    const nextBudget = getGraphLodBudget({ total: scene.nodes.length, zoom: graphUi.graphZoom, baseZoom: scene.lodZoomBase, fullDetailZoomFactor: Math.min(5, 1.45 + Math.sqrt(scene.nodes.length / 200) * .55), threshold: FLAT_LOD_THRESHOLD });
    if (nextBudget === scene.lodBudget) return;
    scene.lodBudget = nextBudget;
    if (scene.lodBudget >= scene.nodes.length) { scene.lodTierNodes = scene.nodes; scene.lodTierSet = null; }
    else { scene.lodTierNodes = scene.lodOrder.slice(0, scene.lodBudget); scene.lodTierSet = new Set(scene.lodTierNodes); }
    scene.labelLayoutDirty = true;
    const nextStatus = scene.lodBudget < scene.nodes.length
      ? `${scene.baseGraphStatusText} · ${langText("uproszczony podgląd", "overview detail")} ≈${scene.lodBudget.toLocaleString()} / ${scene.nodes.length.toLocaleString()}`
      : String(scene.baseGraphStatusText || "");
    if (nextStatus !== scene.lodStatusText) { scene.status.textContent = nextStatus; scene.lodStatusText = nextStatus; }
  };
  scene.applyViewportPreviewTransform = () => { const ratio = graphUi.graphZoom / Math.max(.0001, scene.renderedZoom), tx = graphUi.graphPanX - ratio * scene.renderedPanX, ty = graphUi.graphPanY - ratio * scene.renderedPanY; scene.canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${ratio})`; scene.syncFlatGraphMinimapViewport(); };
  scene.markViewportInteracting = () => { scene.fastViewportInteraction = true; if (scene.viewportInteractionTimer !== undefined) window.clearTimeout(scene.viewportInteractionTimer); scene.viewportInteractionTimer = window.setTimeout(() => { scene.viewportInteractionTimer = undefined; scene.fastViewportInteraction = false; if (!scene.layoutInProgress) { if (scene.nodeSpatialIndexDirty) scene.rebuildSpatialIndex(); if (scene.edgeSpatialIndexDirty && !graphUi.graphMotion) scene.rebuildEdgeSpatialIndex(); } scene.labelLayoutDirty = true; scene.scheduleLabels(); scene.scheduleDraw(); }, 120); };
  scene.cancelled = false;
  scene.cellSize = 84;
  scene.spatialBuckets = new Map<string, Node[]>();
  scene.nodeSpatialIndexDirty = true;
  scene.edgeSpatialIndexDirty = true;
  scene.edgeQueryStamp = 0;
  scene.edgeSpatialBuckets = new Map<string, Edge[]>();
  scene.reusableEdgeBuckets = [];
  scene.longSpatialEdges = [];
  // Reuse hot-path collections between Canvas frames to reduce short-lived allocations
  // and avoid avoidable garbage-collection pressure during pan/zoom and ambient motion.
  scene.visibleNodeScratch = [];
  scene.labelNodeScratch = [];
  scene.renderNodeScratch = [];
  scene.renderedNodeSetScratch = new Set<Node>();
  scene.priorityNodeScratch = [];
  scene.renderEdgeScratch = [];
  scene.edgeSpatialQueryBounds = { left: 0, right: 0, top: 0, bottom: 0 };
  scene.theme = { border: "#718096", accent: "#69a9ff", text: "#e6edf3", editorBg: "#151922", font: "system-ui, sans-serif", focus: "#7bb8ff", soft: "#8b9894", mark: "#ffd93d" };
  scene.refreshTheme = () => { const styles = getComputedStyle(document.documentElement); scene.theme.border = styles.getPropertyValue("--ui-border").trim() || scene.theme.border; scene.theme.accent = styles.getPropertyValue("--ui-accent").trim() || scene.theme.accent; scene.theme.text = styles.getPropertyValue("--ui-text").trim() || scene.theme.text; scene.theme.soft = styles.getPropertyValue("--soft").trim() || scene.theme.soft; scene.theme.mark = styles.getPropertyValue("--mark").trim() || scene.theme.mark; scene.theme.editorBg = styles.getPropertyValue("--page").trim() || scene.theme.editorBg; scene.theme.font = styles.getPropertyValue("--tn-font-ui").trim() || "system-ui, sans-serif"; scene.theme.focus = styles.getPropertyValue("--ui-focus-ring").trim() || scene.theme.accent; };
  scene.refreshTheme();
  scene.recolor = () => { const open = normalizedFsPath(documentState.currentPath ?? ""); scene.hereId = (open && scene.nodes.find(node => normalizedFsPath(node.s.path) === open)?.s.id) || null; const mode = graphColorMode(), light = themeIsLight(); for (const node of scene.nodes) node.color = sectionColor(node.s, mode, light, scene.theme.soft); };
  scene.recolor();
}

/** Minimap overlay: model, drawing, viewport indicator and pointer/keyboard navigation. */
function setupFlatMinimap(scene: CanvasScene): void {
  scene.flatGraphMinimapModel = null;
  scene.flatGraphMinimapBaseDirty = true;
  scene.flatGraphMinimapPointerId = null;
  scene.flatGraphMinimap = $("brainGraphMinimap") as HTMLElement;
  scene.flatGraphMinimapPlot = $("brainGraphMinimapPlot") as HTMLElement;
  scene.flatGraphMinimapCanvas = $("brainGraphMinimapCanvas") as HTMLCanvasElement;
  scene.flatGraphMinimapViewport = $("brainGraphMinimapViewport") as HTMLElement;
  scene.syncFlatGraphMinimapViewport = function () {
    const model = scene.flatGraphMinimapModel; if (!model || scene.flatGraphMinimap.hidden) return;
    const zoom = Math.max(.001, graphUi.graphZoom);
    const leftWorld = -graphUi.graphPanX / zoom, topWorld = -graphUi.graphPanY / zoom;
    const rightWorld = leftWorld + scene.viewportWidth / zoom, bottomWorld = topWorld + scene.viewportHeight / zoom;
    const rawLeft = model.offsetX + (leftWorld - model.minX) * model.scale, rawTop = model.offsetY + (topWorld - model.minY) * model.scale;
    const rawRight = model.offsetX + (rightWorld - model.minX) * model.scale, rawBottom = model.offsetY + (bottomWorld - model.minY) * model.scale;
    // The whole map is in view: the small picture of it would say nothing.
    const all = rawLeft <= 4 && rawTop <= 4 && rawRight >= model.plotWidth - 4 && rawBottom >= model.plotHeight - 4;
    scene.flatGraphMinimap.classList.toggle("is-idle", all);
    const left = Math.max(0, Math.min(model.plotWidth - 3, rawLeft)), top = Math.max(0, Math.min(model.plotHeight - 3, rawTop));
    const right = Math.max(left + 3, Math.min(model.plotWidth, rawRight)), bottom = Math.max(top + 3, Math.min(model.plotHeight, rawBottom));
    scene.flatGraphMinimapViewport.style.left = `${left}px`; scene.flatGraphMinimapViewport.style.top = `${top}px`;
    scene.flatGraphMinimapViewport.style.width = `${Math.max(3, right - left)}px`; scene.flatGraphMinimapViewport.style.height = `${Math.max(3, bottom - top)}px`;
  };
  scene.drawFlatGraphMinimap = function () {
    scene.flatGraphMinimapDrawTimer = undefined;
    if (scene.cancelled || scene.renderToken !== graphUi.graphRenderToken || graphUi.graphVisualMode !== "graph" || graphUi.graphGlobeMode || !scene.nodes.length) { scene.flatGraphMinimap.hidden = true; graphUi.graphFlatMinimapReady = false; scene.flatGraphMinimapModel = null; return; }
    const plotWidth = Math.max(1, scene.flatGraphMinimapPlot.clientWidth || 188), plotHeight = Math.max(1, scene.flatGraphMinimapPlot.clientHeight || 104), inset = 5;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const node of scene.nodes) { minX = Math.min(minX, node.x - node.radius); maxX = Math.max(maxX, node.x + node.radius); minY = Math.min(minY, node.y - node.radius); maxY = Math.max(maxY, node.y + node.radius); }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) { scene.flatGraphMinimap.hidden = true; return; }
    minX -= 16; minY -= 16; maxX += 16; maxY += 16;
    const worldWidth = Math.max(1, maxX - minX), worldHeight = Math.max(1, maxY - minY);
    const scale = Math.min((plotWidth - inset * 2) / worldWidth, (plotHeight - inset * 2) / worldHeight);
    const offsetX = (plotWidth - worldWidth * scale) / 2, offsetY = (plotHeight - worldHeight * scale) / 2;
    const pixelRatio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const pixelWidth = Math.max(1, Math.round(plotWidth * pixelRatio)), pixelHeight = Math.max(1, Math.round(plotHeight * pixelRatio));
    if (scene.flatGraphMinimapCanvas.width !== pixelWidth) scene.flatGraphMinimapCanvas.width = pixelWidth;
    if (scene.flatGraphMinimapCanvas.height !== pixelHeight) scene.flatGraphMinimapCanvas.height = pixelHeight;
    const mapContext = scene.flatGraphMinimapCanvas.getContext("2d"); if (!mapContext) { scene.flatGraphMinimap.hidden = true; return; }
    mapContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0); mapContext.clearRect(0, 0, plotWidth, plotHeight);
    mapContext.beginPath(); mapContext.strokeStyle = scene.theme.border; mapContext.globalAlpha = .42; mapContext.lineWidth = .55;
    for (const edge of scene.edgeList) { mapContext.moveTo(offsetX + (edge.a.x - minX) * scale, offsetY + (edge.a.y - minY) * scale); mapContext.lineTo(offsetX + (edge.b.x - minX) * scale, offsetY + (edge.b.y - minY) * scale); }
    mapContext.stroke();
    for (const node of scene.nodes) { mapContext.beginPath(); mapContext.globalAlpha = .82; mapContext.fillStyle = node.color; mapContext.arc(offsetX + (node.x - minX) * scale, offsetY + (node.y - minY) * scale, Math.max(.65, Math.min(2.1, node.radius * scale)), 0, Math.PI * 2); mapContext.fill(); }
    mapContext.globalAlpha = 1;
    scene.flatGraphMinimapModel = { minX, minY, width: worldWidth, height: worldHeight, scale, offsetX, offsetY, plotWidth, plotHeight };
    scene.flatGraphMinimapBaseDirty = false;
    graphUi.graphFlatMinimapReady = true; scene.flatGraphMinimap.hidden = false; scene.syncFlatGraphMinimapViewport();
  };
  scene.scheduleFlatGraphMinimapDraw = function () { if (!scene.flatGraphMinimapBaseDirty || scene.flatGraphMinimapDrawTimer !== undefined || scene.cancelled) return; scene.flatGraphMinimapDrawTimer = window.setTimeout(scene.drawFlatGraphMinimap, scene.layoutInProgress ? 420 : 180); };
  scene.centerFlatGraphOnMinimapPoint = function (clientX: number, clientY: number) {
    const model = scene.flatGraphMinimapModel; if (!model) return;
    const rect = scene.flatGraphMinimapPlot.getBoundingClientRect();
    const px = Math.max(0, Math.min(model.plotWidth, clientX - rect.left - scene.flatGraphMinimapPlot.clientLeft));
    const py = Math.max(0, Math.min(model.plotHeight, clientY - rect.top - scene.flatGraphMinimapPlot.clientTop));
    const worldX = Math.max(model.minX, Math.min(model.minX + model.width, model.minX + (px - model.offsetX) / model.scale));
    const worldY = Math.max(model.minY, Math.min(model.minY + model.height, model.minY + (py - model.offsetY) / model.scale));
    graphUi.graphPanX = scene.viewportWidth / 2 - worldX * graphUi.graphZoom; graphUi.graphPanY = scene.viewportHeight / 2 - worldY * graphUi.graphZoom;
    scene.labelLayoutDirty = true; scene.markViewportInteracting(); scene.applyViewportPreviewTransform(); scene.syncFlatGraphMinimapViewport();
  };
  scene.flatGraphMinimap.onpointerdown = (event: PointerEvent) => {
    if (graphUi.graphVisualMode !== "graph" || graphUi.graphGlobeMode || event.button !== 0 || !(event.target instanceof Element) || !event.target.closest("#brainGraphMinimapPlot")) return;
    scene.flatGraphMinimapPointerId = event.pointerId; event.preventDefault(); try { scene.flatGraphMinimap.setPointerCapture(event.pointerId); } catch { } scene.centerFlatGraphOnMinimapPoint(event.clientX, event.clientY);
  };
  scene.flatGraphMinimap.onpointermove = (event: PointerEvent) => { if (scene.flatGraphMinimapPointerId !== event.pointerId) return; scene.centerFlatGraphOnMinimapPoint(event.clientX, event.clientY); };
  scene.finishFlatGraphMinimapPan = (event: PointerEvent) => { if (scene.flatGraphMinimapPointerId !== event.pointerId) return; scene.flatGraphMinimapPointerId = null; if (scene.flatGraphMinimap.hasPointerCapture(event.pointerId)) scene.flatGraphMinimap.releasePointerCapture(event.pointerId); };
  scene.flatGraphMinimap.onpointerup = scene.finishFlatGraphMinimapPan;
  scene.flatGraphMinimap.onpointercancel = scene.finishFlatGraphMinimapPan;
  scene.flatGraphMinimap.onlostpointercapture = scene.finishFlatGraphMinimapPan;
  scene.flatGraphMinimap.onkeydown = (event: KeyboardEvent) => {
    if (!scene.flatGraphMinimapModel || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home"].includes(event.key)) return;
    event.preventDefault(); if (event.key === "Home") { scene.fit(); return; }
    const dx = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0, dy = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    graphUi.graphPanX -= dx * scene.viewportWidth * .55; graphUi.graphPanY -= dy * scene.viewportHeight * .55; scene.markViewportInteracting(); scene.applyViewportPreviewTransform(); scene.syncFlatGraphMinimapViewport();
  };
  scene.flatGraphMinimap.hidden = true;
  graphUi.graphFlatMinimapReady = false;
}

/** The edges, in six batches (structure / link, each normal, around the focus and dimmed): one path and one stroke per batch. Not drawn while the view moves. */
function drawEdges(scene: CanvasScene, renderEdges: Edge[], focus: Node | null, hasEmphasis: boolean, worldLeft: number, worldRight: number, worldTop: number, worldBottom: number): void {
  if (scene.fastViewportInteraction) return;
  const ctx = scene.ctx;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const group of scene.edgeDrawGroups) group.length = 0;
  for (const edge of renderEdges) {
    const a = edge.a, b = edge.b;
    if (!scene.isNodeInLod(a) || !scene.isNodeInLod(b)) continue;
    if (Math.max(a.x, b.x) < worldLeft || Math.min(a.x, b.x) > worldRight || Math.max(a.y, b.y) < worldTop || Math.min(a.y, b.y) > worldBottom) continue;
    const related = !!focus && (a === focus || b === focus), isLink = edge.kind === "link";
    const groupIndex = hasEmphasis && !related ? (isLink ? 5 : 4) : related ? (isLink ? 3 : 2) : (isLink ? 1 : 0);
    scene.edgeDrawGroups[groupIndex].push(edge);
  }
  // Structure is quiet, links stand out; around the focus both are clear, the rest nearly disappears.
  const edgeStyles: [string, number, number][] = [[scene.theme.soft, .3, 1], [scene.theme.soft, .9, 1.2], [scene.theme.text, .55, 1.3], [scene.theme.text, .95, 1.6], [scene.theme.soft, .08, .8], [scene.theme.soft, .16, .9]];
  for (let i = 0; i < scene.edgeDrawGroups.length; i++) {
    const group = scene.edgeDrawGroups[i];
    if (!group.length) continue;
    const [color, alpha, width] = edgeStyles[i];
    ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width / graphUi.graphZoom;
    ctx.beginPath();
    for (const edge of group) {
      const a = edge.a, b = edge.b, dx = b.x - a.x, dy = b.y - a.y, dist = Math.max(.001, Math.hypot(dx, dy)), ux = dx / dist, uy = dy / dist;
      ctx.moveTo(a.x + ux * a.radius, a.y + uy * a.radius); ctx.lineTo(b.x - ux * b.radius, b.y - uy * b.radius);
    }
    ctx.stroke();
  }
}

/** Reused between frames: the dots of one colour and one brightness, drawn as one path. */
const nodeBatches = new Map<string, Node[]>();

function fillBatch(ctx: CanvasRenderingContext2D, nodes: Node[], grow: number): void {
  ctx.beginPath();
  for (const node of nodes) { const r = node.radius * grow; ctx.moveTo(node.x + r, node.y); ctx.arc(node.x, node.y, r, 0, Math.PI * 2); }
  ctx.fill();
}

/** The dots, batched by colour (a handful of fills instead of one per section); the hovered, selected and focused ones on top. */
function drawNodes(scene: CanvasScene, renderNodes: Node[], focus: Node | null, relatedNodes: Set<Node>, hasEmphasis: boolean, worldLeft: number, worldRight: number, worldTop: number, worldBottom: number): void {
  const ctx = scene.ctx;
  for (const list of nodeBatches.values()) list.length = 0;
  const special: Node[] = [], hollow = graphColorMode() === "uniform";
  for (const node of renderNodes) {
    if (node.x + node.radius < worldLeft || node.x - node.radius > worldRight || node.y + node.radius < worldTop || node.y - node.radius > worldBottom) continue;
    const isSelected = node.s.id === graphUi.selectedGraphSection?.id || node === scene.focusedNode;
    if (isSelected || node.s.id === scene.hereId || node === scene.hoveredNode || node === scene.relatedNode || node === scene.keyboardNode) { special.push(node); continue; }
    const dim = hasEmphasis && node !== focus && !relatedNodes.has(node);
    const key = `${dim ? "d" : "n"}${node.color}`;
    let list = nodeBatches.get(key); if (!list) { list = []; nodeBatches.set(key, list); } list.push(node);
  }
  for (const [key, list] of nodeBatches) { if (!list.length) continue; ctx.globalAlpha = key[0] === "d" ? .25 : 1; ctx.fillStyle = hollow ? scene.theme.editorBg : key.slice(1); fillBatch(ctx, list, 1); if (hollow) { ctx.strokeStyle = key.slice(1); ctx.lineWidth = 1.5 / graphUi.graphZoom; ctx.stroke(); } }
  for (const node of special) {
    const isSelected = node.s.id === graphUi.selectedGraphSection?.id || node === scene.focusedNode;
    // The document that is open is marked until another place is chosen.
    const isHere = node.s.id === scene.hereId && !graphUi.selectedGraphSection;
    ctx.globalAlpha = 1; ctx.fillStyle = isSelected || isHere ? scene.theme.mark : hollow ? scene.theme.editorBg : node.color; fillBatch(ctx, [node], isSelected ? 1.15 : 1.08);
    ctx.strokeStyle = scene.theme.text; ctx.lineWidth = (isSelected ? 1.6 : 1.1) / graphUi.graphZoom; ctx.beginPath(); ctx.arc(node.x, node.y, node.radius * (isSelected ? 1.15 : 1.08), 0, Math.PI * 2); ctx.stroke();
    if (node === scene.keyboardNode && scene.canvas === document.activeElement) { ctx.strokeStyle = scene.theme.focus; ctx.lineWidth = 2 / graphUi.graphZoom; ctx.beginPath(); ctx.arc(node.x, node.y, node.radius + 5, 0, Math.PI * 2); ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}

/** The labels chosen by `recomputeLabels` (and those of the focus and its neighbours): an H1 larger and bold. Under emphasis only the related ones stay. */
function drawLabels(scene: CanvasScene, renderNodes: Node[], focus: Node | null, relatedNodes: Set<Node>, hasEmphasis: boolean, worldLeft: number, worldRight: number, worldTop: number, worldBottom: number): void {
  const ctx = scene.ctx, zoom = graphUi.graphZoom;
  const isPinned = (node: Node) => node === focus || node.s.id === graphUi.selectedGraphSection?.id;
  const chosen: Node[] = [];
  for (const node of renderNodes) {
    const important = isPinned(node) || relatedNodes.has(node);
    if (!scene.labelsVisible.has(node.key) && !important) continue;
    if (hasEmphasis && !important) continue;
    if (node.x + node.radius < worldLeft - 260 / zoom || node.x > worldRight || node.y < worldTop || node.y > worldBottom) continue;
    chosen.push(node);
  }
  // The focus first, then the higher headings: a neighbour's label that would cover one already placed is left out (it shows on hover).
  chosen.sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)) || a.s.level - b.s.level || b.radius - a.radius);
  const placed: number[] = [];
  ctx.textBaseline = "alphabetic"; ctx.lineWidth = 3.5 / zoom; ctx.strokeStyle = scene.theme.editorBg; ctx.fillStyle = scene.theme.text;
  for (const node of chosen) {
    const heading = node.s.level === 1;
    ctx.font = heading ? `700 ${13 / zoom}px ${scene.theme.font}` : `560 ${12 / zoom}px ${scene.theme.font}`;
    const x = node.x + node.radius + 6 / zoom, y = node.y + 4 / zoom;
    if (hasEmphasis) {
      const left = x * zoom, top = y * zoom - 13, right = left + ctx.measureText(node.s.title).width * zoom, bottom = top + 17;
      let free = true;
      for (let i = 0; i < placed.length && free; i += 4) free = right < placed[i] || left > placed[i + 2] || bottom < placed[i + 1] || top > placed[i + 3];
      if (!free && !isPinned(node)) continue;
      placed.push(left, top, right, bottom);
    }
    ctx.globalAlpha = hasEmphasis || isPinned(node) ? 1 : .9;
    ctx.strokeText(node.s.title, x, y); ctx.fillText(node.s.title, x, y);
  }
  ctx.globalAlpha = 1;
}

/** Spatial indexes, hit testing, label placement, the draw routine, fit, position persistence and related-section emphasis. */
function defineSceneOperations(scene: CanvasScene): void {
  scene.reusableHitBuckets = [];
  scene.rebuildSpatialIndex = function () { if (!scene.nodeSpatialIndexDirty) return; for (const bucket of scene.spatialBuckets.values()) { bucket.length = 0; scene.reusableHitBuckets.push(bucket); } scene.spatialBuckets.clear(); for (const node of scene.nodes) { const x = Math.floor(node.x / scene.cellSize), y = Math.floor(node.y / scene.cellSize), key = `${x},${y}`; let bucket = scene.spatialBuckets.get(key); if (!bucket) { bucket = scene.reusableHitBuckets.pop() || []; scene.spatialBuckets.set(key, bucket); } bucket.push(node); } scene.nodeSpatialIndexDirty = false; };
  scene.rebuildEdgeSpatialIndex = function () { if (!scene.edgeSpatialIndexDirty) return; for (const bucket of scene.edgeSpatialBuckets.values()) { bucket.length = 0; scene.reusableEdgeBuckets.push(bucket); } scene.edgeSpatialBuckets.clear(); scene.longSpatialEdges.length = 0; const add = (x: number, y: number, edge: Edge) => { const key = `${x},${y}`; let bucket = scene.edgeSpatialBuckets.get(key); if (!bucket) { bucket = scene.reusableEdgeBuckets.pop() || []; scene.edgeSpatialBuckets.set(key, bucket); } bucket.push(edge); }; for (const edge of scene.edgeList) { let x = Math.floor(edge.a.x / scene.cellSize), y = Math.floor(edge.a.y / scene.cellSize); const endX = Math.floor(edge.b.x / scene.cellSize), endY = Math.floor(edge.b.y / scene.cellSize), steps = Math.abs(endX - x) + Math.abs(endY - y); if (steps > 32) { scene.longSpatialEdges.push(edge); continue; } add(x, y, edge); const dx = edge.b.x - edge.a.x, dy = edge.b.y - edge.a.y, stepX = Math.sign(dx), stepY = Math.sign(dy), deltaX = dx === 0 ? Infinity : scene.cellSize / Math.abs(dx), deltaY = dy === 0 ? Infinity : scene.cellSize / Math.abs(dy); let maxX = dx === 0 ? Infinity : ((stepX > 0 ? (x + 1) * scene.cellSize : x * scene.cellSize) - edge.a.x) / dx, maxY = dy === 0 ? Infinity : ((stepY > 0 ? (y + 1) * scene.cellSize : y * scene.cellSize) - edge.a.y) / dy, guard = 0; while ((x !== endX || y !== endY) && guard++ < 34) { if (maxX < maxY) { x += stepX; maxX += deltaX; add(x, y, edge); } else if (maxY < maxX) { y += stepY; maxY += deltaY; add(x, y, edge); } else { if (stepX) add(x + stepX, y, edge); if (stepY) add(x, y + stepY, edge); x += stepX; y += stepY; maxX += deltaX; maxY += deltaY; add(x, y, edge); } } } scene.edgeSpatialIndexDirty = false; };
  scene.visibleNodesInBounds = function (left: number, right: number, top: number, bottom: number, result: Node[] = []): Node[] { result.length = 0; for (let x = Math.floor(left / scene.cellSize); x <= Math.floor(right / scene.cellSize); x++)for (let y = Math.floor(top / scene.cellSize); y <= Math.floor(bottom / scene.cellSize); y++) { const bucket = scene.spatialBuckets.get(`${x},${y}`); if (bucket) for (const node of bucket) result.push(node); } return result; };
  scene.visibleEdgesInBounds = function (left: number, right: number, top: number, bottom: number, result: Edge[] = []): Edge[] { result.length = 0; scene.edgeSpatialQueryBounds.left = left; scene.edgeSpatialQueryBounds.right = right; scene.edgeSpatialQueryBounds.top = top; scene.edgeSpatialQueryBounds.bottom = bottom; const stamp = ++scene.edgeQueryStamp; const push = (edge: Edge) => { if (edge.drawStamp !== stamp) { edge.drawStamp = stamp; result.push(edge); } }; for (const edge of scene.longSpatialEdges) { if (segmentMayIntersectBounds(edge.a.x, edge.a.y, edge.b.x, edge.b.y, scene.edgeSpatialQueryBounds)) push(edge); } const minX = Math.floor((left - scene.cellSize) / scene.cellSize), maxX = Math.floor((right + scene.cellSize) / scene.cellSize), minY = Math.floor((top - scene.cellSize) / scene.cellSize), maxY = Math.floor((bottom + scene.cellSize) / scene.cellSize); for (let x = minX; x <= maxX; x++)for (let y = minY; y <= maxY; y++) { const bucket = scene.edgeSpatialBuckets.get(`${x},${y}`); if (bucket) for (const edge of bucket) push(edge); } return result; };
  scene.worldAt = function (clientX: number, clientY: number) { const box = scene.graph.getBoundingClientRect(); const point = screenToGraphPoint(clientX, clientY, { originLeft: box.left, originTop: box.top, panX: graphUi.graphPanX, panY: graphUi.graphPanY, zoom: graphUi.graphZoom }); return { ...point, screenX: clientX - box.left, screenY: clientY - box.top }; };
  scene.hitTest = function (clientX: number, clientY: number): Node | null {
    const p = scene.worldAt(clientX, clientY); let hit: Node | null = null, best = Infinity;
    // During the short initial layout, hit-test the same LOD tier that is painted instead
    // of returning null while its spatial index is not yet stable.
    if (scene.layoutInProgress) { for (const node of scene.lodTierSet ? scene.lodTierNodes : scene.nodes) { if (!scene.isNodeInLod(node)) continue; const dist2 = graphNodeHitDistanceSquared(p.x, p.y, node.x, node.y, node.radius); if (dist2 !== null && dist2 < best) { best = dist2; hit = node; } } return hit; }
    scene.rebuildSpatialIndex(); const cx = Math.floor(p.x / scene.cellSize), cy = Math.floor(p.y / scene.cellSize); for (let gx = cx - 1; gx <= cx + 1; gx++)for (let gy = cy - 1; gy <= cy + 1; gy++)for (const node of scene.spatialBuckets.get(`${gx},${gy}`) || []) { if (!scene.isNodeInLod(node)) continue; const dist2 = graphNodeHitDistanceSquared(p.x, p.y, node.x, node.y, node.radius); if (dist2 !== null && dist2 < best) { best = dist2; hit = node; } } return hit;
  };
  scene.positionTooltip = function (node: Node, excerpt = false) { scene.tooltipAnchor.style.left = `${Math.round(graphUi.graphPanX + node.x * graphUi.graphZoom)}px`; scene.tooltipAnchor.style.top = `${Math.round(graphUi.graphPanY + node.y * graphUi.graphZoom)}px`; scene.tooltipAnchor.dataset.tooltip = `${node.s.title} · ${node.s.file} · ${langText("linia", "line")} ${node.s.line}${excerpt ? ` — ${graphSectionTooltipExcerpt(node.s, 100)}` : ""}`; if (excerpt) scene.tooltipAnchor.dataset.tooltipKind = "section-preview"; else delete scene.tooltipAnchor.dataset.tooltipKind; };
  scene.hideNodeTooltip = function () { hideAppTooltip(); scene.tooltipAnchor.removeAttribute("data-tooltip"); delete scene.tooltipAnchor.dataset.tooltipKind; };
  scene.announce = function (node: Node | null) { if (!node) { scene.canvas.setAttribute("aria-label", langText("Mapa powiązań", "Map of links")); return; } scene.canvas.setAttribute("aria-label", langText(`Mapa powiązań. Wybrane: ${node.s.title}, plik ${node.s.file}, linia ${node.s.line}. Użyj strzałek, aby przejść dalej; Enter otwiera sekcję.`, `Map of links. Chosen: ${node.s.title}, file ${node.s.file}, line ${node.s.line}. Use arrow keys to move on; Enter opens the section.`)); scene.live.textContent = langText(`${node.s.title}, ${node.s.file}, linia ${node.s.line}`, `${node.s.title}, ${node.s.file}, line ${node.s.line}`); };
  scene.scheduleDraw = function () { if (scene.drawFrame) return; scene.drawFrame = requestAnimationFrame(() => { scene.drawFrame = 0; if (!scene.cancelled && scene.renderToken === graphUi.graphRenderToken) scene.drawNow(); }); };
  scene.recomputeLabels = function () {
    scene.labelTimer = undefined; scene.labelLayoutDirty = false; scene.labelsVisible.clear(); if (!graphUi.graphShowLabels) return; // Labels by importance: H1 always, the lower levels as the view comes closer (a small graph shows them all from the start).
    const zoomForLabels = graphUi.graphZoom * (scene.nodes.length <= 60 ? 2.5 : scene.nodes.length <= 200 ? 1.4 : 1);
    scene.ctx.font = `560 12px ${scene.theme.font}`; const boxes = new Map<string, { left: number; top: number; right: number; bottom: number }[]>(), size = 128; const candidates: ({ node: Node; left: number; top: number; width: number; height: number; important: boolean })[] = [];
    const leftWorld = -graphUi.graphPanX / graphUi.graphZoom - 320, rightWorld = (scene.viewportWidth - graphUi.graphPanX) / graphUi.graphZoom + 320, topWorld = -graphUi.graphPanY / graphUi.graphZoom - 40, bottomWorld = (scene.viewportHeight - graphUi.graphPanY) / graphUi.graphZoom + 40;
    const labelNodes = !scene.layoutInProgress && !graphUi.graphMotion && !scene.nodeSpatialIndexDirty ? scene.visibleNodesInBounds(leftWorld, rightWorld, topWorld, bottomWorld, scene.labelNodeScratch) : (scene.lodTierSet ? scene.lodTierNodes : scene.nodes);
    for (const node of labelNodes) { const importantNode = node === scene.hoveredNode || node === scene.focusedNode || node === scene.relatedNode || node.s.id === graphUi.selectedGraphSection?.id; if (!importantNode && !labelVisibleAtZoom(node.s.level, zoomForLabels)) continue; if (!scene.isNodeInLod(node) || node.x < leftWorld - node.radius || node.x > rightWorld + node.radius || node.y < topWorld || node.y > bottomWorld) continue; // Labels keep their size on the screen at every zoom (12 px, an H1 13 px bold), so the boxes are in screen pixels.
      const left = graphUi.graphPanX + (node.x + node.radius) * graphUi.graphZoom + 6, top = graphUi.graphPanY + node.y * graphUi.graphZoom - 9, width = Math.min(Math.max(12, scene.ctx.measureText(node.s.title).width * (node.s.level === 1 ? 1.12 : 1)), 260), height = 16; candidates.push({ node, left, top, width, height, important: node === scene.hoveredNode || node === scene.focusedNode || node === scene.relatedNode || node.s.id === graphUi.selectedGraphSection?.id }); }
    candidates.sort((a, b) => Number(b.important) - Number(a.important) || a.node.s.level - b.node.s.level || b.node.radius - a.node.radius);
    for (const c of candidates) {
      const box = { left: c.left, top: c.top, right: c.left + c.width, bottom: c.top + c.height }; const x0 = Math.floor(box.left / size), x1 = Math.floor(box.right / size), y0 = Math.floor(box.top / size), y1 = Math.floor(box.bottom / size); let collision = false; for (let x = x0; x <= x1 && !collision; x++)for (let y = y0; y <= y1 && !collision; y++)for (const other of boxes.get(`${x},${y}`) || []) { if (box.left < other.right + 9 && box.right + 9 > other.left && box.top < other.bottom + 5 && box.bottom + 5 > other.top) { collision = true; break; } }
      if (!collision || c.important) { scene.labelsVisible.add(c.node.key); for (let x = x0; x <= x1; x++)for (let y = y0; y <= y1; y++) { const key = `${x},${y}`, bucket = boxes.get(key) || []; bucket.push(box); boxes.set(key, bucket); } }
    }
  };
  scene.scheduleLabels = function () { scene.labelLayoutDirty = true; if (scene.labelTimer !== undefined) return; scene.labelTimer = window.setTimeout(() => { if (scene.cancelled || scene.renderToken !== graphUi.graphRenderToken) { scene.labelTimer = undefined; return; } if (scene.fastViewportInteraction) { scene.labelTimer = undefined; return; } scene.recomputeLabels(); scene.scheduleDraw(); }, 110); };
  scene.drawNow = function () {
    if (scene.cancelled || scene.renderToken !== graphUi.graphRenderToken) return;
    scene.updateLodTier();
    scene.canvas.style.transform = "none";
    const devicePixelRatio = Math.max(1, window.devicePixelRatio || 1); scene.dpr = scene.nodes.length > 12000 ? 1 : scene.nodes.length > 4000 ? Math.min(1.25, devicePixelRatio) : Math.min(2, devicePixelRatio); const desiredWidth = Math.max(1, Math.round(scene.graph.clientWidth || scene.viewportWidth)), desiredHeight = Math.max(1, Math.round(scene.graph.clientHeight || scene.viewportHeight));
    if (desiredWidth !== scene.viewportWidth || desiredHeight !== scene.viewportHeight) { scene.viewportWidth = desiredWidth; scene.viewportHeight = desiredHeight; scene.canvas.width = Math.round(scene.viewportWidth * scene.dpr); scene.canvas.height = Math.round(scene.viewportHeight * scene.dpr); scene.canvas.style.width = `${scene.viewportWidth}px`; scene.canvas.style.height = `${scene.viewportHeight}px`; scene.labelLayoutDirty = true; }
    if (scene.canvas.width !== Math.round(scene.viewportWidth * scene.dpr) || scene.canvas.height !== Math.round(scene.viewportHeight * scene.dpr)) { scene.canvas.width = Math.round(scene.viewportWidth * scene.dpr); scene.canvas.height = Math.round(scene.viewportHeight * scene.dpr); }
    if (!scene.layoutInProgress && scene.nodeSpatialIndexDirty) scene.rebuildSpatialIndex();
    if (!scene.layoutInProgress && !graphUi.graphMotion && !scene.fastViewportInteraction && scene.edgeSpatialIndexDirty) scene.rebuildEdgeSpatialIndex();
    if (scene.labelLayoutDirty && graphUi.graphShowLabels && scene.labelTimer === undefined) scene.scheduleLabels();
    scene.ctx.setTransform(scene.dpr, 0, 0, scene.dpr, 0, 0); scene.ctx.clearRect(0, 0, scene.viewportWidth, scene.viewportHeight); scene.ctx.save(); scene.ctx.translate(graphUi.graphPanX, graphUi.graphPanY); scene.ctx.scale(graphUi.graphZoom, graphUi.graphZoom);
    const worldLeft = -graphUi.graphPanX / graphUi.graphZoom - 40, worldRight = (scene.viewportWidth - graphUi.graphPanX) / graphUi.graphZoom + 40, worldTop = -graphUi.graphPanY / graphUi.graphZoom - 30, worldBottom = (scene.viewportHeight - graphUi.graphPanY) / graphUi.graphZoom + 30;
    const focus = scene.hoveredNode || scene.relatedNode || scene.focusedNode || (graphUi.selectedGraphSection ? scene.byId.get(graphUi.selectedGraphSection.id) || null : null); const hasEmphasis = !!focus; const relatedNodes = focus ? (scene.adjByNode.get(focus) || scene.emptyRelatedNodes) : scene.emptyRelatedNodes;
    const useNodeIndex = !scene.layoutInProgress && !scene.nodeSpatialIndexDirty && (!graphUi.graphMotion || scene.fastViewportInteraction);
    const nodeCandidates = useNodeIndex ? scene.visibleNodesInBounds(worldLeft, worldRight, worldTop, worldBottom, scene.visibleNodeScratch) : (scene.lodTierSet ? scene.lodTierNodes : scene.nodes);
    const renderNodes = scene.renderNodeScratch; renderNodes.length = 0;
    const renderedNodeSet = scene.renderedNodeSetScratch; renderedNodeSet.clear();
    for (const node of nodeCandidates) {
      if (!scene.isNodeInLod(node) || node.x + node.radius < worldLeft || node.x - node.radius > worldRight || node.y + node.radius < worldTop || node.y - node.radius > worldBottom) continue;
      renderNodes.push(node); renderedNodeSet.add(node);
    }
    // A selected/hovered vertex remains visible even if it falls outside the sampled LOD tier.
    const priorityNodes = scene.priorityNodeScratch; priorityNodes.length = 0; priorityNodes.push(scene.hoveredNode, scene.relatedNode, scene.focusedNode, scene.keyboardNode, graphUi.selectedGraphSection ? scene.byId.get(graphUi.selectedGraphSection.id) || null : null);
    const appendRenderNode = (node: Node | null) => {
      if (!node || renderedNodeSet.has(node) || !scene.isNodeInLod(node)) return;
      if (node.x + node.radius < worldLeft || node.x - node.radius > worldRight || node.y + node.radius < worldTop || node.y - node.radius > worldBottom) return;
      renderNodes.push(node); renderedNodeSet.add(node);
    };
    for (const node of priorityNodes) appendRenderNode(node);
    // For low-degree selections, keep the immediate neighbourhood visible even when
    // the corresponding vertices are outside the current sampled detail tier.
    for (const anchor of priorityNodes) { if (!anchor || anchor.degree > 28) continue; for (const neighbor of scene.adjByNode.get(anchor) || []) appendRenderNode(neighbor); }
    const useEdgeIndex = !scene.layoutInProgress && !scene.fastViewportInteraction && !graphUi.graphMotion && !scene.edgeSpatialIndexDirty;
    let renderEdges: Edge[];
    if (useEdgeIndex) renderEdges = scene.visibleEdgesInBounds(worldLeft, worldRight, worldTop, worldBottom, scene.renderEdgeScratch);
    else if (scene.lodTierSet) {
      const stamp = ++scene.edgeQueryStamp; renderEdges = scene.renderEdgeScratch; renderEdges.length = 0;
      for (const node of renderNodes) for (const edge of scene.edgesByNode.get(node) || []) { if (edge.drawStamp === stamp) continue; edge.drawStamp = stamp; renderEdges.push(edge); }
    } else renderEdges = scene.edgeList;
    drawEdges(scene, renderEdges, focus, hasEmphasis, worldLeft, worldRight, worldTop, worldBottom);
    drawNodes(scene, renderNodes, focus, relatedNodes, hasEmphasis, worldLeft, worldRight, worldTop, worldBottom);
    if (graphUi.graphShowLabels) drawLabels(scene, renderNodes, focus, relatedNodes, hasEmphasis, worldLeft, worldRight, worldTop, worldBottom);
    scene.ctx.restore(); scene.ctx.globalAlpha = 1; scene.renderedPanX = graphUi.graphPanX; scene.renderedPanY = graphUi.graphPanY; scene.renderedZoom = graphUi.graphZoom;
    scene.syncFlatGraphMinimapViewport(); scene.scheduleFlatGraphMinimapDraw();
  };
  scene.applyView = function () { scene.labelLayoutDirty = true; scene.scheduleLabels(); scene.scheduleDraw(); scene.syncFlatGraphMinimapViewport(); };
  scene.fit = function () { if (!scene.nodes.length) return; let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity; for (const node of scene.nodes) { minX = Math.min(minX, node.x - node.radius - 4); maxX = Math.max(maxX, node.x + node.radius + 4); minY = Math.min(minY, node.y - node.radius - 4); maxY = Math.max(maxY, node.y + node.radius + 4); } const contentW = Math.max(1, maxX - minX), contentH = Math.max(1, maxY - minY), pad = 64; graphUi.graphZoom = Math.max(.025, Math.min(2.2, (scene.viewportWidth - pad * 2) / contentW, (scene.viewportHeight - pad * 2) / contentH)); scene.lodZoomBase = graphUi.graphZoom; scene.updateLodTier(); graphUi.graphPanX = (scene.viewportWidth - contentW * graphUi.graphZoom) / 2 - minX * graphUi.graphZoom; graphUi.graphPanY = (scene.viewportHeight - contentH * graphUi.graphZoom) / 2 - minY * graphUi.graphZoom; scene.applyView(); };
  // Positions of sections no longer shown are kept (another filter, another project), but only the most recent ones: the stored list must not grow for ever.
  scene.savePositions = function () { const all: Record<string, { x: number; y: number }> = {}; for (const node of scene.nodes) all[node.key] = { x: Math.round(node.x * 10) / 10, y: Math.round(node.y * 10) / 10 }; const others = Object.entries(scene.saved).filter(([key]) => !(key in all)).slice(-Math.max(0, MAX_SAVED_POSITIONS - scene.nodes.length)); const next = { ...Object.fromEntries(others), ...all }; try { localStorage.setItem(graphPositionsStorageKey, JSON.stringify(next)); scene.saved = next; } catch { } };
  scene.updateTooltip = function (node: Node | null, excerpt = false) { if (!node) { scene.hideNodeTooltip(); return; } scene.positionTooltip(node, excerpt); showAppTooltip(scene.tooltipAnchor, 0, "right"); };
  scene.setRelatedSection = function (sectionId: string | null) { scene.relatedNode = sectionId ? scene.byId.get(sectionId) || null : null; if (scene.relatedNode) { scene.updateTooltip(scene.relatedNode, true); } else if (scene.hoveredNode) scene.updateTooltip(scene.hoveredNode); else if (scene.focusedNode) scene.updateTooltip(scene.focusedNode); else scene.hideNodeTooltip(); scene.scheduleDraw(); };
  graphUi.graphEmphasisHandler = scene.setRelatedSection;
}

/** Selection/label/motion hooks on the surface, the force-layout tick and ambient motion. */
function setupLayoutAndMotion(scene: CanvasScene): void {
  scene.surface = scene.canvas as GraphCanvasSurface;
  scene.surface.__typenovaSelectSection = (sectionId, fitToViewport) => { scene.focusedNode = scene.byId.get(sectionId) || null; scene.hoveredNode = null; scene.hideNodeTooltip(); if (fitToViewport) { scene.fit(); graphUi.graphAutoFitNextRender = false; } else scene.applyView(); graphUi.graphAnimateNextRender = false; scene.announce(scene.focusedNode); scene.drawNow(); };
  scene.surface.__typenovaUpdateLabels = () => { scene.labelLayoutDirty = true; scene.recomputeLabels(); scene.drawNow(); };
  scene.surface.__typenovaRecolor = () => { scene.recolor(); scene.flatGraphMinimapBaseDirty = true; scene.drawNow(); };
  scene.surface.__typenovaSetLabels = (enabled) => { graphUi.graphShowLabels = enabled; scene.labelLayoutDirty = true; scene.recomputeLabels(); scene.drawNow(); };
  scene.layoutCancelled = false;
  scene.rafMotion = 0;
  scene.forceX = new Float64Array(scene.nodes.length);
  scene.forceY = new Float64Array(scene.nodes.length);
  scene.cellX = new Int32Array(scene.nodes.length);
  scene.cellY = new Int32Array(scene.nodes.length);
  scene.layoutBuckets = new Map<string, number[]>();
  scene.reusableLayoutBuckets = [];
  scene.layoutCellSize = 180;
  scene.tick = (time = 0, floating = false, _elapsedMs = 32) => {
    scene.forceX.fill(0); scene.forceY.fill(0);
    const repel = (i: number, j: number) => { const a = scene.nodes[i], b = scene.nodes[j]; let dx = b.x - a.x, dy = b.y - a.y; let d2 = dx * dx + dy * dy; if (d2 < 1) { const angle = ((i * 31 + j * 17) % 360) * Math.PI / 180; dx = Math.cos(angle); dy = Math.sin(angle); d2 = 1; } const d = Math.sqrt(d2), ux = dx / d, uy = dy / d, r = Math.min(1.6, 1500 / d2); scene.forceX[i] -= ux * r; scene.forceY[i] -= uy * r; scene.forceX[j] += ux * r; scene.forceY[j] += uy * r; const min = a.radius + b.radius + 18; if (d < min) { const push = (min - d) * .075; scene.forceX[i] -= ux * push; scene.forceY[i] -= uy * push; scene.forceX[j] += ux * push; scene.forceY[j] += uy * push; } };
    if (scene.nodes.length <= 400) { for (let i = 0; i < scene.nodes.length; i++)for (let j = i + 1; j < scene.nodes.length; j++)repel(i, j); } else { for (const bucket of scene.layoutBuckets.values()) { bucket.length = 0; scene.reusableLayoutBuckets.push(bucket); } scene.layoutBuckets.clear(); for (let i = 0; i < scene.nodes.length; i++) { const x = Math.floor(scene.nodes[i].x / scene.layoutCellSize), y = Math.floor(scene.nodes[i].y / scene.layoutCellSize); scene.cellX[i] = x; scene.cellY[i] = y; const key = `${x},${y}`; let group = scene.layoutBuckets.get(key); if (!group) { group = scene.reusableLayoutBuckets.pop() || []; scene.layoutBuckets.set(key, group); } group.push(i); } for (let i = 0; i < scene.nodes.length; i++) { const x = scene.cellX[i], y = scene.cellY[i]; for (let gx = x - 2; gx <= x + 2; gx++)for (let gy = y - 2; gy <= y + 2; gy++)for (const j of scene.layoutBuckets.get(`${gx},${gy}`) || []) { if (j <= i) continue; const dx = scene.nodes[j].x - scene.nodes[i].x, dy = scene.nodes[j].y - scene.nodes[i].y; if (dx * dx + dy * dy <= 230 * 230) repel(i, j); } } }
    for (const edge of scene.edgeList) { const dx = edge.b.x - edge.a.x, dy = edge.b.y - edge.a.y, dist = Math.max(.001, Math.hypot(dx, dy)), desired = edge.kind === "tree" ? 82 : edge.kind === "section" ? 100 : 142, strength = edge.kind === "tree" ? .013 : edge.kind === "section" ? .011 : .008, pull = (dist - desired) * strength, px = dx / dist * pull, py = dy / dist * pull; scene.forceX[edge.a.index] += px; scene.forceY[edge.a.index] += py; scene.forceX[edge.b.index] -= px; scene.forceY[edge.b.index] -= py; }
    for (let i = 0; i < scene.nodes.length; i++) { const node = scene.nodes[i]; if (node.dragging) continue; if (floating) { scene.forceX[i] += Math.sin(time * .00091 + i * 1.731) * .085; scene.forceY[i] += Math.cos(time * .00073 + i * 2.417) * .085; } node.vx = (node.vx + scene.forceX[i] - node.x * .001) * .82; node.vy = (node.vy + scene.forceY[i] - node.y * .001) * .82; node.x += node.vx; node.y += node.vy; }
    scene.flatGraphMinimapBaseDirty = true;
  };
  scene.stopAmbient = () => { scene.layoutCancelled = true; if (scene.rafMotion) cancelAnimationFrame(scene.rafMotion); scene.rafMotion = 0; if (graphUi.graphAmbientMotionStop === scene.stopAmbient) graphUi.graphAmbientMotionStop = null; scene.savePositions(); scene.drawNow(); };
  scene.startAmbient = () => { if (!graphUi.graphMotion || scene.cancelled || scene.renderToken !== graphUi.graphRenderToken || graphUi.graphAmbientMotionStop || graphUi.stopGraphLayout) return; let lastDraw = 0, lastTick = 0; scene.layoutCancelled = false; const animate = (time: number) => { if (scene.layoutCancelled || scene.cancelled || scene.renderToken !== graphUi.graphRenderToken || !graphUi.graphMotion) { scene.stopAmbient(); return; } if (time - lastDraw >= 50) { scene.tick(time, true, lastTick ? Math.min(48, time - lastTick) : 40); lastTick = time; scene.drawNow(); lastDraw = time; } scene.rafMotion = requestAnimationFrame(animate); }; graphUi.graphAmbientMotionStop = scene.stopAmbient; graphUi.graphAmbientMotionStart = scene.startAmbient; scene.rafMotion = requestAnimationFrame(animate); };
  graphUi.graphAmbientMotionStart = scene.startAmbient;
  scene.surface.__typenovaSetMotion = (enabled) => { if (enabled) scene.startAmbient(); else if (graphUi.graphAmbientMotionStop) graphUi.graphAmbientMotionStop(); };
}

/** Pointer, wheel and keyboard handlers on the canvas and the zoom/fit buttons. */
function bindCanvasEvents(scene: CanvasScene): void {
  scene.canvas.addEventListener("pointermove", event => {
    const pe = event as PointerEvent;
    if (scene.panGesture && pe.pointerId === scene.panGesture.pointerId) { const dx = pe.clientX - scene.panGesture.startX, dy = pe.clientY - scene.panGesture.startY; if (Math.hypot(dx, dy) > 3) scene.panGesture.moved = true; if (scene.panGesture.node) { if (scene.panGesture.moved) { scene.panGesture.node.dragging = true; scene.panGesture.node.x = scene.panGesture.nodeX + dx / graphUi.graphZoom; scene.panGesture.node.y = scene.panGesture.nodeY + dy / graphUi.graphZoom; scene.panGesture.node.vx = 0; scene.panGesture.node.vy = 0; scene.flatGraphMinimapBaseDirty = true; scene.labelLayoutDirty = true; scene.markViewportInteracting(); scene.scheduleDraw(); } } else { graphUi.graphPanX = scene.panGesture.panX + dx; graphUi.graphPanY = scene.panGesture.panY + dy; scene.labelLayoutDirty = true; scene.markViewportInteracting(); scene.applyViewportPreviewTransform(); } return; }
    const next = scene.hitTest(pe.clientX, pe.clientY); if (next !== scene.hoveredNode) { scene.hoveredNode = next; if (next) { scene.positionTooltip(next); showAppTooltip(scene.tooltipAnchor, 0, "right"); } else { scene.hideNodeTooltip(); } scene.labelLayoutDirty = true; scene.scheduleLabels(); scene.scheduleDraw(); }
  });
  scene.canvas.addEventListener("pointerdown", event => { const pe = event as PointerEvent; if (pe.button !== 0) return; scene.canvas.focus({ preventScroll: true }); const node = scene.hitTest(pe.clientX, pe.clientY); scene.focusedNode = node || scene.focusedNode; if (node) { scene.keyboardNode = node; scene.positionTooltip(node); hideAppTooltip(); } else scene.hideNodeTooltip(); scene.panGesture = { pointerId: pe.pointerId, startX: pe.clientX, startY: pe.clientY, panX: graphUi.graphPanX, panY: graphUi.graphPanY, node, nodeX: node?.x || 0, nodeY: node?.y || 0, moved: false }; try { scene.canvas.setPointerCapture(pe.pointerId); } catch { } pe.preventDefault(); });
  scene.finishPointer = (event: PointerEvent) => { const gesture = scene.panGesture; if (!gesture || gesture.pointerId !== event.pointerId) return; scene.panGesture = null; if (gesture.node) { gesture.node.dragging = false; if (gesture.moved) { scene.nodeSpatialIndexDirty = true; scene.edgeSpatialIndexDirty = true; scene.savePositions(); scene.rebuildSpatialIndex(); scene.scheduleLabels(); } else if (event.type === "pointerup") { selectGraphSection(gesture.node.s); } } else if (event.type === "pointerup" && !gesture.moved && graphUi.selectedGraphSection) closeGraphPreview(true); if (gesture.moved) scene.scheduleDraw(); };
  scene.canvas.addEventListener("pointerup", scene.finishPointer);
  scene.canvas.addEventListener("pointercancel", scene.finishPointer);
  scene.canvas.addEventListener("pointerleave", () => { if (!scene.panGesture && scene.hoveredNode) { scene.hoveredNode = null; if (!scene.relatedNode) scene.hideNodeTooltip(); scene.scheduleDraw(); } });
  scene.canvas.addEventListener("wheel", event => { event.preventDefault(); const pe = event as WheelEvent, box = scene.graph.getBoundingClientRect(), mx = pe.clientX - box.left, my = pe.clientY - box.top, next = zoomGraphAtPoint({ zoom: graphUi.graphZoom, panX: graphUi.graphPanX, panY: graphUi.graphPanY }, pe.deltaY < 0 ? 1.12 : 1 / 1.12, mx, my, { minZoom: .025, maxZoom: 2.8 }); graphUi.graphZoom = next.zoom; graphUi.graphPanX = next.panX; graphUi.graphPanY = next.panY; scene.labelLayoutDirty = true; scene.markViewportInteracting(); scene.applyViewportPreviewTransform(); }, { passive: false });
  scene.navigate = function (direction: string) { const origin = scene.focusedNode || scene.nodes.find(node => node.s.id === graphUi.selectedGraphSection?.id) || scene.nodes[0]; if (!origin) return; let candidate: Node | null = null, best = Infinity; for (const node of scene.nodes) { if (node === origin) continue; const dx = node.x - origin.x, dy = node.y - origin.y; const primary = direction === "ArrowRight" ? dx : direction === "ArrowLeft" ? -dx : direction === "ArrowDown" ? dy : -dy; if (primary <= 0) continue; const secondary = direction.startsWith("ArrowLeft") || direction.startsWith("ArrowRight") ? Math.abs(dy) : Math.abs(dx); const score = primary + secondary * 2.4 + (secondary * secondary) / (primary + 1); if (score < best) { best = score; candidate = node; } } if (!candidate) { const index = scene.nodes.indexOf(origin), step = direction === "ArrowLeft" || direction === "ArrowUp" ? -1 : 1; candidate = scene.nodes[(index + step + scene.nodes.length) % scene.nodes.length]; } scene.focusedNode = candidate; scene.keyboardNode = candidate; scene.hoveredNode = null; scene.announce(candidate); scene.positionTooltip(candidate); showAppTooltip(scene.tooltipAnchor, 0, "right"); scene.labelLayoutDirty = true; scene.scheduleDraw(); };
  scene.canvas.addEventListener("keydown", event => { const key = (event as KeyboardEvent).key; if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) { event.preventDefault(); scene.navigate(key); } else if (key === "Enter" || key === " ") { event.preventDefault(); const active = scene.focusedNode || scene.hoveredNode; if (active) selectGraphSection(active.s); } else if (key === "Escape") { scene.hideNodeTooltip(); } });
  scene.surface.__typenovaSelectSection = (sectionId, fitToViewport) => { scene.focusedNode = scene.byId.get(sectionId) || null; scene.hoveredNode = null; scene.hideNodeTooltip(); if (fitToViewport) { scene.fit(); graphUi.graphAutoFitNextRender = false; } else scene.applyView(); graphUi.graphAnimateNextRender = false; scene.announce(scene.focusedNode); scene.drawNow(); };
  $("brainZoomIn").onclick = () => { const old = graphUi.graphZoom; graphUi.graphZoom = Math.min(2.8, graphUi.graphZoom * 1.18); graphUi.graphPanX = scene.viewportWidth / 2 - (scene.viewportWidth / 2 - graphUi.graphPanX) * graphUi.graphZoom / old; graphUi.graphPanY = scene.viewportHeight / 2 - (scene.viewportHeight / 2 - graphUi.graphPanY) * graphUi.graphZoom / old; scene.applyView(); };
  $("brainZoomOut").onclick = () => { const old = graphUi.graphZoom; graphUi.graphZoom = Math.max(.025, graphUi.graphZoom / 1.18); graphUi.graphPanX = scene.viewportWidth / 2 - (scene.viewportWidth / 2 - graphUi.graphPanX) * graphUi.graphZoom / old; graphUi.graphPanY = scene.viewportHeight / 2 - (scene.viewportHeight / 2 - graphUi.graphPanY) * graphUi.graphZoom / old; scene.applyView(); };
  $("brainFit").onclick = scene.fit;
  graphUi.graphEmphasisHandler = scene.setRelatedSection;
}

/** Theme observer, initial fit or layout, and the cleanup hook. */
function startCanvasRender(scene: CanvasScene): void {
  // Redraw when the user changes theme; the same node/edge data is kept in memory.
  graphUi.graphCanvasThemeObserver = new MutationObserver(() => { scene.refreshTheme(); scene.recolor(); scene.flatGraphMinimapBaseDirty = true; scene.labelLayoutDirty = true; scene.scheduleDraw(); });
  graphUi.graphCanvasThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: [...LOOK_ATTRIBUTES, "class", "style"] });
  scene.initialFit = graphUi.graphAutoFitNextRender;
  if (scene.needsLayout) {
    graphUi.graphPanX = scene.viewportWidth / 2; graphUi.graphPanY = scene.viewportHeight / 2; graphUi.graphZoom = 1; scene.applyView();
    let finished = false;
    // Enough steps for the sections to spread out also in a big project (the layout runs in a worker, so the window stays responsive meanwhile).
    const maxIterations = scene.nodes.length > 5000 ? 45 : scene.nodes.length > 2200 ? 70 : scene.nodes.length > 1200 ? 90 : scene.nodes.length > 600 ? 110 : 140;
    const drawEvery = scene.nodes.length > 3000 ? 3 : scene.nodes.length > 1000 ? 2 : 1;
    scene.layoutInProgress = true; scene.nodeSpatialIndexDirty = true; scene.edgeSpatialIndexDirty = true;
    const finalize = () => { if (finished) return; finished = true; scene.layoutInProgress = false; scene.nodeSpatialIndexDirty = true; scene.edgeSpatialIndexDirty = true; graphUi.graphAnimationFrame = 0; graphUi.stopGraphLayout = null; scene.rebuildSpatialIndex(); scene.rebuildEdgeSpatialIndex(); scene.labelLayoutDirty = true; scene.drawNow(); scene.savePositions(); if (scene.initialFit) { scene.fit(); graphUi.graphAutoFitNextRender = false; } else scene.applyView(); graphUi.graphAnimateNextRender = false; if (graphUi.graphMotion) scene.startAmbient(); };
    const applyWorkerPositions = (positions: Float32Array) => { for (let i = 0; i < scene.nodes.length; i++) { scene.nodes[i].x = positions[i * 2]; scene.nodes[i].y = positions[i * 2 + 1]; } scene.nodeSpatialIndexDirty = true; scene.edgeSpatialIndexDirty = true; scene.flatGraphMinimapBaseDirty = true; };
    const runFallbackLayout = () => { let fallbackIterations = 0; const fallback = () => { if (finished || scene.cancelled || scene.renderToken !== graphUi.graphRenderToken) return; scene.tick(); fallbackIterations++; if (fallbackIterations % drawEvery === 0 || fallbackIterations >= maxIterations) scene.drawNow(); if (fallbackIterations < maxIterations) { graphUi.graphAnimationFrame = requestAnimationFrame(fallback); return; } finalize(); }; graphUi.stopGraphLayout = () => { if (finished) return; finished = true; scene.layoutInProgress = false; scene.layoutCancelled = true; if (graphUi.graphAnimationFrame) cancelAnimationFrame(graphUi.graphAnimationFrame); graphUi.graphAnimationFrame = 0; graphUi.stopGraphLayout = null; }; graphUi.graphAnimationFrame = requestAnimationFrame(fallback); };
    const cancelWorker = startForceLayoutWorker(
      scene.nodes.map(node => ({ x: node.x, y: node.y, radius: node.radius })),
      scene.edgeList.map(edge => ({ a: edge.a.index, b: edge.b.index, kind: edge.kind })),
      maxIterations,
      {
        onFrame: result => { if (finished || scene.cancelled || scene.renderToken !== graphUi.graphRenderToken) return; applyWorkerPositions(result.positions); if (result.iteration % Math.max(4, drawEvery * 4) === 0) scene.drawNow(); },
        onDone: result => { if (finished || scene.cancelled || scene.renderToken !== graphUi.graphRenderToken) return; applyWorkerPositions(result.positions); finalize(); },
        onError: () => { if (!finished && !scene.cancelled && scene.renderToken === graphUi.graphRenderToken) runFallbackLayout(); }
      }
    );
    graphUi.stopGraphLayout = () => { if (finished) return; finished = true; scene.layoutInProgress = false; scene.layoutCancelled = true; cancelWorker(); if (graphUi.graphAnimationFrame) cancelAnimationFrame(graphUi.graphAnimationFrame); graphUi.graphAnimationFrame = 0; graphUi.stopGraphLayout = null; };
  } else { scene.layoutInProgress = false; scene.nodeSpatialIndexDirty = true; scene.edgeSpatialIndexDirty = true; scene.rebuildSpatialIndex(); scene.rebuildEdgeSpatialIndex(); scene.drawNow(); if (scene.initialFit) { scene.fit(); graphUi.graphAutoFitNextRender = false; } else scene.applyView(); graphUi.graphAnimateNextRender = false; if (graphUi.graphMotion) scene.startAmbient(); }
  // The place changes its size when the filters or the preview open beside it: the picture is drawn again for the new size, not stretched.
  const sized = new ResizeObserver(() => { if (scene.graph.clientWidth !== scene.viewportWidth || scene.graph.clientHeight !== scene.viewportHeight) scene.scheduleDraw(); });
  sized.observe(scene.graph);
  graphUi.graphCanvasCleanup = () => { scene.cancelled = true; sized.disconnect(); if (scene.drawFrame) cancelAnimationFrame(scene.drawFrame); scene.drawFrame = 0; if (scene.labelTimer !== undefined) clearTimeout(scene.labelTimer); scene.labelTimer = undefined; if (scene.viewportInteractionTimer !== undefined) clearTimeout(scene.viewportInteractionTimer); scene.viewportInteractionTimer = undefined; if (scene.flatGraphMinimapDrawTimer !== undefined) clearTimeout(scene.flatGraphMinimapDrawTimer); scene.flatGraphMinimapDrawTimer = undefined; scene.flatGraphMinimap.onpointerdown = null; scene.flatGraphMinimap.onpointermove = null; scene.flatGraphMinimap.onpointerup = null; scene.flatGraphMinimap.onpointercancel = null; scene.flatGraphMinimap.onlostpointercapture = null; scene.flatGraphMinimap.onkeydown = null; scene.flatGraphMinimap.hidden = true; scene.flatGraphMinimapModel = null; graphUi.graphFlatMinimapReady = false; scene.flatGraphMinimapPointerId = null; if (scene.rafMotion) cancelAnimationFrame(scene.rafMotion); scene.rafMotion = 0; if (graphUi.graphCanvasThemeObserver) { graphUi.graphCanvasThemeObserver.disconnect(); graphUi.graphCanvasThemeObserver = null; } if (graphUi.graphAmbientMotionStop === scene.stopAmbient) { graphUi.graphAmbientMotionStop = null; } if (graphUi.graphAnimationFrame) { cancelAnimationFrame(graphUi.graphAnimationFrame); graphUi.graphAnimationFrame = 0; } if (graphUi.stopGraphLayout) { graphUi.stopGraphLayout = null; } };
}

export function renderGraphCanvas() {
  const scene = {} as CanvasScene;
  if (graphUi.graphCanvasCleanup) { const cleanup = graphUi.graphCanvasCleanup; graphUi.graphCanvasCleanup = null; cleanup(); }
  if (graphUi.graphCanvasThemeObserver) { graphUi.graphCanvasThemeObserver.disconnect(); graphUi.graphCanvasThemeObserver = null; }
  if (graphUi.graphAmbientMotionStop) { graphUi.graphAmbientMotionStop(); graphUi.graphAmbientMotionStop = null; }
  graphUi.graphAmbientMotionStart = null;
  if (graphUi.graphAnimationFrame) { cancelAnimationFrame(graphUi.graphAnimationFrame); graphUi.graphAnimationFrame = 0; }
  if (graphUi.stopGraphLayout) { graphUi.stopGraphLayout(); graphUi.stopGraphLayout = null; }
  scene.graph = $("brainGraph") as HTMLElement;
  scene.filter = (($("brainFilter") as HTMLInputElement).value || "").trim().toLocaleLowerCase();
  scene.visible = graphUi.graphSections.filter(s => (graphUi.graphSelectedFiles === null || graphUi.graphSelectedFiles.has(s.path)) && (!scene.filter || s.title.toLocaleLowerCase().includes(scene.filter) || s.file.toLocaleLowerCase().includes(scene.filter) || s.path.toLocaleLowerCase().includes(scene.filter)));
  scene.status = $("brainStatus") as HTMLElement;
  if (graphUi.graphSections.length) scene.status.textContent = langText(`${graphUi.graphSections.length} nagłówków, widoczne: ${scene.visible.length}`, `${graphUi.graphSections.length} headings, visible: ${scene.visible.length}`);
  scene.baseGraphStatusText = scene.status.textContent || "";
  if (!scene.visible.length) {
    graphUi.graphEmphasisHandler = null; graphUi.hoveredRelatedSectionId = null;
    const noneSelected = graphUi.graphSelectedFiles !== null && graphUi.graphSelectedFiles.size === 0;
    scene.graph.innerHTML = noneSelected
      ? `<div class="brain-empty brain-empty-no-selection"><span class="brain-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m15.5 15.5 5 5"/></svg></span><strong>${langText("Wszystkie dokumenty są ukryte", "All documents are hidden")}</strong><span>${langText("Włącz plik albo folder w Filtrach, aby znów zobaczyć mapę.", "Turn on a file or a folder in Filters to see the map again.")}</span></div>`
      : `<div class="brain-empty"><span class="brain-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m15.5 15.5 5 5"/></svg></span><strong>${langText("Nie znaleziono sekcji", "No sections found")}</strong><span>${langText("Zmień filtr lub wybór plików, albo otwórz projekt zawierający nagłówki Markdown.", "Change the filter or file selection, or open a project containing Markdown headings.")}</span></div>`;
    scene.graph.querySelector<HTMLElement>(".brain-empty-no-selection")?.setAttribute("role", "status");
    return;
  }
  scene.renderToken = ++graphUi.graphRenderToken;
  scene.rect = scene.graph.getBoundingClientRect();
  scene.viewportWidth = Math.max(320, Math.round(scene.rect.width || scene.graph.clientWidth || window.innerWidth - 32));
  scene.viewportHeight = Math.max(260, Math.round(scene.rect.height || scene.graph.clientHeight || window.innerHeight - 170));
  scene.dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  scene.canvas = document.createElement("canvas") as GraphCanvasSurface;
  scene.canvas.className = "brain-canvas";
  scene.canvas.width = Math.round(scene.viewportWidth * scene.dpr);
  scene.canvas.height = Math.round(scene.viewportHeight * scene.dpr);
  scene.canvas.style.width = "100%";
  scene.canvas.style.height = "100%";
  scene.canvas.style.transformOrigin = "0 0";
  scene.canvas.tabIndex = 0;
  scene.canvas.setAttribute("role", "application");
  scene.canvas.setAttribute("aria-label", langText("Mapa powiązań. Przeciągnij tło, aby przesunąć, przeciągnij kółko, aby zmienić jego położenie, użyj kółka myszy do powiększania. Strzałki klawiatury przechodzą między kółkami, Enter otwiera sekcję.", "Map of links. Drag the background to pan, drag a circle to move it, and use the mouse wheel to zoom. Arrow keys move between the circles; Enter opens a section."));
  scene.canvas.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown ArrowLeft ArrowRight Enter Space");
  scene.live = document.createElement("span");
  scene.live.className = "brain-canvas-live";
  scene.live.setAttribute("aria-live", "polite");
  scene.live.setAttribute("aria-atomic", "true");
  scene.tooltipAnchor = document.createElement("span");
  scene.tooltipAnchor.className = "brain-canvas-tooltip-anchor";
  scene.tooltipAnchor.setAttribute("aria-hidden", "true");
  scene.graph.replaceChildren(scene.canvas, scene.live, scene.tooltipAnchor);
  scene.context = scene.canvas.getContext("2d", { alpha: true, desynchronized: true });
  if (!scene.context) {
    // Canvas is supported by all target WebView2 versions; retain a useful failure state rather than silently losing the graph.
    scene.graph.innerHTML = `<div class="brain-empty"><strong>${langText("Nie można narysować mapy", "The map could not be drawn")}</strong><span>${langText("Uruchom aplikację ponownie lub zaktualizuj WebView2.", "Restart the application or update WebView2.")}</span></div>`; return;
  }
  scene.ctx = scene.context as CanvasRenderingContext2D;
  buildCanvasModel(scene);
  initInteractionState(scene);
  setupFlatMinimap(scene);
  defineSceneOperations(scene);
  setupLayoutAndMotion(scene);
  bindCanvasEvents(scene);
  startCanvasRender(scene);
}
