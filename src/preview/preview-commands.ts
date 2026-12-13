/** Commands of the preview that have no button: read it in full screen, and draw it again. */
import { $ } from "../app/dom";
import { previewWanted } from "../app/view-mode";
import { dataPreviewActive, refreshDataPreview } from "../data/data-preview";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";
import { pagePreviewActive, refreshPagePreview } from "./page-preview";
import { schedulePreview, syncPreviewForActiveDocument } from "./preview-scheduler";
import { previewState } from "./preview-state";
import { refreshTreePreview, treePreviewActive } from "./tree-preview";

export function refreshPreview(): void {
  if (pagePreviewActive()) refreshPagePreview(true);
  else if (treePreviewActive()) refreshTreePreview(true);
  else if (dataPreviewActive()) refreshDataPreview(true);
  else schedulePreview();
}

export function readFullscreen(): void {
  const pane = $("previewPane");
  if (document.fullscreenElement === pane) { void document.exitFullscreen().catch(() => undefined); return; }
  if (!previewWanted()) { previewState.readingFullscreen = true; syncPreviewForActiveDocument(); if (previewState.previewVisible) schedulePreview(); }
  pane.requestFullscreen().catch(() => {
    stopReading();
    showToast(langText("Pełny ekran nie jest dostępny w tym środowisku.", "Fullscreen is unavailable in this environment."));
  });
}

function stopReading(): void {
  if (!previewState.readingFullscreen) return;
  previewState.readingFullscreen = false;
  syncPreviewForActiveDocument();
}

export function initPreviewCommands(): void {
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) stopReading(); });
}
