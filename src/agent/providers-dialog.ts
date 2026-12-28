/** The window of the services of the Code page ("Model providers"): which are on, their addresses and keys, how Bedrock signs in, and whether their models could be read. Every change is kept at once. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { openActivity } from "./activity-view";
import { openEngine } from "./engine-dialog";
import { MODELS_EVENT, modelsFailure, modelsOf, refreshModels } from "./models";
import { BEDROCK_SESSION_TOKEN, CODE_PROVIDERS, cleanUrl, secretNames, validProfile, validRegion, type BedrockAuth, type CodeProvider } from "./provider-list";
import { providerMissing, providerSettings, PROVIDERS_EVENT, removeSecret, saveProviderSettings, saveSecret, secretInfo } from "./provider-settings";

type Update = () => void;
const REGIONS = ["us-east-1", "us-east-2", "us-west-2", "eu-central-1", "eu-west-1", "eu-west-3", "eu-north-1", "ap-northeast-1", "ap-southeast-2"];
const KEY_NAMES: Record<string, () => string> = {
  "bedrock-api-key": () => langText("Klucz API Bedrock", "Bedrock API key"),
  "bedrock-access-key-id": () => langText("Access Key ID", "Access key ID"),
  "bedrock-secret-access-key": () => langText("Secret Access Key", "Secret access key"),
  [BEDROCK_SESSION_TOKEN]: () => langText("Token sesji (dla kluczy tymczasowych, opcjonalnie)", "Session token (for temporary keys, optional)"),
};

let fieldCount = 0;
function labelled(label: string, control: HTMLElement, extra: HTMLElement[] = []): HTMLElement {
  const box = el("div", "code-provider-field"), name = el("label", "", label), row = el("div", "code-provider-row");
  control.id ||= `codeProviderField${++fieldCount}`;
  name.htmlFor = control.id;
  row.append(control, ...extra);
  box.append(name, row);
  return box;
}

/** A key: a hidden field, Save, and Remove once one is stored. Only its last characters are ever shown. */
function secretField(name: string, label: string): { element: HTMLElement; update: Update } {
  const input = el("input"), save = textButton("", langText("Zapisz", "Save"), () => void store()), remove = textButton("", langText("Usuń", "Remove"), () => void removeSecret(name));
  input.type = "password";
  input.autocomplete = "off";
  input.spellcheck = false;
  const store = async (): Promise<void> => {
    if (!input.value.trim()) return;
    if (await saveSecret(name, input.value)) input.value = "";
    else showToast(langText("Nie udało się zapisać klucza.", "The key could not be saved."));
  };
  input.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); void store(); } });
  input.addEventListener("input", () => { save.disabled = !input.value.trim(); });
  const update = (): void => {
    const info = secretInfo(name);
    input.placeholder = info.present ? `${"•".repeat(12)}${info.lastChars}` : langText("Wklej klucz", "Paste the key");
    save.disabled = !input.value.trim();
    remove.hidden = !info.present;
    remove.setAttribute("aria-label", langText(`Usuń: ${label}`, `Remove: ${label}`));
    remove.dataset.tooltip = langText("Usuwa zapisany klucz z tego komputera", "Removes the stored key from this computer");
  };
  return { element: labelled(label, input, [save, remove]), update };
}

function urlField(provider: CodeProvider): HTMLElement {
  const input = el("input");
  input.type = "url";
  input.spellcheck = false;
  input.value = providerSettings()[provider.id].url;
  input.placeholder = provider.url || "https://…/v1";
  input.addEventListener("change", () => {
    const url = cleanUrl(input.value);
    if (url === null) { showToast(langText("Podaj adres zaczynający się od http:// albo https://.", "Give an address that begins with http:// or https://.")); return; }
    saveProviderSettings(provider.id, { url });
  });
  return labelled(langText("Adres API (zgodny z OpenAI, zwykle kończy się na /v1)", "Address of the API (OpenAI-compatible, usually ending in /v1)"), input);
}

function bedrockFields(updates: Update[]): HTMLElement {
  const box = el("div", "code-provider-fields"), region = el("input"), list = el("datalist"), auth = el("select"), profile = el("input");
  const settings = providerSettings().bedrock;
  list.id = "codeBedrockRegions";
  list.append(...REGIONS.map(name => Object.assign(el("option"), { value: name })));
  region.setAttribute("list", list.id);
  region.value = settings.region;
  region.spellcheck = false;
  region.addEventListener("change", () => { if (validRegion(region.value.trim())) saveProviderSettings("bedrock", { region: region.value.trim() }); else showToast(langText("Region wygląda tak: eu-central-1.", "A region looks like this: eu-central-1.")); });
  const ways: [BedrockAuth, string][] = [["key", langText("Klucz API Bedrock", "Bedrock API key")], ["iam", langText("Klucze IAM (Access Key i Secret)", "IAM keys (access key and secret)")], ["profile", langText("Profil z ~/.aws", "A profile of ~/.aws")]];
  auth.append(...ways.map(([value, words]) => Object.assign(el("option", "", words), { value })));
  auth.value = settings.auth;
  auth.addEventListener("change", () => saveProviderSettings("bedrock", { auth: auth.value as BedrockAuth }));
  profile.value = settings.profile;
  profile.spellcheck = false;
  profile.addEventListener("change", () => { if (validProfile(profile.value.trim())) saveProviderSettings("bedrock", { profile: profile.value.trim() }); });
  const keys = ["bedrock-api-key", "bedrock-access-key-id", "bedrock-secret-access-key", BEDROCK_SESSION_TOKEN].map(name => ({ name, ...secretField(name, KEY_NAMES[name]()) }));
  const profileBox = labelled(langText("Nazwa profilu", "Name of the profile"), profile), profileNote = el("p", "muted code-provider-note", langText("Klucze są czytane z ~/.aws/credentials i ~/.aws/config przy każdym zapytaniu. Profile z SSO albo rolą nie są obsługiwane.", "The keys are read from ~/.aws/credentials and ~/.aws/config for every request. Profiles with SSO or a role are not supported."));
  box.append(labelled(langText("Region", "Region"), region, [list]), labelled(langText("Logowanie", "Signing in"), auth), ...keys.map(key => key.element), profileBox, profileNote);
  updates.push(() => {
    const way = providerSettings().bedrock.auth;
    for (const key of keys) { key.element.hidden = way === "profile" || (way === "key") !== (key.name === "bedrock-api-key"); key.update(); }
    profileBox.hidden = profileNote.hidden = way !== "profile";
  });
  return box;
}

