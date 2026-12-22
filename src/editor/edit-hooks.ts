/** Who wants to hear of every change of text made in any editor (the daily goal of writing, the dictation). A module of its own, so that the editor does not import them: they are installed later than the editor is read. */
import type { ViewUpdate } from "@codemirror/view";

const listeners: ((update: ViewUpdate) => void)[] = [];

export function onEditorEdit(listener: (update: ViewUpdate) => void): void { listeners.push(listener); }

export function editorEdited(update: ViewUpdate): void { for (const listener of listeners) listener(update); }
