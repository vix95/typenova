/** The effort of the model. The button under the field has rising bars filled up to the level in use, as in Claude Code; its window is a slider from "Faster" to "Smarter", as in Atomic Chat, with a dot for each level the model knows, which turns into a moving rainbow at the greatest level ("ultra"). */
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

/** The button under the field and its window. The slider sets the level at once, with the mouse or with the arrow keys. */
export function effortPicker(host: EffortHost): { element: HTMLElement; refresh: () => void } {
  const holder = el("span", "menu-holder"), button = el("button", "code-choice code-effort"), words = el("span");
  const menu = el("div", "pop-menu code-effort-menu"), head = el("div", "code-effort-head"), caption = el("span"), level = el("b");
  const ends = el("div", "code-effort-ends"), faster = el("span"), smarter = el("span");
  const slider = el("div", "code-effort-slider"), track = el("span", "code-effort-track"), fill = el("span", "code-effort-fill"), dots = el("span", "code-effort-dots");
  const range = el("input", "code-effort-range"), about = el("p", "code-effort-about");
  button.type = "button";
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  menu.hidden = true;
  menu.setAttribute("role", "dialog");
  range.type = "range";
  range.min = "0";
  range.step = "1";
  about.id = "codeEffortAbout";
  range.setAttribute("aria-describedby", about.id);
  head.append(caption, level);
  ends.append(faster, smarter);
  track.append(fill, dots);
  slider.append(track, range);
  menu.append(head, ends, slider, about);
  holder.append(button, menu);

  const label = (): string => langText("Wysiłek modelu", "Effort of the model");
  /** Shows the level at `index` of the model's levels: the words, the filled part, the dots above it and the rainbow of the greatest level. */
  const show = (index: number): void => {
    const all = host.levels(), effort = all[index], share = all.length > 1 ? index / (all.length - 1) : 0;
    level.textContent = shortName(effort);
    about.textContent = effortAbout(effort);
    range.value = String(index);
    range.setAttribute("aria-valuetext", effortName(effort));
    slider.style.setProperty("--effort-share", String(share));
    slider.classList.toggle("is-ultra", all.length > 1 && index === all.length - 1);
    [...dots.children].forEach((dot, at) => dot.classList.toggle("is-filled", at <= index));
  };
  const draw = (): void => {
    const all = host.levels();
    caption.textContent = langText("Wysiłek", "Effort");
    faster.textContent = langText("Szybciej", "Faster");
    smarter.textContent = langText("Mądrzej", "Smarter");
    range.max = String(all.length - 1);
    range.setAttribute("aria-label", label());
    dots.replaceChildren(...all.map((_, index) => {
      const dot = el("span", "code-effort-dot");
      dot.style.setProperty("--effort-at", String(all.length > 1 ? index / (all.length - 1) : 0));
      return dot;
    }));
    show(Math.max(0, all.indexOf(host.current())));
  };
  const popMenu = installPopMenu(button, menu, draw);
  // The window has no buttons to take the focus, so the slider takes it.
  button.addEventListener("click", () => { if (popMenu.isOpen()) range.focus({ preventScroll: true }); });
  range.addEventListener("input", () => {
    const index = Number(range.value), effort = host.levels()[index];
    if (!effort) return;
    show(index);
    host.choose(effort);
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