function statusText(provider: CodeProvider): { words: string; error: boolean } {
  const missing = providerMissing(provider.id), failure = modelsFailure(provider.id), count = modelsOf(provider.id).length;
  if (missing === "off") return { words: langText("Wyłączony", "Off"), error: false };
  if (missing === "url") return { words: langText("Podaj adres", "Give the address"), error: true };
  if (missing === "key") return { words: langText("Brak klucza", "No key"), error: true };
  if (failure) return { words: langText(`Nie udało się odczytać modeli: ${failure}`, `The models could not be read: ${failure}`), error: true };
  return { words: count ? langText(`Gotowy, modele: ${count}`, `Ready, models: ${count}`) : langText("Gotowy, czytam modele…", "Ready, reading the models…"), error: false };
}

function providerCard(provider: CodeProvider, updates: Update[]): HTMLElement {
  const card = el("section", "code-provider"), head = el("label", "code-provider-head"), toggle = el("input"), words = el("span", "code-extra-words"), state = el("p", "code-provider-state");
  const body = el("div", "code-provider-body");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  const where = { cloud: langText("w chmurze", "in the cloud"), local: langText("na tym komputerze", "on this computer"), yours: langText("Twoja usługa", "your service") }[provider.where];
  words.append(el("b", "", provider.id === "custom" ? langText("Własna usługa", "Own service") : provider.name), el("small", "", where), el("span", "code-provider-about", langText(provider.pl, provider.en)));
  head.append(toggle, words);
  toggle.addEventListener("change", () => saveProviderSettings(provider.id, { on: toggle.checked }));
  if (provider.ownUrl) body.append(urlField(provider));
  if (provider.id === "engine") body.append(textButton("plain-button code-provider-open", langText("Modele lokalne…", "Local models…"), () => { document.querySelector<HTMLDialogElement>(".code-providers-dialog")?.close(); openEngine(); }, "arrowDown"));
  if (provider.kind === "bedrock") body.append(bedrockFields(updates));
  else if (provider.key !== "none") {
    const key = secretField(secretNames(provider.id)[0], provider.key === "optional" ? langText("Klucz API (jeśli usługa go wymaga)", "API key (if the service asks for one)") : langText("Klucz API", "API key"));
    body.append(key.element);
    updates.push(key.update);
  }
  if (provider.keyHelp) {
    const help = el("a", "code-provider-help", langText("Skąd wziąć klucz", "Where to get a key"));
    help.href = provider.keyHelp;
    help.target = "_blank";
    help.rel = "noreferrer";
    body.append(help);
  }
  card.append(head, state, body);
  updates.push(() => {
    const on = providerSettings()[provider.id].on, status = statusText(provider);
    toggle.checked = on;
    toggle.setAttribute("aria-checked", String(on));
    card.classList.toggle("is-on", on);
    body.hidden = !on;
    state.textContent = status.words;
    state.classList.toggle("is-error", status.error);
  });
  return card;
}

export function openProviders(): void {
  const dialog = el("dialog", "code-providers-dialog"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText("Dostawcy modeli", "Model providers"));
  const list = el("div", "code-providers"), actions = el("div", "dialog-actions"), updates: Update[] = [];
  title.id = "codeProvidersTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  list.append(...CODE_PROVIDERS.map(provider => providerCard(provider, updates)));
  const update = (): void => { for (const run of updates) run(); };
  const refresh = textButton("", langText("Odczytaj modele ponownie", "Read the models again"), () => { refresh.disabled = true; void refreshModels().finally(() => { refresh.disabled = false; update(); }); }, "restart");
  refresh.dataset.tooltip = langText("Pyta każdą włączoną usługę o jej modele, np. po pobraniu nowego modelu w Ollama", "Asks every service that is on for its models, e.g. after a new model was pulled in Ollama");
  const log = textButton("", langText("Dziennik aktywności…", "Activity log…"), openActivity, "history");
  const close = textButton("primary", langText("Gotowe", "Done"), () => dialog.close());
  actions.append(log, refresh, close);
  content.append(title, el("p", "muted", langText(
    "Włącz usługi, z których agent może korzystać. Ich modele pojawią się w wyborze modelu sesji. Klucze są szyfrowane i zostają na tym komputerze, a modele lokalne nie wysyłają rozmowy nigdzie.",
    "Turn on the services the agent may use. Their models appear in the choice of the model of a session. Keys are encrypted and stay on this computer, and local models send the conversation nowhere.",
  )), list, actions);
  dialog.append(content);
  document.addEventListener(PROVIDERS_EVENT, update);
  document.addEventListener(MODELS_EVENT, update);
  dialog.addEventListener("close", () => { document.removeEventListener(PROVIDERS_EVENT, update); document.removeEventListener(MODELS_EVENT, update); dialog.remove(); });
  document.body.append(dialog);
  update();
  dialog.showModal();
  close.focus();
}
