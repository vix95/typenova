/** The window of how a model of another service chooses its words: temperature, top_p and the penalties. A value that is not set is the default of the model. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { SAMPLING_RANGES, type AgentModel, type Sampling } from "./agent-model";
import { reasons } from "./openai-wire";
import { providerById, splitModel } from "./provider-list";

type Name = keyof Sampling;
const NAMES: Name[] = ["temperature", "topP", "frequencyPenalty", "presencePenalty"];

const about = (name: Name): { label: string; note: string } => ({
  temperature: { label: langText("Temperatura", "Temperature"), note: langText("Mniej to odpowiedzi pewniejsze i powtarzalne, więcej to bardziej różnorodne. Do kodu zwykle 0 do 0,4.", "Less gives surer and repeatable answers, more gives more varied ones. For code usually 0 to 0.4.") },
  topP: { label: "Top P", note: langText("Model wybiera tylko spośród słów, które razem mają tyle prawdopodobieństwa.", "The model chooses only among the words that together have this much probability.") },
  frequencyPenalty: { label: langText("Kara za częstość", "Frequency penalty"), note: langText("Więcej to rzadsze powtarzanie tych samych słów.", "More repeats the same words less often.") },
  presencePenalty: { label: langText("Kara za obecność", "Presence penalty"), note: langText("Więcej to częstsze przechodzenie do nowych tematów.", "More moves on to new topics more often.") },
})[name];

/** What the service of a model takes of these. */
export function samplingTaken(model: AgentModel): Name[] {
  const { provider, name } = splitModel(model.id), { kind } = providerById(provider);
  if (kind === "anthropic") return [];
  if (kind === "bedrock") return ["temperature", "topP"];
  return reasons(provider, name) ? ["frequencyPenalty", "presencePenalty"] : NAMES;
}

export function samplingWords(sampling: Sampling): string {
  const set = NAMES.filter(name => sampling[name] !== undefined);
  if (!set.length) return langText("Parametry", "Parameters");
  if (set.length === 1 && set[0] === "temperature") return langText(`Temperatura ${String(sampling.temperature).replace(".", ",")}`, `Temperature ${sampling.temperature}`);
  return langText(`Parametry: ${set.length}`, `Parameters: ${set.length}`);
}

export function openSampling(model: AgentModel, current: Sampling, save: (sampling: Sampling) => void): void {
  const dialog = el("dialog", "code-sampling-dialog"), form = el("form", "dialog-content"), title = el("div", "dialog-title", langText("Parametry modelu", "Parameters of the model"));
  const taken = samplingTaken(model), rows = el("div", "code-sampling"), actions = el("div", "dialog-actions");
  title.id = "codeSamplingTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  const fields = NAMES.filter(name => taken.includes(name)).map(name => {
    const [low, high] = SAMPLING_RANGES[name], { label, note } = about(name), row = el("div", "code-sampling-row");
    const own = el("input"), value = el("input"), ownLabel = el("label", "code-sampling-own"), id = `codeSampling-${name}`;
    own.type = "checkbox";
    own.checked = current[name] !== undefined;
    value.type = "number";
    value.id = id;
    value.min = String(low);
    value.max = String(high);
    value.step = "0.05";
    value.value = String(current[name] ?? (name === "temperature" ? .2 : name === "topP" ? 1 : 0));
    value.disabled = !own.checked;
    own.addEventListener("change", () => { value.disabled = !own.checked; });
    ownLabel.append(own, el("span", "", langText("Własna wartość", "Own value")));
    const caption = el("label", "", `${label} (${low} – ${high})`);
    caption.htmlFor = id;
    row.append(caption, value, ownLabel, el("small", "muted", note));
    rows.append(row);
    return { name, own, value, low, high };
  });
  const lead = taken.length < NAMES.length ? langText("Ten model nie przyjmuje części parametrów, więc są pominięte.", "This model does not take some of the parameters, so they are left out.") : langText("Nieustawiony parametr ma wartość domyślną modelu.", "A parameter that is not set has the default of the model.");
  const reset = textButton("", langText("Domyślne modelu", "Defaults of the model"), () => { for (const field of fields) { field.own.checked = false; field.value.disabled = true; } });
  const cancel = textButton("", langText("Anuluj", "Cancel"), () => dialog.close());
  const ok = el("button", "primary", langText("Zapisz", "Save"));
  ok.type = "submit";
  actions.append(reset, cancel, ok);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const next: Sampling = {};
    for (const field of fields) {
      const number = Number(field.value.value);
      if (field.own.checked && Number.isFinite(number)) next[field.name] = Math.min(field.high, Math.max(field.low, number));
    }
    dialog.close();
    save(next);
  });
  form.append(title, el("p", "muted", lead), rows, actions);
  dialog.append(form);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  ok.focus();
}
