/**
 * A table of the preview at full size: every table gets a small icon that opens it in a window over the whole program, where its columns have the room they need
 * (the preview pane squeezes a wide table into narrow columns). The window shows a copy of the table; Escape, the cross or a click beside it closes it.
 */
import { langText } from "../i18n/language";
import { ICONS } from "../ui/icons";

let dialog: HTMLDialogElement | null = null;
let opener: HTMLElement | null = null;

const openLabel = (): string => langText("Pokaż tabelę na całym oknie", "Show the table at full size");

/** The heading the table belongs to: the nearest one above it in the preview (empty when it is not drawn, the preview draws only what is near the view). */
function headingAbove(table: HTMLElement): string {
  const root = table.closest("#preview, .markdown-body") ?? document.body;
  const above = Array.from(root.querySelectorAll("h1, h2, h3, h4, h5, h6")).filter(heading => heading.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING);
  return above.at(-1)?.textContent?.trim() ?? "";
}

function ensureDialog(): HTMLDialogElement {
  if (dialog) return dialog;
  dialog = document.createElement("dialog");
  dialog.className = "table-viewer";
  dialog.setAttribute("aria-labelledby", "tableViewerTitle");
  const head = document.createElement("div"); head.className = "table-viewer-head";
  const title = document.createElement("div"); title.className = "table-viewer-title"; title.id = "tableViewerTitle";
  const close = document.createElement("button"); close.type = "button"; close.className = "table-viewer-close"; close.innerHTML = ICONS.close;
  close.addEventListener("click", () => dialog?.close());
  head.append(title, close);
  const body = document.createElement("div"); body.className = "table-viewer-body markdown-body"; body.tabIndex = 0;
  dialog.append(head, body);
  // A click on the dimmed space around the window closes it.
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog?.close(); });
  dialog.addEventListener("close", () => { dialog?.querySelector(".table-viewer-body")?.replaceChildren(); opener?.focus({ preventScroll: true }); opener = null; });
  document.body.append(dialog);
  return dialog;
}

function labelDialog(target: HTMLDialogElement, caption: string): void {
  const close = target.querySelector<HTMLElement>(".table-viewer-close")!;
  const closeLabel = langText("Zamknij tabelę", "Close the table");
  close.dataset.tooltip = closeLabel; close.setAttribute("aria-label", closeLabel);
  target.querySelector(".table-viewer-title")!.textContent = caption || langText("Tabela", "Table");
  const body = target.querySelector<HTMLElement>(".table-viewer-body")!;
  body.setAttribute("aria-label", caption || langText("Tabela", "Table"));
}

export function openTableViewer(table: HTMLTableElement, from: HTMLElement): void {
  const target = ensureDialog();
  opener = from;
  labelDialog(target, headingAbove(table));
  const copy = table.cloneNode(true) as HTMLTableElement;
  copy.classList.add("table-viewer-table");
  target.querySelector(".table-viewer-body")!.replaceChildren(copy);
  if (!target.open) target.showModal();
  target.querySelector<HTMLElement>(".table-viewer-body")!.focus({ preventScroll: true });
}

function labelButton(button: HTMLElement): void {
  const label = openLabel();
  button.dataset.tooltip = label; button.setAttribute("aria-label", label);
}

/** Puts the icon beside every table in `root` that has none yet. */
export function decorateTables(root: HTMLElement): void {
  for (const table of Array.from(root.querySelectorAll<HTMLTableElement>("table"))) {
    if (table.closest(".table-frame, .table-viewer, .cm-editor")) continue;
    const frame = document.createElement("div"); frame.className = "table-frame";
    table.before(frame); frame.append(table);
    const button = document.createElement("button");
    button.type = "button"; button.className = "table-expand"; button.innerHTML = ICONS.expand;
    labelButton(button);
    button.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); openTableViewer(table, button); });
    frame.prepend(button);
  }
}

/** Called once, by the media viewer of the preview. */
export function installTableViewer(): void {
  document.addEventListener("typenova:language-changed", () => { for (const button of Array.from(document.querySelectorAll<HTMLElement>(".table-expand"))) labelButton(button); });
}
