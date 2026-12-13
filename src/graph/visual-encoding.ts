/**
 * How a section looks in the graph (pure): the size of its dot and its colour.
 *
 * - Size: the level of the heading sets the base (an H1 is the largest), and the explicit links to and from the section make it grow. The area, not the radius,
 *   follows the number of links (radius ∝ √links), so a section with twice the links does not look four times as big; the growth is capped.
 * - Colour: by the level of the heading (one colour per level, the default), by file (each file its own colour, as before), or one colour for all.
 */
export type GraphColorMode = "level" | "file" | "uniform";
export const GRAPH_COLOR_MODES: readonly GraphColorMode[] = ["level", "file", "uniform"];

/** Radius in pixels at zoom 1 for H1 … H6. */
const BASE_RADIUS = [9, 6.5, 5, 4, 3.4, 3.2];
const LINK_GROWTH = 0.35;
const MAX_GROWTH = 2.2;

/** Colours of H1 … H6 for a dark and a light background (each readable on its background and told apart from its neighbours). */
const LEVEL_COLORS = {
  dark: ["#7aa2ff", "#b18cff", "#5fd4c4", "#e6b35a", "#f28fad", "#8a93a6"],
  light: ["#2f5bd3", "#7a45d8", "#138a7c", "#a86f0c", "#c0397a", "#5d6678"],
} as const;

/** Colours for files, when every file has its own. */
export const FILE_PALETTE: readonly string[] = ["#69a9ff", "#79cba6", "#c49bff", "#eac36c", "#f18fa7", "#64c5ce", "#9caeff", "#e5a0d0", "#a7c878", "#eea16b", "#7bb8d4", "#c2a4e8"];

const levelIndex = (level: number): number => Math.max(0, Math.min(5, Math.round(level) - 1));

export function nodeRadius(level: number, links: number): number {
  const base = BASE_RADIUS[levelIndex(level)];
  return base * Math.min(MAX_GROWTH, 1 + LINK_GROWTH * Math.sqrt(Math.max(0, links)));
}

export function levelColor(level: number, light: boolean): string {
  return (light ? LEVEL_COLORS.light : LEVEL_COLORS.dark)[levelIndex(level)];
}

/** A stable small number for a text (the same file always gets the same colour). */
export function stableHash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function fileColor(path: string): string {
  return FILE_PALETTE[stableHash(path.replace(/\\/g, "/").toLowerCase()) % FILE_PALETTE.length];
}

export function isGraphColorMode(value: unknown): value is GraphColorMode {
  return typeof value === "string" && (GRAPH_COLOR_MODES as readonly string[]).includes(value);
}

/** Whether a colour (`#rrggbb`) is light, to choose the colours of a light theme. */
export function isLightColor(hex: string): boolean {
  const full = hex.trim().replace(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i, "#$1$1$2$2$3$3");
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(full);
  if (!match) return false;
  const [r, g, b] = match.slice(1).map(part => parseInt(part, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
}

/** Which labels are worth drawing at a zoom: H1 always, H2 from a moderate zoom, the rest when zoomed in (the hovered and selected ones always, elsewhere). */
export function labelVisibleAtZoom(level: number, zoom: number): boolean {
  if (level <= 1) return true;
  if (level === 2) return zoom >= 0.55;
  if (level === 3) return zoom >= 0.95;
  return zoom >= 1.35;
}
