/** The order of the project folders in a tree with several of them: dragging the row of a folder, Alt+Up/Down on it and the entries of its context menu. The order is kept with the list of folders, so it comes back at the next start. */
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { basename } from "../filesystem/path-utils";
import { normalizedFsPath } from "../filesystem/project-tree-operations";
import { dropIndex, moveProjectRoot } from "../filesystem/project-roots";
import { renderGraphFilterTree } from "../graph-ui/filter-panel";
import { langText } from "../i18n/language";
import { setProjectRoots } from "./project-roots";
import { renderProjectTree } from "./project-tree-view";
import { markProjectTreeSelection } from "../documents/file-actions";

export type RootMove = "up" | "down" | "top" | "bottom";

/** The heading above the rows counts as the first place: a folder dragged to the very top easily ends there. */
const HEAD_HEIGHT = 40;
let scrollBefore = 0;

const rootRows = (): HTMLElement[] => [...$("projectFiles").querySelectorAll<HTMLElement>('.tree-entry[data-project-root="true"]')];
const rootIndex = (path: string): number => documentState.projectRoots.findIndex(root => normalizedFsPath(root) === normalizedFsPath(path));

/** Whether the folder can be moved that way (it is not at that end of the list already). */
export function canMoveRoot(path: string, move: RootMove): boolean {
  const index = rootIndex(path);
  return index >= 0 && (move === "up" || move === "top" ? index > 0 : index < documentState.projectRoots.length - 1);
}

async function placeRoot(path: string, index: number): Promise<void> {
  const roots = moveProjectRoot(documentState.projectRoots, path, index);
  if (roots.every((root, at) => root === documentState.projectRoots[at])) return;
  setProjectRoots(roots);
  // The rows of the project folders are drawn again in the new order (the folders below them are read again from the disk).
  await renderProjectTree();
  markProjectTreeSelection(documentState.currentPath);
  renderGraphFilterTree();
  const row = rootRows().find(candidate => normalizedFsPath(candidate.dataset.filePath ?? "") === normalizedFsPath(path));
  row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: "nearest" });
  const place = rootIndex(path) + 1;
  $("statusText").textContent = langText(`Przeniesiono folder ${basename(path)} na miejsce ${place} z ${roots.length}`, `Moved the folder ${basename(path)} to place ${place} of ${roots.length}`);
}

export async function moveRoot(path: string, move: RootMove): Promise<void> {
  if (!canMoveRoot(path, move)) return;
  const index = rootIndex(path), last = documentState.projectRoots.length - 1;
  await placeRoot(path, { up: index - 1, down: index + 1, top: 0, bottom: last }[move]);
}

const clearMarks = (): void => { for (const row of rootRows()) row.classList.remove("tree-root-insert-before", "tree-root-insert-after"); };

/** While a folder is dragged only the rows of the folders are shown: an open folder can be longer than the panel, and the place between two would be out of reach. */
export function beginRootDrag(): void {
  scrollBefore = $("projectFiles").scrollTop;
  $("projectFiles").classList.add("tree-root-dragging");
}

export function endRootDrag(): void {
  clearMarks();
  if (!$("projectFiles").classList.contains("tree-root-dragging")) return;
  $("projectFiles").classList.remove("tree-root-dragging");
  $("projectFiles").scrollTop = scrollBefore;
}

/** The place under the pointer, or null when the pointer is outside the tree (a drop there changes nothing). */
function placeAt(path: string, clientX: number, clientY: number): number | null {
  const area = $("projectFiles").getBoundingClientRect();
  if (clientX < area.left || clientX > area.right || clientY < area.top - HEAD_HEIGHT || clientY > area.bottom) return null;
  const middles = rootRows().map(row => { const box = row.getBoundingClientRect(); return box.top + box.height / 2; });
  return dropIndex(middles, rootIndex(path), clientY);
}

/** Draws the line at the place the folder would take. */
export function paintRootDrop(path: string, clientX: number, clientY: number): void {
  clearMarks();
  const place = placeAt(path, clientX, clientY), from = rootIndex(path);
  if (place === null || place === from) return;
  const others = rootRows().filter((_row, index) => index !== from);
  if (place < others.length) others[place].classList.add("tree-root-insert-before");
  else others.at(-1)?.classList.add("tree-root-insert-after");
}

export function dropRoot(path: string, clientX: number, clientY: number): void {
  const place = placeAt(path, clientX, clientY);
  if (place !== null) void placeRoot(path, place);
}
