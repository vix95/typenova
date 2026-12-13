/** The search in the notes of all open projects as a window over whatever is shown (Ctrl+Shift+F). */
import { langText } from "../i18n/language";
import { el } from "../ui/element";
import { ICONS } from "../ui/icons";
import { createNoteSearch, searchHint } from "./search-view";

let dialog: HTMLDialogElement | null = null;
let field: HTMLInputElement;

function build(): HTMLDialogElement {
  const box = el("dialog", "palette note-search-dialog"), query = el("div", "palette-query");
  field = el("input");
  field.type = "text";
  field.spellcheck = false;
  field.autocomplete = "off";
  query.innerHTML = ICONS.search;
  query.append(field);
  const view = createNoteSearch({ field, onOpen: () => box.close() });
  box.append(query, view.element);
  document.body.append(box);
  box.addEventListener("click", event => { if (event.target === box) box.close(); });
  return box;
}

export function openNoteSearch(): void {
  dialog ??= build();
  dialog.setAttribute("aria-label", langText("Szukanie w notatkach", "Search in the notes"));
  field.placeholder = searchHint();
  field.setAttribute("aria-label", searchHint());
  if (!dialog.open) dialog.showModal();
  // What was looked for last time is still there, ready to be written over.
  field.select();
  field.focus();
}
