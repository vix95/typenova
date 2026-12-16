/** The open folders of the Project tree are remembered between restarts and between projects, so that the tree comes back as it was left. */
import { documentState } from "../documents/document-state";
import { closedRootsAfter, openUnder, parseExpanded, replaceUnder, rootsToOpen } from "../filesystem/expanded-folders-model";
import { projectTreeState } from "./project-tree-ops";

const STORAGE_KEY = "typenova.project.expandedFolders";
/** The project folders themselves that were left closed (they are open by default). */
const CLOSED_ROOTS_KEY = "typenova.project.closedRoots";
let restoredFor = "";

function readStored(key = STORAGE_KEY): string[] {
  try { return parseExpanded(JSON.parse(localStorage.getItem(key) ?? "[]")); } catch { return []; }
}

/** The project folders to show open at start: all of them but those that were closed when the app was left. */
export function openRootsAtStart(roots: readonly string[]): string[] {
  return rootsToOpen(roots, readStored(CLOSED_ROOTS_KEY));
}

/** Opens the folders that were open the last time these project folders were shown (once for each set of project folders). */
export function restoreExpandedFolders(): void {
  const roots = documentState.projectRoots, key = roots.join("|");
  if (!roots.length || key === restoredFor) return;
  restoredFor = key;
  for (const path of openUnder(readStored(), roots)) projectTreeState.expandedFolders.add(path);
}

/** Remembers which folders are open now (the other projects' entries are left alone). */
export function saveExpandedFolders(): void {
  const roots = documentState.projectRoots;
  if (!roots.length) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(replaceUnder(readStored(), roots, projectTreeState.expandedFolders)));
    localStorage.setItem(CLOSED_ROOTS_KEY, JSON.stringify(closedRootsAfter(readStored(CLOSED_ROOTS_KEY), roots, projectTreeState.expandedFolders)));
  } catch { /* storage unavailable */ }
}
