/** Dragging a terminal, as with documents: by its tab or by the bar of its screen, onto the side of a screen to split there, onto the middle of one to show it in its place, or along the tabs to move it. */
import { dropZone, zoneRect, type Zone } from "../documents/group-model";
import { langText } from "../i18n/language";
import { dropTerminal, moveTerminalTab, tabById, terminalState } from "./terminal-store";

const START_DISTANCE = 6;

interface Drag { id: string; x: number; y: number; active: boolean }
type Target = { kind: "pane"; id: string; zone: Zone } | { kind: "tabs"; slot: number } | null;

let drag: Drag | null = null;
let ghost: HTMLElement | null = null, overlay: HTMLElement | null = null;
let target: Target = null;
/** Where each tab stood when the drag began (screen x and width), so the strip can make room without measuring tabs it has moved. */
let layout: Array<{ id: string; left: number; width: number }> = [];
let gap = 0;

const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;
const tabItems = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("#terminalTabs .terminal-tab[data-id]")];

function measureTabs(): void {
  const strip = document.getElementById("terminalTabs");
  gap = strip ? parseFloat(getComputedStyle(strip).columnGap) || 0 : 0;
  layout = tabItems().map(item => { const box = item.getBoundingClientRect(); return { id: item.dataset.id!, left: box.left, width: box.width }; });
}

/** The tabs move aside to show where the dragged one would land; the dragged one waits there, faded. Without a slot they go back. */
function makeRoom(slot: number | null): void {
  const strip = document.getElementById("terminalTabs");
  if (!strip || !drag || !layout.length) return;
  strip.classList.toggle("is-reordering", slot !== null);
  const order = layout.filter(entry => entry.id !== drag!.id);
  const moved = layout.find(entry => entry.id === drag!.id);
  if (slot !== null && moved) order.splice(slot, 0, moved);
  let x = layout[0].left;
  const wanted = new Map<string, number>();
  for (const entry of slot === null ? layout : order) { wanted.set(entry.id, x); x += entry.width + gap; }
  for (const item of tabItems()) {
    const entry = layout.find(candidate => candidate.id === item.dataset.id);
    const shift = entry && slot !== null ? (wanted.get(entry.id) ?? entry.left) - entry.left : 0;
    item.style.transform = shift ? `translateX(${shift}px)` : "";
    item.classList.toggle("is-drag-source", slot !== null && item.dataset.id === drag.id);
  }
}

/** After the order changed, every tab glides from where it was seen to its new place. */
function glideFrom(before: Map<string, number>): void {
  if (reducedMotion()) return;
  for (const item of tabItems()) {
    const old = before.get(item.dataset.id ?? "");
    const delta = old === undefined ? 0 : old - item.getBoundingClientRect().left;
    if (Math.abs(delta) >= 1) item.animate([{ transform: `translateX(${delta}px)` }, { transform: "translateX(0)" }], { duration: 180, easing: "cubic-bezier(.2, .7, .3, 1)" });
  }
}

/** The terminal a pointer press belongs to: a tab, or the bar of a screen (not its buttons). */
function sourceOf(event: PointerEvent): string | null {
  const element = event.target as HTMLElement | null;
  if (!element || event.button !== 0 || element.closest("button, input, .terminal-tab-close")) return null;
  const tab = element.closest<HTMLElement>(".terminal-tab[data-id]");
  if (tab) return tab.dataset.id ?? null;
  const bar = element.closest<HTMLElement>(".terminal-pane-bar");
  return bar?.closest<HTMLElement>(".terminal-pane")?.dataset.id ?? null;
}

function targetAt(x: number, y: number): Target {
  const under = document.elementFromPoint(x, y);
  const strip = document.getElementById("terminalTabs");
  if (strip && under && strip.contains(under)) {
    // From where the tabs stood when the drag began: those that made room are not where they are drawn.
    const middles = layout.filter(entry => entry.id !== drag?.id).map(entry => entry.left + entry.width / 2);
    return { kind: "tabs", slot: middles.filter(middle => middle < x).length };
  }
  const pane = under?.closest<HTMLElement>("#terminalBody .terminal-pane[data-id]");
  if (!pane || pane.dataset.id === drag?.id) return null;
  const box = pane.getBoundingClientRect();
  return { kind: "pane", id: pane.dataset.id!, zone: terminalState.stage ? "center" : dropZone(box.width, box.height, x - box.left, y - box.top) };
}

