/** The two dividers of the window: at the side panel, and between the editor and the preview. They are dragged, moved with the arrow keys, and put back with a double click. */
import { $ } from "../app/dom";
import { hideSidebar } from "../app/sidebar";
import { view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { applyWidths, resetWidths, saveWidths, setEditorShare, setSideWidth, widths } from "./layout";

/** A window narrower than this starts without the side panel. */
const NARROW_WINDOW = 900;
const KEY_STEP_PX = 16, KEY_STEP_SHARE = 0.03;

interface Divider { element: HTMLElement; moveTo: (clientX: number) => void; step: (direction: number) => void; label: () => string }

function dividers(): Divider[] {
  const side = document.querySelector<HTMLElement>('.splitter[data-split="outline"]')!, preview = document.querySelector<HTMLElement>('.splitter[data-split="preview"]')!;
  return [
    {
      element: side, step: direction => setSideWidth(widths.side + direction * KEY_STEP_PX),
      moveTo: x => setSideWidth(x - $("outlinePane").getBoundingClientRect().left),
      label: () => langText("Zmień szerokość panelu bocznego", "Resize the side panel"),
    },
    {
      element: preview, step: direction => setEditorShare(widths.editor + direction * KEY_STEP_SHARE),
      moveTo: x => { const left = $("editorPane").getBoundingClientRect().left, right = $("previewPane").getBoundingClientRect().right; setEditorShare((x - left) / Math.max(1, right - left)); },
      label: () => langText("Zmień podział między źródłem a podglądem", "Resize the source and the preview"),
    },
  ];
}

function install(divider: Divider): void {
  const { element } = divider;
  let pointer: number | null = null;
  element.tabIndex = 0;
  const label = (): void => { element.dataset.tooltip = divider.label(); element.setAttribute("aria-label", divider.label()); };
  label();
  document.addEventListener("typenova:language-changed", label);
  element.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    event.preventDefault();
    pointer = event.pointerId;
    element.setPointerCapture(pointer);
    document.body.classList.add("resizing-panels");
  });
  element.addEventListener("pointermove", event => { if (event.pointerId === pointer) divider.moveTo(event.clientX); });
  const finish = (event: PointerEvent): void => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    document.body.classList.remove("resizing-panels");
    saveWidths();
    view.requestMeasure();
  };
  element.addEventListener("pointerup", finish);
  element.addEventListener("pointercancel", finish);
  element.addEventListener("dblclick", resetWidths);
  element.addEventListener("keydown", event => {
    const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    divider.step(direction);
    saveWidths();
  });
}

export function initPaneResize(): void {
  dividers().forEach(install);
  applyWidths();
  if (window.innerWidth <= NARROW_WINDOW) hideSidebar();
}
