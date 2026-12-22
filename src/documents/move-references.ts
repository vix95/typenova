/** After a file or a folder was moved or renamed in the project tree: the links and images of the Markdown documents of the open projects that point at it are rewritten (in open ones as edits that can be undone, in closed ones on disk), and so are the relative links of a document that was moved itself. The rule is in `filesystem/reference-move.ts`. */
import { isMarkdownPath, basename } from "../filesystem/path-utils";
import { scanMarkdownProject } from "../filesystem/markdown-project";
import { pathBeforeMove, planReferenceMove, type PathMove } from "../filesystem/reference-move";
import { langText } from "../i18n/language";
import { showActionToast, showToast } from "../ui/toast";
import { documentState, type DocumentTab } from "./document-state";
import { autoRenameLinksEnabled, editDiskFile, editOpenTab, type Undo } from "./link-rename-apply";
import { tabForPath, textOfTab } from "./open-documents";
import { renderTabs } from "./tabs";

/** An open document and the path it had before the move (the tabs get their new paths first, so this is noted before). */
export interface OpenAt { tab: DocumentTab; path: string }

export function openDocumentPaths(): OpenAt[] {
  return documentState.tabs.flatMap(tab => (tab.path ? [{ tab, path: tab.path }] : []));
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** Waits until the tree has said "Moved", which must not cover what is said here; if nobody tells, a moment is enough. */
let mayTell: () => void = () => undefined;
export function announceReferenceUpdate(): void { mayTell(); }

/** Moves are handled one after another: the second one reads what the first one wrote. */
let queue: Promise<void> = Promise.resolve();

/** Rewrites the references of the open documents (at once, as edits) and of the closed ones (on disk) after `move`, and says what was done, with a way back. Only when the setting that keeps links up to date is on. */
export function updateReferencesAfterMove(before: readonly OpenAt[], move: PathMove): void {
  if (!autoRenameLinksEnabled()) return;
  const undos: Undo[] = [];
  let links = 0;
  for (const { tab, path } of before) {
    if (!isMarkdownPath(path)) continue;
    const doc = textOfTab(tab);
    const edits = planReferenceMove(doc.toString(), path, tab.path ?? path, move);
    if (!edits.length) continue;
    const undo = editOpenTab(tab, doc, edits);
    if (undo) { undos.push(undo); links += edits.length; }
  }
  if (undos.length) renderTabs();
  const told = new Promise<void>(resolve => { mayTell = resolve; window.setTimeout(resolve, 1500); });
  queue = queue.then(async () => {
    const closed = await rewriteClosed(move);
    undos.push(...closed.undos);
    await told;
    if (undos.length) tell(undos, links + closed.links, basename(move.to));
    if (closed.skipped) showToast(langText(`Odnośników w ${closed.skipped} ${plural(closed.skipped, "pliku", "plikach")} nie zmieniono, bo te pliki zmieniły się w międzyczasie.`, `The references in ${closed.skipped} ${plural(closed.skipped, "file", "files")} were left as they are, because those files changed meanwhile.`));
  }).catch(error => console.warn("The references of the closed documents could not be updated", error));
}

/** The notes of the open projects that are not in a tab: their files are read in one pass, and those with a reference to change are written. */
async function rewriteClosed(move: PathMove): Promise<{ undos: Undo[]; links: number; skipped: number }> {
  const done = { undos: [] as Undo[], links: 0, skipped: 0 };
  for (const root of documentState.projectRoots) {
    for (const note of await scanMarkdownProject(root)) {
      if (tabForPath(note.path)) continue;
      const edits = planReferenceMove(note.text, pathBeforeMove(note.path, move), note.path, move);
      if (!edits.length) continue;
      const undo = await editDiskFile(note.path, note.text, edits).catch(() => null);
      if (undo) { done.undos.push(undo); done.links += edits.length; } else done.skipped++;
    }
  }
  return done;
}

function tell(undos: readonly Undo[], links: number, name: string): void {
  const pl = `Zaktualizowano ${links} ${plural(links, "odnośnik", "odnośników")} w ${undos.length} ${plural(undos.length, "dokumencie", "dokumentach")} po przeniesieniu „${name}”.`;
  const en = `Updated ${links} ${plural(links, "reference", "references")} in ${undos.length} ${plural(undos.length, "document", "documents")} after moving “${name}”.`;
  showActionToast(langText(pl, en), langText("Cofnij", "Undo"), () => {
    void (async () => {
      let restored = true;
      for (const undo of undos) restored = (await undo.run().catch(() => false)) && restored;
      showToast(restored ? langText("Odnośniki przywrócone.", "References restored.") : langText("Nie wszystkie odnośniki dało się przywrócić: te dokumenty zmieniły się w międzyczasie.", "Not every reference could be restored: those documents changed meanwhile."));
      renderTabs();
    })();
  });
}
