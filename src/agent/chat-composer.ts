/** The field for a message on the "Chat" page, with the model under it, its effort and parameters, and the instructions of the chat. A picture can be attached or pasted. */
import { addDictationField } from "../dictation/dictation";
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { agentModel, validEffort, type AgentModel } from "./agent-model";
import type { ChatChoices, ChatImage } from "./chat-model";
import { choiceButton, effortName, modelItems, pictures } from "./composer";
import { knownModels } from "./models";
import { openSampling, samplingTaken, samplingWords } from "./sampling-dialog";

export interface ChatComposerHost {
  choices: () => ChatChoices;
  setChoices: (change: Partial<ChatChoices>) => void;
  instructions: () => string;
  setInstructions: (text: string) => void;
  running: () => boolean;
  send: (text: string, images: ChatImage[]) => void;
  stop: () => void;
}
export interface ChatComposer { element: HTMLElement; focus: () => void; refresh: () => void; setText: (text: string) => void }

/** The window in which the instructions of a chat are written: what the model is to keep to in every answer. */
export function openInstructions(current: string, save: (text: string) => void): void {
  const dialog = el("dialog", "chat-instructions-dialog"), form = el("form", "dialog-content"), title = el("div", "dialog-title", langText("Instrukcje czatu", "Instructions of the chat"));
  const field = el("textarea", "chat-instructions-text"), actions = el("div", "dialog-actions"), lead = el("p", "muted", langText("Model trzyma się ich w każdej odpowiedzi tego czatu, np. „Odpowiadaj krótko” albo „Jesteś korektorem tekstów”.", "The model keeps to them in every answer of this chat, e.g. “Answer briefly” or “You are a proofreader”."));
  title.id = "chatInstructionsTitle";
  lead.id = "chatInstructionsLead";
  dialog.setAttribute("aria-labelledby", title.id);
  field.value = current;
  field.rows = 8;
  field.setAttribute("aria-labelledby", title.id);
  field.setAttribute("aria-describedby", lead.id);
  const cancel = textButton("", langText("Anuluj", "Cancel"), () => dialog.close()), ok = el("button", "primary", langText("Zapisz", "Save"));
  ok.type = "submit";
  actions.append(cancel, ok);
  form.addEventListener("submit", event => { event.preventDefault(); dialog.close(); save(field.value.trim()); });
  form.append(title, lead, field, actions);
  dialog.append(form);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  field.focus();
}

function choices(host: ChatComposerHost): { elements: HTMLElement[]; refresh: () => void } {
  const of = (): AgentModel => agentModel(host.choices().model, knownModels());
  const choose = (item: AgentModel): void => host.setChoices({ model: item.id, effort: validEffort(item, host.choices().effort) });
  const model = choiceButton(() => langText("Model", "Model"), () => of().label.replace(/^Claude /, ""), () => modelItems(host.choices().model, choose));
  const effort = choiceButton(() => langText("Wysiłek modelu", "Effort of the model"), () => effortName(host.choices().effort), () => of().efforts.map(level => ({ label: effortName(level), checked: host.choices().effort === level, run: () => host.setChoices({ effort: level }) })));
  const sampling = textButton("code-choice", "", () => openSampling(of(), host.choices().sampling, next => host.setChoices({ sampling: next })));
  const rules = textButton("code-choice", "", () => openInstructions(host.instructions(), text => host.setInstructions(text)));
  const label = (button: HTMLButtonElement, words: string, about: string): void => {
    button.querySelector("span")!.textContent = words;
    button.dataset.tooltip = about;
    button.setAttribute("aria-label", `${words}: ${about}`);
  };
  return {
    elements: [model.element, effort.element, sampling, rules],
    refresh() {
      model.refresh();
      effort.refresh();
      // A model with one way of thinking has nothing to choose; the parameters belong to some services only.
      effort.element.hidden = of().efforts.length <= 1;
      sampling.hidden = !samplingTaken(of()).length;
      label(sampling, samplingWords(host.choices().sampling), langText("Temperatura, top P i kary: jak model dobiera słowa", "Temperature, top P and the penalties: how the model chooses its words"));
      const set = !!host.instructions();
      rules.setAttribute("aria-pressed", String(set));
      label(rules, langText("Instrukcje", "Instructions"), set ? langText("Instrukcje tego czatu są ustawione. Kliknij, aby je zmienić.", "The instructions of this chat are set. Click to change them.") : langText("Czego model ma się trzymać w tym czacie", "What the model is to keep to in this chat"));
    },
  };
}

export function createChatComposer(host: ChatComposerHost): ChatComposer {
  const element = el("form", "chat-composer"), field = el("textarea", "chat-field"), bar = el("div", "chat-bar"), picker = el("input");
  field.rows = 1;
  picker.type = "file";
  picker.accept = "image/png,image/jpeg,image/gif,image/webp";
  picker.multiple = true;
  picker.hidden = true;
  const chosen = choices(host), images = pictures(() => refresh());
  const attach = iconButton("plus", "", () => picker.click(), "icon-button code-attach"), send = iconButton("chevronUp", "", () => submit(), "code-send primary"), stop = iconButton("stop", "", () => host.stop(), "code-send primary");
  // Its words and pressed state come from the dictation, which also opens it.
  const mic = iconButton("mic", "", () => undefined, "icon-button code-mic");
  addDictationField(field, mic);
  const grow = (): void => { field.style.height = "auto"; field.style.height = `${Math.min(field.scrollHeight, 260)}px`; };

  function submit(): void {
    const text = field.value.trim();
    if ((!text && !images.count()) || host.running()) return;
    field.value = "";
    grow();
    host.send(text, images.take());
    refresh();
  }
  function refresh(): void {
    chosen.refresh();
    const running = host.running();
    field.placeholder = langText("Napisz wiadomość", "Write a message");
    field.setAttribute("aria-label", langText("Wiadomość do modelu", "Message to the model"));
    for (const [button, text] of [[attach, langText("Dodaj obraz (można też wkleić)", "Add a picture (or paste one)")], [send, langText("Wyślij (Enter)", "Send (Enter)")], [stop, langText("Przerwij (Esc)", "Stop (Esc)")]] as const) { button.dataset.tooltip = text; button.setAttribute("aria-label", text); }
    send.disabled = !field.value.trim() && !images.count();
    send.hidden = running;
    stop.hidden = !running;
  }

  field.addEventListener("input", () => { grow(); refresh(); });
  field.addEventListener("keydown", event => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); } });
  field.addEventListener("paste", event => {
    const files = [...event.clipboardData?.files ?? []].filter(file => file.type.startsWith("image/"));
    if (files.length) { event.preventDefault(); images.add(files); }
  });
  picker.addEventListener("change", () => { images.add([...picker.files ?? []]); picker.value = ""; field.focus(); });
  element.addEventListener("submit", event => { event.preventDefault(); submit(); });
  const choiceRow = el("div", "chat-bar-choices"), endRow = el("div", "chat-bar-end");
  choiceRow.append(attach, ...chosen.elements);
  endRow.append(mic, send, stop);
  bar.append(choiceRow, endRow);
  element.append(images.element, field, bar, picker);
  return { element, refresh, focus: () => field.focus({ preventScroll: true }), setText(text) { field.value = text; grow(); refresh(); } };
}
