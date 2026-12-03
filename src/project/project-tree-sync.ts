/** Keeps the project tree in step with the disk: files added, renamed or removed outside TypeNova show up without reopening the folder. */
import { readVisibleDir } from "./own-files-setting";
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { markProjectTreeSelection } from "../documents/file-actions";
import { normalizedFsPath } from "../filesystem/project-tree-operations";
import { markTreeClipboardState, projectTreeState } from "./project-tree-ops";
import { updateProjectTree } from "./project-tree-view";

const POLL_INTERVAL_MS = 2500;

/** What each watched folder contained at the last check (names and kinds, not contents). */
const signatures = new Map<string, string>();
let checking = false;

/** Open folders and expanded sub-folders: everything whose content the tree currently shows. */
function watchedDirectories(): string[] {
  const seen = new Set<string>();
  return [...documentState.projectRoots, ...projectTreeState.expandedFolders].filter(directory => {
    const key = normalizedFsPath(directory);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}

/** Records what the watched folders contain right now; called after every tree rebuild so only later changes count. */
export async function captureTreeBaseline(): Promise<void> {
  const fresh = new Map<string, string>();
  const directories = watchedDirectories();
  const found = await Promise.all(directories.map(signatureOf));
  directories.forEach((directory, index) => { const signature = found[index]; if (signature !== null) fresh.set(normalizedFsPath(directory), signature); });
  signatures.clear();
  for (const [key, signature] of fresh) signatures.set(key, signature);
}

/** Brings the tree in line with the disk without drawing it again (rows that stay are kept), then marks the selection and the clipboard on new rows. `folders`: only these drawn folders. */
export async function refreshProjectTree(folders?: readonly string[]): Promise<void> {
  const files = $("projectFiles");
  const scrollTop = files.scrollTop;
  await updateProjectTree(folders);
  files.scrollTop = scrollTop;
  markTreeClipboardState();
  markProjectTreeSelection(documentState.currentPath);
}

async function signatureOf(directory: string): Promise<string | null> {
  try {
    // What the tree shows: a hidden file of TypeNova written meanwhile (hiding a section) does not rebuild the tree.
    const entries = await readVisibleDir(directory);
    return entries.map(entry => `${entry.isDirectory ? "d" : "f"}:${entry.name}`).sort().join("|");
  } catch { return null; }
}

/** Compares the open folders and the expanded sub-folders with their last known content; refreshes the tree if any changed. */
async function checkForExternalChanges(): Promise<void> {
  if (checking || !documentState.projectRoots.length || document.visibilityState !== "visible") return;
  // Rebuilding the tree under a drag in progress would drop the dragged row.
  if (document.body.classList.contains("tree-pointer-dragging")) return;
  checking = true;
  try {
    const changed: string[] = [];
    // The folders are read at the same time: one after another, every expanded folder added a wait of its own to each check.
    const directories = watchedDirectories();
    const found = await Promise.all(directories.map(signatureOf));
    for (const [index, directory] of directories.entries()) {
      const key = normalizedFsPath(directory);
      const signature = found[index];
      if (signature === null) continue;
      const previous = signatures.get(key);
      signatures.set(key, signature);
      if (previous !== undefined && previous !== signature) changed.push(directory);
    }
    // Only the folders whose content changed are brought up to date.
    if (changed.length) await refreshProjectTree(changed);
  } finally { checking = false; }
}

export function initProjectTreeSync(): void {
  window.setInterval(() => void checkForExternalChanges(), POLL_INTERVAL_MS);
  // Coming back from the file explorer: look right away instead of waiting for the next tick.
  window.addEventListener("focus", () => void checkForExternalChanges());
  document.addEventListener("visibilitychange", () => void checkForExternalChanges());
}
