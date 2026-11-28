/**
 * Which scroll position of the preview belongs to one of the editor, and back (pure).
 *
 * The same place of the document is kept at the same relative height of both panes, and that height moves from the top edge (at the start of the document) to the
 * bottom edge (at its end). So the start belongs to the start and the end to the end; with the top edges aligned instead, the last screen of the editor could never
 * bring the preview to its end, and the preview jumped back by that much as soon as the editor moved.
 */
export interface ScrollPanes {
  /** The largest scroll positions. */
  editorMax: number;
  previewMax: number;
  /** The heights of the document in the editor and in the preview, without the padding around it. */
  editorHeight: number;
  previewHeight: number;
  /** The place in the preview that shows what lies at a height of the editor (both without padding); it must not go back as the height grows. */
  previewAt(editorY: number): number;
}

const clamp = (value: number, max: number): number => Math.max(0, Math.min(Math.max(0, max), value));
const SEARCH_STEPS = 24;

/** The scroll position of the preview for one of the editor. */
export function previewScrollFor(panes: ScrollPanes, editorTop: number): number {
  if (panes.editorMax <= 0) return 0;
  const top = clamp(editorTop, panes.editorMax), progress = top / panes.editorMax;
  // At `progress` 1 the height is the whole document: what is not scrolled is the part of it that is in view.
  const y = top + progress * (panes.editorHeight - panes.editorMax);
  return clamp(panes.previewAt(y) - progress * (panes.previewHeight - panes.previewMax), panes.previewMax);
}

/** The scroll position of the editor for one of the preview: the position whose `previewScrollFor` it is, so that going there and back ends in the same place. */
export function editorScrollFor(panes: ScrollPanes, previewTop: number): number {
  if (panes.editorMax <= 0 || previewTop <= 0) return 0;
  if (previewTop >= panes.previewMax) return panes.editorMax;
  let low = 0, high = panes.editorMax;
  for (let step = 0; step < SEARCH_STEPS && high - low > 0.5; step++) {
    const middle = (low + high) / 2;
    if (previewScrollFor(panes, middle) < previewTop) low = middle; else high = middle;
  }
  return (low + high) / 2;
}
