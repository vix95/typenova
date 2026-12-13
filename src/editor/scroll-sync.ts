/** Synchronised scrolling between editor and preview, with gesture-ownership locking. */
import { preview } from "../app/workspace-dom";
import { registerViewSetup, view } from "./editor-view";
import { editorScrollFor, previewScrollFor, type ScrollPanes } from "./scroll-map";
import { updateMarginViewport } from "./document-margin";
import { updateActiveOutline } from "../outline/outline";
import { cancelQueuedPreviewAnchor } from "../preview/preview-scroll-memory";
import { previewState } from "../preview/preview-state";
import { scheduleVirtualRefresh } from "../preview/virtual-window";
import { installScrollArrows } from "../ui/scroll-arrows";

// Scroll synchronization is locked to the pane the user is actively scrolling.
// This prevents delayed programmatic scroll events and virtual-preview height
// corrections from feeding back into the other pane and causing one-line jitter.
type ScrollPane = "preview" | "editor";
export let scrollSyncIdleTimer = 0;
const SCROLL_SYNC_IDLE_MS = 240;
const SLIP_PX = 60;
export const scrollSyncState = {
  syncScroll: (localStorage.getItem("typenova.syncScroll") !== "false") as boolean,
  scrollSyncOwner: null as ScrollPane | null,
  expectedPreviewScrollTop: null as number | null,
  expectedEditorScrollTop: null as number | null,
};
function findPreviewBlockForLine(line: number): number {
  let lo = 0, hi = previewState.previewBlocks.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (previewState.previewBlocks[mid].startLine <= line) lo = mid + 1; else hi = mid; }
  return Math.max(0, Math.min(previewState.previewBlocks.length - 1, lo - 1));
}
function armScrollSyncIdleTimer(source: ScrollPane) {
  window.clearTimeout(scrollSyncIdleTimer);
  scrollSyncIdleTimer = window.setTimeout(() => {
    if (scrollSyncState.scrollSyncOwner === source) scrollSyncState.scrollSyncOwner = null;
    // Expected positions are only feedback guards for the current scroll burst.
    scrollSyncState.expectedPreviewScrollTop = null;
    scrollSyncState.expectedEditorScrollTop = null;
  }, SCROLL_SYNC_IDLE_MS);
}
function markScrollSyncIntent(source: ScrollPane) {
  cancelQueuedPreviewAnchor();
  if (!scrollSyncState.syncScroll) return;
  scrollSyncState.scrollSyncOwner = source;
  // A real input gesture takes precedence over any pending programmatic target.
  if (source === "preview") scrollSyncState.expectedPreviewScrollTop = null;
  else scrollSyncState.expectedEditorScrollTop = null;
  armScrollSyncIdleTimer(source);
}
function setSyncedScroll(target: ScrollPane, value: number) {
  const element = target === "preview" ? preview : view.scrollDOM;
  const max = Math.max(0, element.scrollHeight - element.clientHeight);
  const next = Math.max(0, Math.min(max, value));
  if (Math.abs(element.scrollTop - next) < 1) return;
  if (target === "preview") scrollSyncState.expectedPreviewScrollTop = next;
  else scrollSyncState.expectedEditorScrollTop = next;
  element.scrollTop = next;
}
function consumeExpectedScroll(target: ScrollPane): boolean {
  const expected = target === "preview" ? scrollSyncState.expectedPreviewScrollTop : scrollSyncState.expectedEditorScrollTop;
  if (expected === null) return false;
  // Treat the next scroll event as programmatic even if layout/scroll-height
  // clamping changed the final value slightly. Actual user intent clears this
  // guard before scrolling, so mismatches should never trigger reverse syncing.
  if (target === "preview") scrollSyncState.expectedPreviewScrollTop = null; else scrollSyncState.expectedEditorScrollTop = null;
  return true;
}
function handleSynchronizedScroll(source: ScrollPane) {
  if (!scrollSyncState.syncScroll) return;
  // One pane owns the current gesture. Ignore scrolls caused by synchronizing
  // the other pane, even if the browser coalesces or delays their scroll events.
  if (scrollSyncState.scrollSyncOwner !== null && scrollSyncState.scrollSyncOwner !== source) { consumeExpectedScroll(source); return; }
  if (consumeExpectedScroll(source)) return;
  if (scrollSyncState.scrollSyncOwner === null) scrollSyncState.scrollSyncOwner = source;
  armScrollSyncIdleTimer(source);
  if (source === "editor") syncPreviewToEditor();
  else syncEditorToPreview();
}
/** The height in the editor at which a block of the preview starts in the source. A block reaches to the start of the next one, so that the blank lines between them do not stop the preview. */
function blockTopInEditor(index: number): number {
  if (index <= 0) return 0;
  if (index >= previewState.previewBlocks.length) return view.contentHeight - view.documentPadding.top - view.documentPadding.bottom;
  const doc = view.state.doc;
  return view.lineBlockAt(doc.line(Math.max(1, Math.min(doc.lines, previewState.previewBlocks[index].startLine))).from).top;
}
function previewAtEditorHeight(y: number): number {
  const line = view.state.doc.lineAt(view.lineBlockAtHeight(y).from).number;
  const index = findPreviewBlockForLine(line);
  const top = blockTopInEditor(index), bottom = Math.max(top + 1, blockTopInEditor(index + 1));
  const fraction = Math.max(0, Math.min(1, (y - top) / (bottom - top)));
  const start = previewState.blockOffsets[index] || 0;
  return start + fraction * Math.max(0, (previewState.blockOffsets[index + 1] ?? start) - start);
}
function scrollPanes(): ScrollPanes {
  const editor = view.scrollDOM;
  return {
    editorMax: editor.scrollHeight - editor.clientHeight,
    previewMax: preview.scrollHeight - preview.clientHeight,
    editorHeight: view.contentHeight - view.documentPadding.top - view.documentPadding.bottom,
    previewHeight: previewState.totalPreviewHeight,
    previewAt: previewAtEditorHeight,
  };
}
let lastEditorTop = 0;
export function syncPreviewToEditor() {
  if (!scrollSyncState.syncScroll || !previewState.previewVisible || !previewState.previewBlocks.length) return;
  const top = view.scrollDOM.scrollTop, target = previewScrollFor(scrollPanes(), top);
  // Source that shows as nearly nothing (a list of link targets) lets the preview stand still, never slip back against the direction of the scrolling.
  const down = top - lastEditorTop, step = target - preview.scrollTop;
  lastEditorTop = top;
  if (down * step < 0 && Math.abs(step) < SLIP_PX) return;
  setSyncedScroll("preview", target);
}
function syncEditorToPreview() {
  if (!scrollSyncState.syncScroll || !previewState.previewBlocks.length) return;
  setSyncedScroll("editor", editorScrollFor(scrollPanes(), preview.scrollTop));
  lastEditorTop = view.scrollDOM.scrollTop;
}
function isScrollNavigationKey(event: KeyboardEvent): boolean {
  return ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)
    && !event.altKey && !event.ctrlKey && !event.metaKey;
}
function attachScrollIntentListeners(element: HTMLElement, source: ScrollPane) {
  element.addEventListener("wheel", () => markScrollSyncIntent(source), { passive: true });
  element.addEventListener("touchstart", () => markScrollSyncIntent(source), { passive: true });
  element.addEventListener("keydown", event => { if (isScrollNavigationKey(event as KeyboardEvent)) markScrollSyncIntent(source); }, true);
  // A scrollbar drag does not emit wheel/touch events. Detect pointer presses
  // close to the vertical scrollbar without treating text selection as intent.
  element.addEventListener("pointerdown", event => {
    const pointer = event as PointerEvent, rect = element.getBoundingClientRect();
    if (pointer.clientX >= rect.right - 18 && pointer.clientX <= rect.right) markScrollSyncIntent(source);
  }, true);
}

export function initScrollSync(): void {
  // Every editor is watched; only the one in use drives the preview and the outline.
  registerViewSetup(target => {
    attachScrollIntentListeners(target.scrollDOM, "editor");
    target.scrollDOM.addEventListener("scroll", () => {
      if (target !== view) return;
      updateMarginViewport();
      updateActiveOutline();
      handleSynchronizedScroll("editor");
    }, { passive: true });
  });
  attachScrollIntentListeners(preview, "preview");
  preview.addEventListener("scroll", () => {
    scheduleVirtualRefresh();
    handleSynchronizedScroll("preview");
  }, { passive: true });
  // The arrows at the edge of each pane scroll it a page, so the panes stay in step through the listeners above.
  installScrollArrows();
}
