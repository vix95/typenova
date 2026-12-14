/** The "Write" mode in the editors: every Markdown document gets (or loses) the extension that renders its text in place. The document is the same text either way, so nothing is converted and the editor's own history, search and saving keep working. */
import { openUrl } from "@tauri-apps/plugin-opener";
import { onViewModeChanged, toggleWriting, writesIn } from "../app/view-mode";
import { documentState, type DocumentTab } from "../documents/document-state";
import { showFileTab } from "../documents/file-navigation";
import { tabIdInView } from "../documents/groups-state";
import { allEditorViews, view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { schedulePreview, syncPreviewForActiveDocument } from "../preview/preview-scheduler";
import { previewState } from "../preview/preview-state";
import { showToast } from "../ui/toast";
import { setLinkOpener, setWriterToggleHandler, writerCompartment, writerExtensions } from "./writer-extension";

/** The change of the editor's state that puts a document in the mode it is to be shown in. */
export const writerEffect = (tab: DocumentTab) => writerCompartment.reconfigure(writerExtensions(writesIn(tab.path || tab.label)));

/** Documents that are not shown get the mode in their saved state; the ones on screen through their editor. */
function applyEverywhere(): void {
  for (const tab of documentState.tabs) tab.state = tab.state.update({ effects: writerEffect(tab) }).state;
  for (const target of allEditorViews()) {
    const tab = documentState.tabs.find(item => item.id === tabIdInView(target));
    if (tab) target.dispatch({ effects: writerEffect(tab) });
  }
  syncPreviewForActiveDocument();
  if (previewState.previewVisible) schedulePreview();
  // The next frame may be late (a busy computer, a covered window): who has moved to another place by then keeps the keyboard there.
  const before = document.activeElement;
  requestAnimationFrame(() => {
    view.requestMeasure();
    const now = document.activeElement;
    if (now === before || now === document.body) view.focus();
  });
}

/** A Ctrl+click on a link: a web address opens in the browser, a path opens the note (relative to the document), an anchor is not followed here. */
async function followLink(target: Parameters<Parameters<typeof setLinkOpener>[0]>[0]): Promise<void> {
  if (target.kind === "external") { await openUrl(target.url).catch(() => showToast(langText("Nie można otworzyć linku.", "The link could not be opened."))); return; }
  if (target.kind !== "file") return;
  const absolute = /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(target.path);
  const base = documentState.currentPath?.replace(/[\\/][^\\/]*$/, "");
  if (!absolute && !base) { showToast(langText("Zapisz dokument, żeby otwierać linki do plików.", "Save the document to open links to files.")); return; }
  const result = await showFileTab(absolute ? target.path : `${base}/${target.path.replace(/^\.\//, "")}`);
  if (result !== "shown") showToast(langText("Nie można otworzyć tego pliku.", "That file could not be opened."));
}

export function initWriterMode(): void {
  setLinkOpener(target => { void followLink(target); });
  setWriterToggleHandler(toggleWriting);
  onViewModeChanged(applyEverywhere);
  applyEverywhere();
}
