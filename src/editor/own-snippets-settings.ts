/** Settings › Writing › Your own snippets: the list (name, word, the start of the text; change and remove) and the dialog that adds or changes one. */
import { $ } from "../app/dom";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { triggerProblem, triggerTaken, type Snippet } from "./own-snippets-model";
import { connectSnippets, onSnippetsChanged, ownSnippets, removeSnippet, saveSnippet, snippetData, snippetsReady } from "./own-snippets";

const firstLine = (body: string): string => body.trim().split(/\r?\n/, 1)[0] ?? "";

function drawList(): void {
  const host = $("snippetList"), list = ownSnippets();
  host.replaceChildren(...list.map(snippet => {
    const row = el("div", "set-row snippet-item");
    row.append(el("span", "snippet-name", snippet.name), el("kbd", "snippet-trigger", snippet.trigger), el("span", "snippet-body", firstLine(snippet.body)));
    const actions = el("span", "snippet-actions");
    actions.append(
      iconButton("edit", langText(`Zmień fragment ${snippet.name}`, `Change the snippet ${snippet.name}`), () => openSnippetEditor(snippet), "icon-button"),
      iconButton("trash", langText(`Usuń fragment ${snippet.name}`, `Remove the snippet ${snippet.name}`), () => void remove(snippet), "icon-button"),
    );
    row.append(actions);
    return row;
  }));
  if (!list.length) host.append(el("p", "set-intro", langText("Nie masz jeszcze własnych fragmentów.", "You have no snippets of your own yet.")));
}

async function remove(snippet: Snippet): Promise<void> {
  if (await appConfirm(langText(`Usunąć fragment „${snippet.name}”?`, `Remove the snippet “${snippet.name}”?`), { confirmLabel: langText("Usuń", "Remove") })) removeSnippet(snippet.id);
}

/** What is wrong with the fields, or null when the snippet can be saved. */
function problemOf(name: string, trigger: string, body: string, id: string): string | null {
  if (!name) return langText("Podaj nazwę fragmentu.", "Give the snippet a name.");
  if (!body.trim()) return langText("Fragment nie ma treści.", "The snippet has no text.");
  const wrong = triggerProblem(trigger);
  if (wrong === "space") return langText("Słowo fragmentu nie może mieć spacji.", "The word of a snippet cannot have spaces.");
  if (wrong === "long") return langText("Słowo fragmentu może mieć najwyżej 24 znaki.", "The word of a snippet can have at most 24 characters.");
  const taken = triggerTaken(snippetData(), trigger, id);
  return taken ? langText(`To słowo ma już fragment „${taken.name}”.`, `The snippet “${taken.name}” already has this word.`) : null;
}

function field(label: string, input: HTMLInputElement | HTMLTextAreaElement): HTMLLabelElement {
  const wrap = el("label", "name-dialog-field");
  wrap.append(el("span", "", label), input);
  return wrap;
}

/** Adds a snippet (`snippet` null) or changes one. */
export function openSnippetEditor(snippet: Snippet | null): void {
  const dialog = el("dialog", "name-dialog snippet-dialog"), form = el("form", "dialog-content"), title = el("div", "dialog-title", snippet ? langText("Zmień fragment", "Change the snippet") : langText("Nowy fragment", "New snippet"));
  title.id = "snippetEditTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  const name = el("input", "name-dialog-input"), trigger = el("input", "name-dialog-input"), body = el("textarea", "snippet-text");
  name.value = snippet?.name ?? ""; trigger.value = snippet?.trigger ?? ""; body.value = snippet?.body ?? "";
  trigger.placeholder = ";pod"; trigger.spellcheck = false; body.rows = 9; body.spellcheck = false;
  const error = el("div", "name-dialog-error"); error.hidden = true; error.setAttribute("role", "alert");
  const save = textButton("primary", langText("Zapisz", "Save"), () => undefined); save.type = "submit";
  const actions = el("div", "dialog-actions");
  actions.append(textButton("", langText("Anuluj", "Cancel"), () => dialog.close()), save);
  form.append(title, field(langText("Nazwa", "Name"), name), field(langText("Słowo (wpisz je i naciśnij Tab)", "Word (type it and press Tab)"), trigger), field(langText("Treść", "Text"), body), error, actions);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const problem = problemOf(name.value.trim(), trigger.value.trim(), body.value, snippet?.id ?? "");
    if (problem) { error.textContent = problem; error.hidden = false; return; }
    saveSnippet({ id: snippet?.id, name: name.value, trigger: trigger.value, body: body.value });
    dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove());
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
  name.focus();
}

export function installOwnSnippetSettings(): void {
  connectSnippets();
  $("snippetAdd").addEventListener("click", () => openSnippetEditor(null));
  onSnippetsChanged(drawList);
  document.addEventListener("typenova:language-changed", drawList);
  drawList();
  void snippetsReady().then(drawList);
}
