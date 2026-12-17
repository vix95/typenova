/** Debounced preview scheduling and document-to-preview synchronisation. */
import { startFinished } from "../app/boot-guard";
import { showToast } from "../ui/toast";
import { $ } from "../app/dom";
import { previewWanted, syncModeSwitch } from "../app/view-mode";
import { previewBottomSpacer, previewContent, previewTopSpacer } from "../app/workspace-dom";
import { documentState } from "../documents/document-state";
import { hasNoDocument } from "../documents/empty-workspace";
import { documentMode } from "../documents/document-stats";
import { view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { graphPreviewOwnsPreview } from "../graph-ui/preview-host";
import { applyWidths } from "../layout/layout";
import { activatePreviewFallback, renderPreviewFallback } from "./preview-fallback";
import { resizeObserver } from "./preview-observers";
import { blockElements, blockIndex, forceRenderIndices, heightCache, htmlCache, pendingRenderIndices, previewState } from "./preview-state";
import { pagePreviewActive, refreshPagePreview } from "./page-preview";
import { refreshTreePreview, treePreviewActive } from "./tree-preview";
import { dataPreviewActive, refreshDataPreview } from "../data/data-preview";
import { pumpWorker } from "./preview-worker-client";
import { readingShown, syncReading } from "../reading/reading-view";

let previewTimer = 0;
export function clearPreviewCache() {
  for (const element of blockElements.values()) resizeObserver?.unobserve(element);
  htmlCache.clear(); heightCache.clear(); blockElements.clear(); pendingRenderIndices.clear(); forceRenderIndices.clear(); previewState.lastRenderedRange = [-1, -1];
  previewState.previewBlocks = []; blockIndex.clear(); previewState.blockOffsets = [0]; previewState.totalPreviewHeight = 0;
  previewContent.replaceChildren(); previewTopSpacer.style.height = "0px"; previewBottomSpacer.style.height = "0px";
}
export function markStartupReady() {
  const overlay = document.getElementById("startupOverlay");
  if (!overlay || overlay.classList.contains("ready")) return;
  overlay.classList.add("ready"); document.body.classList.remove("booting");
  startFinished(showToast, langText);
  window.setTimeout(() => overlay.remove(), 260);
}
/** The startup screen stays until the first frame of the preview; a worker that never answers must not leave the program covered. */
export function guardStartup(): void {
  window.setTimeout(() => {
    if (!document.body.classList.contains("booting")) return;
    $("renderState").textContent = langText("Podgląd nadal się uruchamia…", "Preview is still starting…");
    markStartupReady();
  }, 8000);
}
export function schedulePreview() {
  if (graphPreviewOwnsPreview) return;
  window.clearTimeout(previewTimer);
  if (pagePreviewActive()) { previewState.updatePending = false; refreshPagePreview(); return; }
  if (treePreviewActive()) { previewState.updatePending = false; refreshTreePreview(); return; }
  if (dataPreviewActive()) { previewState.updatePending = false; refreshDataPreview(); return; }
  if (readingShown()) syncReading();
  const n = view.state.doc.length;
  // Once a document becomes large, always leave synchronous fallback mode.
  if (n >= 250_000) previewState.previewFallbackActive = false;
  previewState.updatePending = true;
  const en = document.documentElement.lang === "en";
  $("renderState").textContent = en ? "Updating preview…" : "Aktualizacja podglądu…";
  // Parsing and rendering run in a Web Worker. A longer debounce for very large
  // sources avoids repeatedly parsing megabytes while the user is still typing.
  const delay = n >= 2_000_000 ? 420 : n >= 750_000 ? 250 : n >= 250_000 ? 150 : 85;
  previewTimer = window.setTimeout(() => {
    if (previewState.previewFallbackActive && view.state.doc.length < 250_000) { previewState.updatePending = false; renderPreviewFallback(); }
    else { try { pumpWorker(); } catch (error) { activatePreviewFallback(error); } }
  }, delay);
}
export function syncPreviewForActiveDocument() {
  const mode = documentMode(documentState.currentPath || documentState.untitledLabel);
  const isPreviewable = mode !== "plain";
  const isNotebook = mode === "notebook";
  const empty = hasNoDocument();
  previewState.previewVisible = isPreviewable && (previewState.readingFullscreen || previewWanted()) && !empty;
  const pane = $("previewPane") as HTMLElement;
  const layout = $("layout") as HTMLElement;
  pane.classList.toggle("hidden", !previewState.previewVisible);
  layout.classList.toggle("preview-hidden", !previewState.previewVisible);
  syncModeSwitch();
  syncReading();
  const formatStatus = $("formatStatus") as HTMLElement | null;
  if (formatStatus) formatStatus.textContent = isNotebook ? "Jupyter Notebook" : mode === "markdown" ? "Markdown" : (documentState.currentPath || documentState.untitledLabel).split(".").pop()?.toUpperCase() || "Text";
  refreshPagePreview();
  refreshTreePreview(true);
  refreshDataPreview(true);
  applyWidths();
  requestAnimationFrame(() => view.requestMeasure());
}
