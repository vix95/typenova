/** Comparing two files side by side, read only: from the menu of the tree ("Choose for comparing", then "Compare with …" on another file) or from the search ("Compare with a file…", the open document as it is now against a file). The window is as large as the Git window, with the changes counted and Previous / Next change. */
import { basename } from "../filesystem/path-utils";
import { loadTextFile } from "../filesystem/text-io";
import { langText } from "../i18n/language";
import { chooseOpenFile } from "../ui/file-dialogs";
import { el, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { compareTexts, type CompareRow, type Side } from "./compare-model";
import { view } from "../editor/editor-view";
import { documentState } from "./document-state";

/** Rows beyond this are not drawn (a comparison of such files is still counted). */
const MAX_ROWS = 20_000;

let chosen: string | null = null;

/** The file chosen with "Choose for comparing", for the next "Compare with …". */
export const chosenForComparing = (): string | null => chosen;
export function chooseForComparing(path: string): void {
  chosen = path;
  showToast(langText(`Wybrano ${basename(path)}. Teraz kliknij prawym inny plik i wybierz „Porównaj z ${basename(path)}”.`, `${basename(path)} is chosen. Now right-click another file and choose “Compare with ${basename(path)}”.`));
}

function cell(side: Side | null, kind: CompareRow["kind"], which: "left" | "right"): HTMLElement[] {
  const number = el("span", which === "right" ? "compare-number is-right" : "compare-number", side ? String(side.number) : ""), text = el("span", `compare-text${kind === "changed" ? side ? which === "left" ? " del" : " add" : " gap" : ""}`, side?.text ?? "");
  return [number, text];
}

/** Shows two texts side by side. */
export function showComparison(leftName: string, leftText: string, rightName: string, rightText: string): void {
  const { rows, changes, rough } = compareTexts(leftText, rightText);
  const dialog = el("dialog", "compare-dialog"), content = el("div", "dialog-content"), head = el("div", "compare-head"), title = el("div", "dialog-title"), actions = el("div", "compare-actions");
  const count = changes.length === 1 ? langText("1 zmiana", "1 change") : langText(`${changes.length} zmian${changes.length % 10 >= 2 && changes.length % 10 <= 4 && (changes.length % 100 < 12 || changes.length % 100 > 14) ? "y" : ""}`, `${changes.length} changes`);
  title.id = "compareTitle";
  title.textContent = `${leftName} ↔ ${rightName} · ${changes.length ? count : langText("bez różnic", "no differences")}`;
  dialog.setAttribute("aria-labelledby", title.id);
  const grid = el("div", "compare-grid");
  grid.tabIndex = 0;
  grid.setAttribute("aria-label", langText("Porównanie wiersz po wierszu", "The comparison line by line"));
  // Every row is a grid of its own (the same columns), so that a long line that wraps makes its own row taller.
  const digits = String(Math.max(1, ...rows.map(row => Math.max(row.left?.number ?? 0, row.right?.number ?? 0)))).length;
  grid.style.setProperty("--compare-number", `${digits + 2}ch`);
  const names = el("div", "compare-row compare-names");
  names.append(el("div", "compare-name", leftName), el("div", "compare-name is-right", rightName));
  grid.append(names);
  const drawn = rows.slice(0, MAX_ROWS), rowElements: HTMLElement[][] = [];
  for (const row of drawn) {
    const cells = [...cell(row.left, row.kind, "left"), ...cell(row.right, row.kind, "right")], line = el("div", "compare-row");
    line.append(...cells);
    rowElements.push(cells);
    grid.append(line);
  }
  let at = -1;
  const go = (step: number): void => {
    const reachable = changes.filter(index => index < drawn.length);
    if (!reachable.length) return;
    at = (at + step + reachable.length) % reachable.length;
    rowElements[reachable[at]][1].scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    for (const cells of rowElements) cells.forEach(item => item.classList.remove("is-current"));
    rowElements[reachable[at]].forEach(item => item.classList.add("is-current"));
  };
  const previous = textButton("plain-button", langText("Poprzednia", "Previous"), () => go(-1), "chevronUp"), next = textButton("plain-button", langText("Następna", "Next"), () => go(1), "chevronDown");
  previous.disabled = next.disabled = !changes.length;
  actions.append(previous, next, textButton("plain-button", langText("Zamknij", "Close"), () => dialog.close(), "close"));
  head.append(title, actions);
  content.append(head);
  if (rough) content.append(el("p", "muted", langText("Pliki różnią się za bardzo, żeby dopasować wiersze; pokazano je obok siebie.", "The files differ too much for their lines to be matched; they are shown side by side.")));
  if (rows.length > MAX_ROWS) content.append(el("p", "muted", langText(`Pokazano pierwsze ${MAX_ROWS} wierszy.`, `The first ${MAX_ROWS} rows are shown.`)));
  content.append(grid);
  dialog.append(content);
  dialog.addEventListener("keydown", event => { if (event.key === "F7" || (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp"))) { event.preventDefault(); go(event.shiftKey || event.key === "ArrowUp" ? -1 : 1); } });
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  grid.focus();
  if (changes.length) requestAnimationFrame(() => go(1));
}

async function readText(path: string): Promise<string | null> {
  try { return (await loadTextFile(path)).text; }
  catch (error) { showToast(`${langText("Nie można odczytać", "Could not read")} ${basename(path)}: ${String(error)}`); return null; }
}

/** "Compare with …": the chosen file on the left, this one on the right. */
export async function compareWithChosen(path: string): Promise<void> {
  if (!chosen) return;
  const [left, right] = await Promise.all([readText(chosen), readText(path)]);
  if (left !== null && right !== null) showComparison(basename(chosen), left, basename(path), right);
}

/** The open document as it is now (unsaved changes too) against a file chosen on the disk. */
export async function compareDocumentWithFile(): Promise<void> {
  const path = await chooseOpenFile({ title: langText("Porównaj z plikiem", "Compare with a file") });
  if (!path) return;
  const other = await readText(path);
  if (other === null) return;
  const name = documentState.currentPath ? basename(documentState.currentPath) : documentState.untitledLabel;
  showComparison(basename(path), other, name, view.state.doc.toString());
}
