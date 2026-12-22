/** The sticky notes: a stack on the start page, and the same sheets spread over the window, where they are written and thrown away. */
import { createStore, newId } from "../app/data-store";
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { showActionToast } from "../ui/toast";
import { addNote, changeNote, emptySticky, putBack, readSticky, removeNote, type StickyNote } from "./start-model";

const ON_STACK = 3;
const store = createStore("sticky-notes", emptySticky, readSticky);
export const onStickyChanged = store.onChange;
export const stickyReady = store.ready;
export const stickyCount = (): number => store.get().notes.length;

/** The stack: the newest note on top, the next two behind it. One press spreads them all. */
export function stickyStack(): HTMLElement {
  const notes = store.get().notes;
  const stack = el("button", "sticky-stack");
  stack.type = "button";
  const label = notes.length ? langText(`Rozłóż karteczki (${notes.length})`, `Spread the notes (${notes.length})`) : langText("Dodaj pierwszą karteczkę", "Add the first note");
  stack.dataset.tooltip = label;
  stack.setAttribute("aria-label", notes.length ? `${label}: ${notes[0].text.slice(0, 120)}` : label);
  for (const note of notes.slice(0, ON_STACK).reverse()) { const sheet = el("span", "sticky-sheet", note.text); sheet.dataset.colour = note.colour; stack.append(sheet); }
  if (!notes.length) stack.append(el("span", "sticky-sheet is-empty", langText("Zapisz coś na szybko", "Write something down quickly")));
  stack.addEventListener("click", () => openStickyNotes(!notes.length));
  return stack;
}

/** Keeps a note that was written elsewhere. */
export async function keepSticky(text: string): Promise<void> {
  await store.ready;
  store.set(addNote(store.get(), newId(), text, Date.now()));
  drawSpread();
}

let dialog: HTMLDialogElement | null = null;

function remove(note: StickyNote): void {
  const at = store.get().notes.findIndex(item => item.id === note.id), now = store.get().notes[at];
  if (!now) return;
  store.set(removeNote(store.get(), note.id));
  drawSpread();
  if (now.text.trim()) showActionToast(langText("Karteczka wyrzucona.", "The note was thrown away."), langText("Cofnij", "Undo"), () => { store.set(putBack(store.get(), now, at)); drawSpread(); });
}

function sheet(note: StickyNote): HTMLElement {
  const holder = el("div", "sticky-sheet"), text = el("textarea");
  holder.dataset.colour = note.colour;
  holder.dataset.note = note.id;
  text.value = note.text;
  text.placeholder = langText("Zapisz coś na szybko", "Write something down quickly");
  text.setAttribute("aria-label", langText("Treść karteczki", "Text of the note"));
  text.addEventListener("input", () => store.set(changeNote(store.get(), note.id, text.value)));
  holder.append(text, iconButton("trash", langText("Wyrzuć karteczkę", "Throw the note away"), () => remove(note)));
  return holder;
}

function write(): void {
  // An empty sheet that is there already is used first.
  const empty = store.get().notes.find(note => !note.text.trim());
  if (!empty) store.set(addNote(store.get(), newId(), "", Date.now()));
  drawSpread();
  dialog?.querySelector<HTMLTextAreaElement>(`[data-note="${CSS.escape((empty ?? store.get().notes[0]).id)}"] textarea`)?.focus();
}

function drawSpread(): void {
  if (!dialog?.open) return;
  const spread = el("div", "sticky-spread"), add = textButton("sticky-sheet sticky-new", langText("Nowa karteczka", "New note"), write, "plus");
  spread.append(add, ...store.get().notes.map(sheet));
  spread.addEventListener("click", event => { if (event.target === spread) dialog?.close(); });
  dialog.replaceChildren(spread, iconButton("close", langText("Złóż karteczki (Esc)", "Stack the notes (Esc)"), () => dialog?.close(), "icon-button sticky-close"));
}

/** Spreads the notes over the window; with `writing` the caret is in a new one at once. */
export function openStickyNotes(writing = false): void {
  if (!dialog) {
    dialog = el("dialog", "sticky-dialog");
    document.body.append(dialog);
    // Sheets left empty are not kept.
    dialog.addEventListener("close", () => store.set({ version: 1, notes: store.get().notes.filter(note => note.text.trim()) }));
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog?.close(); });
  }
  dialog.setAttribute("aria-label", langText("Karteczki", "Sticky notes"));
  if (!dialog.open) dialog.showModal();
  drawSpread();
  if (writing) write();
}