function paneBox(id: string): DOMRect | null { return document.querySelector<HTMLElement>(`#terminalBody .terminal-pane[data-id="${id}"]`)?.getBoundingClientRect() ?? null; }

function showTarget(next: Target): void {
  target = next;
  if (next?.kind === "pane") {
    const box = paneBox(next.id);
    if (!box) { hideMarks(); return; }
    overlay ??= document.body.appendChild(Object.assign(document.createElement("div"), { className: "group-drop-overlay" }));
    overlay.setAttribute("aria-hidden", "true");
    const part = zoneRect(next.zone);
    Object.assign(overlay.style, { left: `${box.left + part.left * box.width}px`, top: `${box.top + part.top * box.height}px`, width: `${part.width * box.width}px`, height: `${part.height * box.height}px` });
    overlay.dataset.zone = next.zone;
    overlay.textContent = next.zone === "center" ? langText("Upuść, aby pokazać tutaj", "Drop to show here") : langText("Upuść, aby podzielić ekran", "Drop to split the screen");
    makeRoom(null);
  } else if (next?.kind === "tabs") {
    // The tabs make room where it would land (at once, without gliding, when the system asks for less motion).
    overlay?.remove(); overlay = null;
    makeRoom(next.slot);
  } else { hideMarks(); makeRoom(null); }
}

function hideMarks(): void { overlay?.remove(); overlay = null; }

function finish(apply: boolean): void {
  const done = drag, chosen = target;
  // Where every tab is seen now (moved aside or not), for the glide to its place.
  const before = new Map(tabItems().map(item => [item.dataset.id ?? "", item.getBoundingClientRect().left] as const));
  if (apply && chosen?.kind === "tabs") for (const item of tabItems()) { item.style.transition = "none"; item.style.transform = ""; }
  else makeRoom(null);
  document.getElementById("terminalTabs")?.classList.remove("is-reordering");
  for (const item of tabItems()) item.classList.remove("is-drag-source");
  drag = null; target = null; layout = [];
  ghost?.remove(); ghost = null; hideMarks();
  document.body.classList.remove("terminal-dragging");
  window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("keydown", onKey, true);
  if (!done?.active) return;
  // The release would also click the tab or the bar: that click is not wanted.
  const swallow = (event: Event) => { event.stopPropagation(); event.preventDefault(); };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
  if (!apply || !chosen) return;
  if (chosen.kind === "pane") dropTerminal(done.id, chosen.id, chosen.zone);
  else { moveTerminalTab(done.id, chosen.slot); glideFrom(before); }
  requestAnimationFrame(() => { for (const item of tabItems()) item.style.transition = ""; });
}

function onMove(event: PointerEvent): void {
  if (!drag) return;
  if (!drag.active) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < START_DISTANCE) return;
    drag.active = true;
    measureTabs();
    document.body.classList.add("terminal-dragging");
    ghost = document.body.appendChild(Object.assign(document.createElement("div"), { className: "terminal-drag-ghost", textContent: tabById(drag.id)?.setup.name ?? "" }));
    ghost.setAttribute("aria-hidden", "true");
  }
  if (ghost) { ghost.style.left = `${event.clientX + 12}px`; ghost.style.top = `${event.clientY + 12}px`; }
  showTarget(targetAt(event.clientX, event.clientY));
}

const onUp = (): void => finish(true);
function onKey(event: KeyboardEvent): void { if (event.key === "Escape") { event.stopPropagation(); finish(false); } }

/** Lets terminals be dragged by their tabs and screen bars. */
export function installTerminalDrag(): void {
  document.addEventListener("pointerdown", event => {
    const id = sourceOf(event);
    if (!id || drag) return;
    drag = { id, x: event.clientX, y: event.clientY, active: false };
    window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp); window.addEventListener("keydown", onKey, true);
  });
}
