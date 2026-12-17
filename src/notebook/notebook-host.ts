/**
 * Puts notebooks in the place of the editor: a group whose document is a `.ipynb` shown as a notebook (`showsNotebook`) shows its
 * notebook view instead of the source. One view per tab, kept while the tab is open (with its kernel), so going to another tab
 * and back loses nothing. The view writes into the text of the document; a change of that text from elsewhere is read back.
 */
import { minimalChange } from "../project/external-changes-model";
import { onViewModeChanged, setViewMode, showsNotebook } from "../app/view-mode";
import { documentState, type DocumentTab } from "../documents/document-state";
import { groupsState, type EditorGroup } from "../documents/groups-state";
import { liveViewOf, textOfTab } from "../documents/open-documents";
import { NotebookView } from "./notebook-view";

const views = new Map<string, NotebookView>();

const folderOf = (tab: DocumentTab): string => {
  const path = tab.path ?? "";
  const cut = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return cut > 0 ? path.slice(0, cut) : documentState.projectRoot ?? "";
};

/** Puts text into the document of a tab as the smallest change, through its editor when it has one on screen. */
function writeInto(tab: DocumentTab, text: string): void {
  const editor = liveViewOf(tab);
  const before = textOfTab(tab).toString();
  const change = minimalChange(before, text);
  if (!change) return;
  if (editor) editor.dispatch({ changes: change });
  else { tab.state = tab.state.update({ changes: change }).state; tab.dirty = true; }
}

function viewFor(tab: DocumentTab): NotebookView {
  let view = views.get(tab.id);
  if (!view) {
    view = new NotebookView(folderOf(tab), { write: text => writeInto(tab, text), showSource: () => setViewMode("source") });
    views.set(tab.id, view);
  }
  return view;
}

function show(group: EditorGroup, view: NotebookView | null): void {
  if (!group.el) return;
  for (const element of Array.from(group.el.querySelectorAll<HTMLElement>(":scope > .notebook-view"))) if (element !== view?.element) element.remove();
  group.el.classList.toggle("shows-notebook", !!view);
  if (view && view.element.parentElement !== group.el) group.el.append(view.element);
}

/** Every group shows its notebook or its editor; the views of tabs that were closed end (with their kernels). */
export function syncNotebooks(): void {
  // What was typed a moment ago is in the document before a view is hidden or another one is shown.
  flushNotebooks();
  const tabs = new Map(documentState.tabs.map(tab => [tab.id, tab]));
  for (const [id, view] of views) if (!tabs.has(id)) { views.delete(id); void view.dispose(); }
  for (const group of groupsState.groups) {
    const tab = tabs.get(group.activeTabId);
    const name = tab ? tab.path || tab.label : "";
    if (!tab || !showsNotebook(name)) { show(group, null); continue; }
    const view = viewFor(tab);
    view.load(textOfTab(tab).toString());
    show(group, view);
  }
}

let pending = 0;
/** A text changed somewhere: a notebook whose document it was is read again a moment later (its own writes are recognised and skipped). */
export function scheduleNotebooks(): void {
  if (!views.size || pending) return;
  pending = window.setTimeout(() => { pending = 0; syncNotebooks(); }, 200);
}

/** Everything typed in notebooks goes into their documents now (before a save). */
export function flushNotebooks(): void { for (const view of views.values()) view.flush(); }

/** Wired by `initGroups`: the notebooks follow the view mode. */
export function setupNotebooks(): void { onViewModeChanged(syncNotebooks); }
