/** Edits in many files at once: an open document is edited in its editor (Ctrl+Z takes it back, it is saved as usual), a closed one on the disk, with its earlier text kept in the version history. One Undo takes all of it back. */
import { TEXT_EXTENSIONS, MARKDOWN_EXTENSIONS } from "../filesystem/file-types";
import { scanMarkdownProject } from "../filesystem/markdown-project";
import { isMarkdownPath } from "../filesystem/path-utils";
import type { FilePlan } from "../graph/link-rename";
import { langText } from "../i18n/language";
import { shown } from "../privacy/incognito";
import { showActionToast, showToast } from "../ui/toast";
import { pathKey } from "./broken-links-model";
import { documentState } from "./document-state";
import { editDiskFile, editOpenTab, type Undo } from "./link-rename-apply";
import { tabForPath, textOfTab } from "./open-documents";
import { saveDocumentVersion } from "./recovery-store";
import { renderTabs } from "./tabs";

export interface ProjectText { path: string; text: string }
export interface PlannedFile { path: string; /** The text the edits were made for. */ text: string; edits: FilePlan["edits"] }
export interface EditRound { undos: Undo[]; edits: number; open: number; skipped: string[] }

let everyText: Set<string> | null = null;
const isText = (path: string, onlyNotes: boolean): boolean => isMarkdownPath(path) || !onlyNotes;

/** The texts of the open projects, each file once, an open document as it is now; what the incognito mode hides is left out. */
export async function projectTexts(onlyNotes = true): Promise<ProjectText[]> {
  everyText ??= new Set([...TEXT_EXTENSIONS, ...MARKDOWN_EXTENSIONS]);
  const texts = new Map<string, ProjectText>();
  for (const root of documentState.projectRoots) {
    for (const file of await scanMarkdownProject(root, onlyNotes ? {} : { extensions: everyText })) texts.set(pathKey(file.path), { path: file.path, text: file.text });
  }
  for (const [key, file] of texts) {
    const tab = tabForPath(file.path);
    if (tab && isText(file.path, onlyNotes)) texts.set(key, { path: tab.path ?? file.path, text: textOfTab(tab).toString() });
  }
  return shown([...texts.values()], file => file.path);
}

/** Writes the edits, file after file; one that changed since its edits were planned is left alone. */
export async function editFiles(files: readonly PlannedFile[], progress: (done: number) => void = () => undefined): Promise<EditRound> {
  const round: EditRound = { undos: [], edits: 0, open: 0, skipped: [] };
  let done = 0;
  for (const file of files) {
    const tab = tabForPath(file.path);
    let undo: Undo | null = null;
    try {
      if (tab) { const doc = textOfTab(tab); undo = doc.toString() === file.text ? editOpenTab(tab, doc, file.edits) : null; }
      else { undo = await editDiskFile(file.path, file.text, file.edits); if (undo) await saveDocumentVersion(file.text, file.path); }
    } catch (error) { console.warn("A file could not be changed", error); }
    if (undo) { round.undos.push(undo); round.edits += file.edits.length; if (tab) round.open++; } else round.skipped.push(file.path);
    progress(++done);
  }
  renderTabs();
  return round;
}

/** Says what was done, with the way back. */
export function tellEdited(message: string, round: EditRound): void {
  const left = round.skipped.length ? langText(` Pominięto pliki, które zmieniły się w trakcie lub nie dały się zapisać: ${round.skipped.length}.`, ` Files that changed meanwhile or could not be written were left out: ${round.skipped.length}.`) : "";
  if (!round.undos.length) { showToast(`${langText("Nic nie zmieniono.", "Nothing was changed.")}${left}`); return; }
  const open = round.open ? langText(` Otwarte dokumenty (${round.open}) zapisz jak zwykle.`, ` Save the open documents (${round.open}) as usual.`) : "";
  showActionToast(`${message}${open}${left}`, langText("Cofnij", "Undo"), () => {
    void (async () => {
      let restored = true;
      for (const undo of round.undos) restored = (await undo.run().catch(() => false)) && restored;
      renderTabs();
      showToast(restored ? langText("Zmiany cofnięte.", "The changes were taken back.") : langText("Części plików nie cofnięto, bo zmieniły się w międzyczasie. Ich wcześniejszy tekst jest w historii wersji.", "Some files were not taken back, because they changed meanwhile. Their earlier text is in the version history."));
    })();
  }, 30_000);
}
