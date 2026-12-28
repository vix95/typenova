/** The window of the settings of a local model: the size of its context, its layers on the graphics card and the threads of the processor. They are used the next time the model is loaded. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { CONTEXTS, DEFAULT_SETTINGS, cleanSettings, modelLabel, type Hardware, type LocalModel, type ModelSettings } from "./engine-model";

const tokens = (count: number): string => `${Math.round(count / 1024)}k`;

function field(label: string, control: HTMLElement, note: string): HTMLElement {
  const row = el("div", "code-engine-setting"), caption = el("label", "", label);
  caption.htmlFor = control.id;
  row.append(caption, control, el("small", "muted", note));
  return row;
}

function numberInput(id: string, value: number | null, low: number, high: number): HTMLInputElement {
  const input = el("input");
  input.type = "number";
  input.id = id;
  input.min = String(low);
  input.max = String(high);
  input.step = "1";
  input.placeholder = langText("automatycznie", "automatic");
  input.value = value === null ? "" : String(value);
  return input;
}

export function openModelSettings(model: LocalModel, hardware: Hardware | null, save: (settings: ModelSettings) => Promise<void>): void {
  const dialog = el("dialog", "code-engine-settings-dialog"), form = el("form", "dialog-content"), title = el("div", "dialog-title", langText("Ustawienia modelu", "Settings of the model"));
  const rows = el("div", "code-engine-settings"), actions = el("div", "dialog-actions"), context = el("select");
  title.id = "codeEngineSettingsTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  context.id = "codeEngineContext";
  context.append(...CONTEXTS.map(size => Object.assign(el("option", "", langText(`${tokens(size)} tokenów`, `${tokens(size)} tokens`)), { value: String(size) })));
  context.value = String(model.settings.context);
  const layers = numberInput("codeEngineLayers", model.settings.gpuLayers, 0, 999), threads = numberInput("codeEngineThreads", model.settings.threads, 1, 256);
  rows.append(
    field(langText("Kontekst", "Context"), context, langText("Ile tekstu model widzi naraz. Agent potrzebuje co najmniej 16k. Więcej zajmuje więcej pamięci.", "How much text the model sees at once. The agent needs at least 16k. More takes more memory.")),
    field(langText("Warstwy na karcie graficznej", "Layers on the graphics card"), layers, langText("Puste: tyle, ile się zmieści. 0: tylko procesor.", "Empty: as many as fit. 0: the processor only.")),
    field(langText("Wątki procesora", "Threads of the processor"), threads, hardware ? langText(`Puste: wybiera silnik. Ten komputer ma ${hardware.threads}.`, `Empty: the engine chooses. This computer has ${hardware.threads}.`) : langText("Puste: wybiera silnik.", "Empty: the engine chooses.")),
  );
  const reset = textButton("", langText("Domyślne", "Defaults"), () => { context.value = String(DEFAULT_SETTINGS.context); layers.value = threads.value = ""; });
  const cancel = textButton("", langText("Anuluj", "Cancel"), () => dialog.close());
  const ok = el("button", "primary", langText("Zapisz", "Save"));
  ok.type = "submit";
  actions.append(reset, cancel, ok);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const settings = cleanSettings(Number(context.value), layers.value, threads.value);
    if (!settings) { showToast(langText("Warstwy to liczba od 0 do 999, a wątki od 1 do 256.", "The layers are a number from 0 to 999 and the threads from 1 to 256.")); return; }
    ok.disabled = true;
    void save(settings).then(() => dialog.close(), () => { ok.disabled = false; showToast(langText("Nie udało się zapisać ustawień.", "The settings could not be saved.")); });
  });
  form.append(title, el("p", "code-engine-settings-name", modelLabel(model.id)), el("p", "muted", langText("Zmiany obowiązują od następnego użycia modelu: jeśli jest załadowany, uruchomi się ponownie.", "The changes apply from the next use of the model: if it is loaded, it starts again.")), rows, actions);
  dialog.append(form);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  context.focus();
}
