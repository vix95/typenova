/** The "Write" mode in the editors: every Markdown document gets (or loses) the extension that renders its text in place. The document is the same text either way, so nothing is converted and the editor's own history, search and saving keep working. */
import { followDocumentLink } from "../app/document-links";
import { onViewModeChanged, toggleWriting, writesIn } from "../app/view-mode";
import { documentState, type DocumentTab } from "../documents/document-state";
import { tabIdInView } from "../documents/groups-state";
import { allEditorViews, view } from "../editor/editor-view";
import { schedulePreview, syncPreviewForActiveDocument } from "../preview/preview-scheduler";
import { previewState } from "../preview/preview-state";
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

export function initWriterMode(): void {
  setLinkOpener(target => { void followDocumentLink(target, documentState.currentPath); });
  setWriterToggleHandler(toggleWriting);
  onViewModeChanged(applyEverywhere);
  applyEverywhere();
}
