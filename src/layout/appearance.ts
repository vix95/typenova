/** Applying the look, the text sizes, wrapping and line numbers to the page and to every open editor. */
import type { Extension, Compartment } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { editorThemeCompartment, lineNumbersCompartment, wrapping } from "../editor/compartments";
import { EDITOR_FONT_PIXELS, PREVIEW_FONT_PIXELS, type FontSizeLevel } from "../editor/editor-preferences";
import { dispatchToAllViews, view } from "../editor/editor-view";
import { editorTheme } from "../editor/themes";
import { renderGraphTree } from "../graph-ui/tree-renderer";
import { refreshMermaidTheme } from "../preview/mermaid";
import { heightCache, previewState } from "../preview/preview-state";
import { rebuildBlockOffsets, renderVirtualWindow } from "../preview/virtual-window";
import { syncCustomSelectControl } from "../ui/custom-select";
import { syncChoice } from "../ui/choice";
import { look, onSystemLook, putLookOnPage, rememberLook, type Look } from "./look";

export let lineNumbersEnabled = localStorage.getItem("typenova.lineNumbers") !== "false";
let editorFontSizeLevel: FontSizeLevel = "medium";
let previewFontSizeLevel: FontSizeLevel = "medium";

/** Gives every document the same setting: the ones that are not shown in their saved state, the ones on screen through their editors. */
function reconfigureEverywhere(compartment: Compartment, extension: Extension): void {
  const effects = compartment.reconfigure(extension);
  for (const tab of documentState.tabs) tab.state = tab.state.update({ effects }).state;
  dispatchToAllViews({ effects });
}

/** The heights of the preview's blocks that are not on screen are estimates: they follow the new size at once, and the real ones replace them when the blocks are drawn. */
function scalePreviewEstimates(ratio: number): void {
  for (const [key, height] of heightCache) heightCache.set(key, Math.max(24, height * ratio));
  previewState.previewBlocks = previewState.previewBlocks.map(block => ({ ...block, estimatedHeight: Math.max(24, block.estimatedHeight * ratio) }));
  rebuildBlockOffsets();
  previewState.lastRenderedRange = [-1, -1];
  requestAnimationFrame(() => renderVirtualWindow(true));
}

export function applyFontSize(target: "editor" | "preview", requested: string, persist = true): void {
  const level: FontSizeLevel = requested === "small" || requested === "large" ? requested : "medium";
  const sizes = target === "editor" ? EDITOR_FONT_PIXELS : PREVIEW_FONT_PIXELS;
  const before = sizes[target === "editor" ? editorFontSizeLevel : previewFontSizeLevel];
  if (target === "editor") editorFontSizeLevel = level; else previewFontSizeLevel = level;
  document.documentElement.style.setProperty(`--${target}-font-size`, `${sizes[level]}px`);
  const select = $<HTMLSelectElement>(target === "editor" ? "editorFontSizeSelect" : "previewFontSizeSelect");
  select.value = level;
  syncChoice(select);
  syncCustomSelectControl(select);
  if (persist) localStorage.setItem(`typenova.${target}FontSize`, level);
  requestAnimationFrame(() => view.requestMeasure());
  if (target === "preview" && before !== sizes[level]) scalePreviewEstimates(sizes[level] / before);
}

function syncLookControls(): void {
  for (const [id, value] of [["lookModeSelect", look.mode], ["markerSelect", look.marker]]) {
    const select = $<HTMLSelectElement>(id);
    select.value = value;
    syncChoice(select);
  }
  $<HTMLInputElement>("contrastToggle").checked = look.contrast;
}

/** Puts the look on the page and redraws what does not follow the style sheets by itself (editors' defaults, diagrams, the tree of the map). */
export function showLook(): void {
  putLookOnPage();
  reconfigureEverywhere(editorThemeCompartment, editorTheme());
  syncLookControls();
  refreshMermaidTheme();
  if (document.body.classList.contains("graph-mode") && $("brainView").classList.contains("tree-view-mode")) requestAnimationFrame(() => renderGraphTree());
}

export function applyLook(change: Partial<Look>): void {
  rememberLook(change);
  showLook();
}

export function initLook(): void {
  showLook();
  onSystemLook(showLook);
}

export function setWrapping(enabled: boolean): void {
  localStorage.setItem("typenova.wrap", String(enabled));
  $<HTMLInputElement>("wrapToggle").checked = enabled;
  reconfigureEverywhere(wrapping, enabled ? EditorView.lineWrapping : []);
}

export function setLineNumbers(enabled: boolean): void {
  lineNumbersEnabled = enabled;
  localStorage.setItem("typenova.lineNumbers", String(enabled));
  $<HTMLInputElement>("lineNumbersToggle").checked = enabled;
  reconfigureEverywhere(lineNumbersCompartment, enabled ? lineNumbers() : []);
}
