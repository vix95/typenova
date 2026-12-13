/** The look of the program as the person chose it: light, dark or like the system, the colour of the marker, and high contrast. Kept in `localStorage`, put on the page as attributes that `src/styles/tokens.css` reads. */
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";

export type LookMode = "light" | "dark" | "system";
export type Marker = "yellow" | "mint" | "coral";
export interface Look { mode: LookMode; marker: Marker; contrast: boolean }

const MODE_KEY = "typenova.look.mode", MARKER_KEY = "typenova.look.marker", CONTRAST_KEY = "typenova.look.contrast", OLD_THEME_KEY = "typenova.theme";
const MODES: readonly string[] = ["light", "dark", "system"], MARKERS: readonly string[] = ["yellow", "mint", "coral"];
/** What the five named themes of earlier versions were; a person who chose one keeps a light or a dark window. */
const FROM_OLD_THEME: Record<string, LookMode> = { midnight: "dark", retro: "dark", contrast: "dark", light: "light", newsprint: "light" };

const stored = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* the choice just lasts until the window closes */ } };

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

function readLook(): Look {
  const oldTheme = stored(OLD_THEME_KEY) ?? "";
  const mode = stored(MODE_KEY), marker = stored(MARKER_KEY);
  return {
    mode: mode && MODES.includes(mode) ? mode as LookMode : FROM_OLD_THEME[oldTheme] ?? "system",
    marker: marker && MARKERS.includes(marker) ? marker as Marker : "yellow",
    contrast: readPreferenceFlag(CONTRAST_KEY, oldTheme === "contrast"),
  };
}

export const look: Look = readLook();

export const isDark = (): boolean => look.mode === "dark" || (look.mode === "system" && systemDark.matches);

/** Names the colours in use now: what was drawn (a diagram, a canvas) is drawn again when it changes. */
export const lookKey = (): string => `${isDark() ? "dark" : "light"}${look.contrast ? "-contrast" : ""}`;

/** The attributes of the page that the look is made of, for an observer. */
export const LOOK_ATTRIBUTES = ["data-theme", "data-marker", "data-contrast"];

export function putLookOnPage(): void {
  const { dataset } = document.documentElement;
  dataset.theme = isDark() ? "dark" : "light";
  dataset.marker = look.marker;
  if (look.contrast) dataset.contrast = "high"; else delete dataset.contrast;
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", dataset.theme);
}

export function rememberLook(change: Partial<Look>): void {
  Object.assign(look, change);
  store(MODE_KEY, look.mode);
  store(MARKER_KEY, look.marker);
  writePreferenceFlag(CONTRAST_KEY, look.contrast);
}

/** Calls `listener` when the system goes light or dark while the program follows it. */
export function onSystemLook(listener: () => void): void {
  systemDark.addEventListener("change", () => { if (look.mode === "system") listener(); });
}
