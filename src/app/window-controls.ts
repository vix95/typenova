/** The title bar of the program: the window has no frame of the system, so minimizing, maximizing, closing and moving it is done here. The empty places of the bar move the window (`data-tauri-drag-region` in index.html); this module adds the three buttons, and keeps the bar working while a modal dialog makes the rest of the page inert (with a system frame the window could always be moved and closed). */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { langText } from "../i18n/language";
import { $ } from "./dom";

const MAXIMIZE = '<rect x="5.5" y="5.5" width="13" height="13" rx="1.5"/>';
const RESTORE = '<rect x="4.5" y="8" width="11.5" height="11.5" rx="1.5"/><path d="M8 8V6A1.5 1.5 0 0 1 9.5 4.5H18A1.5 1.5 0 0 1 19.5 6v8.5A1.5 1.5 0 0 1 18 16h-2"/>';

const inProgram = (): boolean => "__TAURI_INTERNALS__" in window;

const ACTIONS: Readonly<Record<string, () => Promise<void>>> = {
  windowMinimize: () => getCurrentWindow().minimize(),
  windowMaximize: () => getCurrentWindow().toggleMaximize(),
  windowClose: () => getCurrentWindow().close(),
};

let maximized = false;

function labels(): void {
  const label = (id: string, text: string): void => { const button = $(id); button.dataset.tooltip = text; button.setAttribute("aria-label", text); };
  label("windowMinimize", langText("Minimalizuj", "Minimize"));
  label("windowMaximize", maximized ? langText("Przywróć rozmiar okna", "Restore the window") : langText("Maksymalizuj", "Maximize"));
  label("windowClose", langText("Zamknij", "Close"));
  $("windowControls").setAttribute("aria-label", langText("Okno", "Window"));
}

/** The middle button shows what it will do: maximize, or go back to the normal size (also after the window was maximized in another way). */
async function syncMaximized(): Promise<void> {
  maximized = await getCurrentWindow().isMaximized().catch(() => false);
  $("windowMaximize").querySelector("svg")!.innerHTML = maximized ? RESTORE : MAXIMIZE;
  document.body.classList.toggle("window-maximized", maximized);
  labels();
}

const inside = (box: DOMRect, event: MouseEvent): boolean => event.clientX >= box.left && event.clientX < box.right && event.clientY >= box.top && event.clientY < box.bottom;

/** Whether a mouse event that a modal dialog received (through its backdrop) is over the title bar. */
function overBarBehindDialog(event: MouseEvent): boolean {
  const dialog = event.target;
  return dialog instanceof HTMLDialogElement && dialog.matches(":modal") && !inside(dialog.getBoundingClientRect(), event) && inside($("topbar").getBoundingClientRect(), event);
}

/** A press on the bar moves the window and a click on a button of the window works, instead of closing the dialog. */
function keepBarWorkingBehindDialogs(): void {
  const buttonAt = (event: MouseEvent): string | undefined => Object.keys(ACTIONS).find(id => inside($(id).getBoundingClientRect(), event));
  window.addEventListener("mousedown", event => {
    if (event.button !== 0 || !overBarBehindDialog(event)) return;
    event.preventDefault(); event.stopPropagation();
    if (buttonAt(event)) return;
    void (event.detail === 2 ? getCurrentWindow().toggleMaximize() : getCurrentWindow().startDragging());
  }, true);
  window.addEventListener("click", event => {
    if (!overBarBehindDialog(event)) return;
    event.preventDefault(); event.stopPropagation();
    const id = buttonAt(event);
    if (id) void ACTIONS[id]();
  }, true);
}

export function installWindowControls(): void {
  labels();
  document.addEventListener("typenova:language-changed", labels);
  // Outside the program (the page in a browser while developing) there is no window to control.
  $("windowControls").hidden = !inProgram();
  if (!inProgram()) return;
  for (const [id, run] of Object.entries(ACTIONS)) $(id).addEventListener("click", () => void run());
  window.addEventListener("resize", () => void syncMaximized());
  void syncMaximized();
  keepBarWorkingBehindDialogs();
}
