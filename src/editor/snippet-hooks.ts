/** Where the editor, the "/" menu, the toolbar and the search reach the person's own snippets. They are filled in by `own-snippets.ts` when the settings are installed: the editor is read among the first modules of the program, before the data stores the snippets live in can be made, so it must not import them. */
import type { EditorView } from "@codemirror/view";

export interface SnippetHooks {
  /** Tab after the word of a snippet; false when there is none. */
  expand: (target: EditorView) => boolean;
  /** The snippets for the "/" menu: name, word and how to put it in. */
  items: () => readonly { name: string; trigger: string; insert: () => void }[];
  /** The dialog of snippets, with the own ones in its list. */
  openDialog: () => void;
  /** Puts in the own snippet the dialog's list names (`own:<id>`); false when the value is a built-in snippet. */
  insertChosen: (value: string) => boolean;
}

export const snippetHooks: SnippetHooks = {
  expand: () => false,
  items: () => [],
  openDialog: () => (document.getElementById("snippetDialog") as HTMLDialogElement | null)?.showModal(),
  insertChosen: () => false,
};
