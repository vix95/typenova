/** The colour mode of the section graph (a setting) and the colour of one section in it, shared by the flat graph and the globe. */
import { fileColor, isGraphColorMode, isLightColor, levelColor, type GraphColorMode } from "../graph/visual-encoding";

const STORAGE_KEY = "typenova.graph.colorMode";

export function graphColorMode(): GraphColorMode {
  try { const stored = localStorage.getItem(STORAGE_KEY); return isGraphColorMode(stored) ? stored : "uniform"; } catch { return "uniform"; }
}

export function setGraphColorMode(mode: GraphColorMode): void {
  try { localStorage.setItem(STORAGE_KEY, mode); } catch { /* the choice lasts for this session */ }
}

/** Whether the theme in use has a light background (the colours of the levels differ for it). */
export function themeIsLight(): boolean {
  return isLightColor(getComputedStyle(document.documentElement).getPropertyValue("--ui-bg").trim());
}

export function sectionColor(section: { level: number; path: string }, mode: GraphColorMode, light: boolean, accent: string): string {
  if (mode === "file") return fileColor(section.path);
  if (mode === "uniform") return accent;
  return levelColor(section.level, light);
}
