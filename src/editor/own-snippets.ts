/** The person's own snippets in the editor: kept as data of their own (Settings › Data and configuration may keep them in a chosen file), put in with their word and Tab, from the "/" menu, the search and the dialog of snippets. */
import type { EditorView } from "@codemirror/view";
import { createStore, newId, type Store } from "../app/data-store";
import { langText } from "../i18n/language";
import { dayOf } from "../tasks/board-model";
import { refreshCustomSelect } from "../ui/custom-select";
import { emptySnippets, expandSnippet, readSnippets, snippetBefore, withoutSnippet, withSnippet, type Snippet, type SnippetData } from "./own-snippets-model";
import { view } from "./editor-view";
import { snippetHooks } from "./snippet-hooks";

// Made on first use, when the settings are installed.
let made: Store<SnippetData> | null = null;
const theStore = (): Store<SnippetData> => (made ??= createStore<SnippetData>("snippets", emptySnippets, readSnippets));

export const snippetsReady = (): Promise<void> => theStore().ready;
export const ownSnippets = (): readonly Snippet[] => theStore().get().snippets;
export const snippetData = (): SnippetData => theStore().get();
export const onSnippetsChanged = (listener: () => void): void => theStore().onChange(listener);
export function saveSnippet(snippet: Omit<Snippet, "id"> & { id?: string }): void { theStore().set(withSnippet(theStore().get(), { ...snippet, id: snippet.id ?? newId() })); }
export function removeSnippet(id: string): void { theStore().set(withoutSnippet(theStore().get(), id)); }

/** Puts a snippet in the place of the selection (or of `from`–`to`), with the caret where the snippet says. */
export function insertSnippet(snippet: Snippet, target: EditorView = view, range?: { from: number; to: number }): void {
  const { text, caret } = expandSnippet(snippet.body, dayOf(Date.now()));
  const { from, to } = range ?? target.state.selection.main;
  target.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + caret }, scrollIntoView: true, userEvent: "input.snippet" });
  target.focus();
}

/** The dialog of snippets with the person's own at the top of its list (drawn again each time, so changes in the settings are there). */
export function openSnippetDialog(): void {
  const select = document.getElementById("snippetSelect") as HTMLSelectElement;
  select.querySelector("optgroup.own-snippets")?.remove();
  const own = ownSnippets();
  if (own.length) {
    const group = document.createElement("optgroup");
    group.className = "own-snippets";
    group.label = langText("Własne fragmenty", "Your own snippets");
    group.append(...own.map(snippet => new Option(snippet.trigger ? `${snippet.name} · ${snippet.trigger}` : snippet.name, `own:${snippet.id}`)));
    select.prepend(group);
    select.value = `own:${own[0].id}`;
  }
  refreshCustomSelect(select);
  (document.getElementById("snippetDialog") as HTMLDialogElement).showModal();
}

/** Tab after the word of a snippet puts the snippet in its place; false when there is no such word (Tab then does what it always does). */
export function expandSnippetAtCaret(target: EditorView): boolean {
  const { main } = target.state.selection;
  if (!main.empty || !ownSnippets().length) return false;
  const line = target.state.doc.lineAt(main.head);
  const found = snippetBefore(snippetData(), line.text.slice(0, main.head - line.from));
  if (!found) return false;
  insertSnippet(found, target, { from: main.head - found.trigger.length, to: main.head });
  return true;
}

/** Gives the editor, the "/" menu and the dialog the own snippets (see `snippet-hooks.ts`). */
export function connectSnippets(): void {
  snippetHooks.expand = expandSnippetAtCaret;
  snippetHooks.items = () => ownSnippets().map(snippet => ({ name: snippet.name, trigger: snippet.trigger, insert: () => insertSnippet(snippet) }));
  snippetHooks.openDialog = openSnippetDialog;
  snippetHooks.insertChosen = value => { const own = ownSnippets().find(snippet => `own:${snippet.id}` === value); if (own) insertSnippet(own); return !!own; };
}
