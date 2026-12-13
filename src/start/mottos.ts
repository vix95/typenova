/** The person's own mottos: one of them, at random, greets on the start page. */
import { createStore } from "../app/data-store";
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { cleanMottos, emptyMottos, pickMotto, readMottos } from "./start-model";

const store = createStore("mottos", emptyMottos, readMottos);
let shown: string | null = null;

export const mottosReady = store.ready;
/** Takes another motto for the next time the page is drawn. */
export function nextMotto(): void { shown = pickMotto(store.get().mottos, shown, Math.random()); }

export function openMottos(done: () => void): void {
  const dialog = el("dialog", "motto-dialog"), form = el("form", "dialog-content"), title = el("div", "dialog-title", langText("Moje motta", "My mottos")), text = el("textarea"), actions = el("div", "dialog-actions");
  title.id = "mottoTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  text.value = store.get().mottos.join("\n");
  text.rows = 10;
  text.setAttribute("aria-label", langText("Motta, każde w osobnym wierszu", "Mottos, each in its own line"));
  const save = textButton("primary", langText("Zapisz", "Save"), () => undefined);
  save.type = "submit";
  actions.append(textButton("", langText("Anuluj", "Cancel"), () => dialog.close()), save);
  form.append(title, el("p", "muted", langText("Każde motto w osobnym wierszu. Start pokazuje jedno z nich, za każdym razem inne.", "Each motto in its own line. The start page shows one of them, another one each time.")), text, actions);
  form.addEventListener("submit", event => { event.preventDefault(); store.set({ version: 1, mottos: cleanMottos(text.value.split(/\r?\n/)) }); if (!shown || !store.get().mottos.includes(shown)) nextMotto(); dialog.close(); done(); });
  dialog.addEventListener("close", () => dialog.remove());
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
  text.focus();
}

/** The motto with two quiet buttons, or an offer to write the first one. */
export function mottoPart(redraw: () => void): HTMLElement {
  const part = el("div", "start-motto");
  if (!store.get().mottos.length) { part.append(textButton("quiet-button", langText("Dodaj swoje motto", "Add your own motto"), () => openMottos(redraw), "plus")); return part; }
  if (!shown) nextMotto();
  const actions = el("div", "start-motto-actions");
  if (store.get().mottos.length > 1) actions.append(textButton("quiet-button", langText("Następne", "Next"), () => { nextMotto(); redraw(); }));
  actions.append(textButton("quiet-button", langText("Moje motta", "My mottos"), () => openMottos(redraw)));
  part.append(el("p", "", shown ?? ""), actions);
  return part;
}
