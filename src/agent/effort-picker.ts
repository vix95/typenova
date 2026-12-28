/** The effort of the model shown as rising bars, as in Claude Code: the button under the field has them filled up to the level in use, and its window has one bar for each level the model knows, with what the level is good for. */
import { langText } from "../i18n/language";
import { el } from "../ui/element";
import { installPopMenu } from "../ui/pop-menu";
import type { Effort } from "./agent-model";

export const effortName = (effort: Effort): string => ({ low: langText("Mały wysiłek", "Low effort"), medium: langText("Średni wysiłek", "Medium effort"), high: langText("Duży wysiłek", "High effort"), xhigh: langText("Bardzo duży wysiłek", "Very high effort"), max: langText("Największy wysiłek", "Greatest effort") })[effort];

const shortName = (effort: Effort): string => ({ low: langText("Mały", "Low"), medium: langText("Średni", "Medium"), high: langText("Duży", "High"), xhigh: langText("Bardzo duży", "Very high"), max: langText("Największy", "Max") })[effort];

const effortAbout = (effort: Effort): string => ({
  low: langText("Szybko i oszczędnie: proste pytania i drobne zmiany", "Fast and frugal: simple questions and small changes"),
  medium: langText("Równowaga szybkości i staranności w codziennej pracy", "A balance of speed and care for everyday work"),
  high: langText("Myśli dłużej: trudniejsze zadania i większe zmiany", "Thinks longer: harder tasks and larger changes"),
  xhigh: langText("Bardzo staranne myślenie nad złożonymi problemami", "Very careful thinking about complex problems"),
  max: langText("Najdłuższe myślenie bez oszczędzania tokenów: najtrudniejsze zadania", "The longest thinking, tokens not spared: the hardest tasks"),
})[effort];

const SVG_NS = "http://www.w3.org/2000/svg", GLYPH_WIDTH = 16, GLYPH_HEIGHT = 12, BAR_GAP = 1;

/** Bars of rising height, one for each level, filled up to `at`. */
function barsGlyph(count: number, at: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "code-effort-glyph");
  svg.setAttribute("viewBox", `0 0 ${GLYPH_WIDTH} ${GLYPH_HEIGHT}`);
  svg.setAttribute("aria-hidden", "true");
  const width = (GLYPH_WIDTH - BAR_GAP * (count - 1)) / count;
  for (let index = 0; index < count; index++) {
    const bar = document.createElementNS(SVG_NS, "rect"), height = GLYPH_HEIGHT * (index + 1) / count;
    bar.setAttribute("x", String(index * (width + BAR_GAP)));
    bar.setAttribute("y", String(GLYPH_HEIGHT - height));
    bar.setAttribute("width", String(width));
    bar.setAttribute("height", String(height));
    bar.setAttribute("rx", "1");
    if (index > at) bar.setAttribute("class", "code-effort-empty");
    svg.append(bar);
  }
  return svg;
}

export interface EffortHost { levels: () => readonly Effort[]; current: () => Effort; choose: (effort: Effort) => void }

/** The button under the field and its window. A level is chosen with a click or with the arrow keys and Enter. */
export function effortPicker(host: EffortHost): { element: HTMLElement; refresh: () => void } {
  const holder = el("span", "menu-holder"), button = el("button", "code-choice code-effort"), words = el("span");
  const menu = el("div", "pop-menu code-effort-menu"), title = el("b", "code-effort-title"), levels = el("div", "code-effort-levels"), about = el("p", "code-effort-about"), hint = el("p", "code-effort-hint");
  button.type = "button";
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  menu.hidden = true;
  menu.setAttribute("role", "menu");
  about.id = "codeEffortAbout";
  menu.append(title, levels, about, hint);
  holder.append(button, menu);

  const label = (): string => langText("Wysiłek modelu", "Effort of the model");
  const levelButtons = (): HTMLButtonElement[] => [...levels.querySelectorAll("button")];
  const draw = (): void => {
    const all = host.levels(), now = all.indexOf(host.current());
    title.textContent = label();
    hint.textContent = langText("Większy wysiłek: staranniej, ale wolniej i drożej. Strzałki wybierają, Enter ustawia.", "More effort: more careful, but slower and dearer. The arrows choose, Enter sets.");
    about.textContent = effortAbout(host.current());
    levels.replaceChildren(...all.map((effort, index) => {
      const level = el("button", "code-effort-level"), track = el("span", "code-effort-track"), bar = el("span", "code-effort-bar");
      level.type = "button";
      level.setAttribute("role", "menuitemradio");
      level.setAttribute("aria-checked", String(index === now));
      level.setAttribute("aria-label", effortName(effort));
      level.setAttribute("aria-describedby", about.id);
      level.classList.toggle("code-effort-filled", index <= now);
      bar.style.height = `${Math.round(100 * (index + 1) / all.length)}%`;
      track.append(bar);
      level.append(track, el("span", "code-effort-name", shortName(effort)));
      const show = (): void => { about.textContent = effortAbout(effort); };
      level.addEventListener("pointerenter", show);
      level.addEventListener("focus", show);
      level.addEventListener("click", () => host.choose(effort));
      return level;
    }));
  };
  const popMenu = installPopMenu(button, menu, draw);
  // It opens on the level in use, not on the first one.
  button.addEventListener("click", () => { if (popMenu.isOpen()) levelButtons().find(level => level.getAttribute("aria-checked") === "true")?.focus({ preventScroll: true }); });
  menu.addEventListener("pointerleave", () => { about.textContent = effortAbout(host.current()); });
  menu.addEventListener("keydown", event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const all = levelButtons(), at = all.indexOf(document.activeElement as HTMLButtonElement), step = event.key === "ArrowRight" ? 1 : -1;
    event.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, at + step))]?.focus();
  });

  return {
    element: holder,
    refresh() {
      const all = host.levels(), name = effortName(host.current());
      words.textContent = name;
      button.replaceChildren(barsGlyph(all.length, all.indexOf(host.current())), words);
      button.dataset.tooltip = label();
      button.setAttribute("aria-label", `${label()}: ${name}`);
      menu.setAttribute("aria-label", label());
    },
  };
}
