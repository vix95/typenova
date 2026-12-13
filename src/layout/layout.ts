/** The widths of the side panel (in pixels) and of the editor beside the preview (a share of the page). The rest follows from the page itself, so nothing is measured here. */
import { $ } from "../app/dom";
import { isRecord, readPreferenceJson } from "../settings/storage";

const KEY = "typenova.widths";
export const SIDE_DEFAULT = 264, SIDE_MIN = 200, SIDE_MAX = 480;
const SHARE_DEFAULT = 0.5, SHARE_MIN = 0.2;

export interface PaneWidths { side: number; editor: number }

const within = (value: unknown, min: number, max: number): number | null => (typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : null);

/** What was stored; earlier versions kept the three panes as shares of the window, of which only the editor against the preview still means something. */
function readWidths(): PaneWidths {
  const stored = readPreferenceJson(KEY, isRecord, {});
  const { outline, editor, preview } = stored;
  const old = typeof outline === "number" && typeof editor === "number" && typeof preview === "number" && editor + preview > 0 ? editor / (editor + preview) : null;
  return {
    side: within(stored.side, SIDE_MIN, SIDE_MAX) ?? SIDE_DEFAULT,
    editor: within(old ?? stored.editor, SHARE_MIN, 1 - SHARE_MIN) ?? SHARE_DEFAULT,
  };
}

export const widths: PaneWidths = readWidths();

export function applyWidths(): void {
  document.body.style.setProperty("--side-width", `${widths.side}px`);
  $("layout").style.setProperty("--editor-share", String(widths.editor));
  $("layout").style.setProperty("--preview-share", String(1 - widths.editor));
}

export function setSideWidth(width: number): void {
  // The page keeps at least half of the window.
  widths.side = Math.round(Math.max(SIDE_MIN, Math.min(SIDE_MAX, window.innerWidth / 2, width)));
  applyWidths();
}

export function setEditorShare(share: number): void {
  widths.editor = Math.max(SHARE_MIN, Math.min(1 - SHARE_MIN, share));
  applyWidths();
}

export function saveWidths(): void {
  try { localStorage.setItem(KEY, JSON.stringify(widths)); } catch { /* the widths are just not remembered */ }
}

export function resetWidths(): void {
  Object.assign(widths, { side: SIDE_DEFAULT, editor: SHARE_DEFAULT });
  applyWidths();
  saveWidths();
}
