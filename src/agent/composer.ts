/** The field for a message to the agent, with what it works with under it: the way of working, the model, its effort and the size of the conversation. `/` offers commands and skills, `@` files of the project, and a picture can be pasted. */
import { addDictationField } from "../dictation/dictation";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { menuButton, type MenuItem } from "../ui/menu-button";
import { showToast } from "../ui/toast";
import { agentModel, contextSizes, isOutsideModel, validContext, validEffort, type AgentModel, type Effort } from "./agent-model";
import type { Message } from "./agent-run";
import { bestFiles, nameAt, type Listed } from "./context-model";
import { openModelPicker } from "./model-picker";
import { knownModels } from "./models";
import { MODES, type Mode } from "./permission-model";
import { providerById, providerName } from "./provider-list";
import { openProviders } from "./providers-dialog";
import { openEngine } from "./engine-dialog";
import { openSampling, samplingTaken, samplingWords } from "./sampling-dialog";
import type { Choices } from "./session-model";
import { taskOffers } from "./task-mention";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024, MAX_IMAGES = 10, MAX_OFFERED = 8;

export interface ComposerHost {
  choices: () => Choices;
  setChoices: (change: Partial<Choices>) => void;
  /** The web and the copy can be switched only before the session begins. */
  isNew: () => boolean;
  /** Whether the session is to work in a copy of the repository; null when the folder is not in one. */
  copy: () => boolean | null;
  setCopy: (on: boolean) => void;
  running: () => boolean;
  send: (message: Message) => void;
  stop: () => void;
  commands: () => readonly Listed[];
  files: () => Promise<readonly string[]>;
  /** The session works as a team: the model chosen here is the default of its members. */
  team?: () => boolean;
}
export interface Composer { element: HTMLElement; focus: () => void; refresh: () => void; /** `offer`: the list of names to complete opens for the text. */ setText: (text: string, offer?: boolean) => void; hasText: () => boolean }

interface Offer { name: string; about: string; insert: string }

// ---- The choices under the field

export const modeName = (mode: Mode): string => ({
  ask: langText("Pytaj o zmiany", "Ask about changes"), edits: langText("Zmieniaj pliki", "Change files"),
  plan: langText("Tylko planuj", "Plan only"), auto: langText("Bez pytania", "Without asking"), full: langText("Całkowicie bez pytania", "Fully without asking"),
})[mode];
const modeAbout = (mode: Mode): string => ({
  ask: langText("Pytaj o zmiany plików i polecenia", "Ask about changes of files and commands"), edits: langText("Zmieniaj pliki bez pytania, pytaj o polecenia", "Change files without asking, ask about commands"),
  plan: langText("Tylko planuj, niczego nie zmieniaj", "Only plan, change nothing"), auto: langText("Bez pytania, poza tym, czego nie da się cofnąć", "Without asking, except for what cannot be undone"),
  full: langText("Całkowicie bez pytania, także o polecenia niszczące, poza szkodą dla systemu", "Fully without asking, destructive commands too, except harm to the system"),
})[mode];
export const effortName = (effort: Effort): string => ({ low: langText("Mały wysiłek", "Low effort"), medium: langText("Średni wysiłek", "Medium effort"), high: langText("Duży wysiłek", "High effort"), xhigh: langText("Bardzo duży wysiłek", "Very high effort"), max: langText("Największy wysiłek", "Greatest effort") })[effort];
export const tokens = (count: number): string => (count >= 1_000_000 ? langText(`${count / 1_000_000} mln`, `${count / 1_000_000}M`) : langText(`${Math.round(count / 1000)} tys.`, `${Math.round(count / 1000)}k`));

export function choiceButton(title: () => string, value: () => string, items: () => (MenuItem | null)[]): { element: HTMLElement; refresh: () => void } {
  const button = el("button", "code-choice"), words = el("span");
  button.type = "button";
  button.append(words);
  const element = menuButton(button, title(), items);
  return { element, refresh() { words.textContent = value(); button.dataset.tooltip = title(); button.setAttribute("aria-label", `${title()}: ${value()}`); } };
}

/** A menu holds a short list; with more models (OpenRouter, Bedrock) it holds those of Claude and of this computer, and the window with a search has all. */
const MENU_MODELS = 24;

function chooseModel(host: ComposerHost, item: AgentModel): void {
  host.setChoices({ model: item.id, effort: validEffort(item, host.choices().effort), contextSize: validContext(item, host.choices().contextSize) });
}

/** The models to choose from, `now` marked, with the windows of all models, of the providers and of the local models. */
export function modelItems(now: string, choose: (item: AgentModel) => void): (MenuItem | null)[] {
  const all = knownModels();
  const shown = all.length <= MENU_MODELS ? all : all.filter(item => !isOutsideModel(item) || providerById(item.provider ?? "anthropic").where === "local" || item.id === now).slice(0, MENU_MODELS);
  const label = (item: AgentModel): string => {
    const name = isOutsideModel(item) ? `${providerName(item.provider ?? "anthropic") || langText("Własna usługa", "Own service")} · ${item.label}` : item.label;
    return item.price ? langText(`${name}: ${String(item.price.input).replace(".", ",")} $ / ${String(item.price.output).replace(".", ",")} $ za 1 mln tokenów`, `${name}: $${item.price.input} / $${item.price.output} for 1M tokens`) : name;
  };
  return [
    ...shown.map(item => ({ label: label(item), checked: item.id === now, run: () => choose(item) })),
    null,
    { label: all.length > shown.length ? langText(`Wszystkie modele (${all.length})…`, `All models (${all.length})…`) : langText("Szukaj modelu…", "Search for a model…"), run: () => openModelPicker(now, choose) },
    { label: langText("Dostawcy modeli…", "Model providers…"), run: openProviders },
    { label: langText("Modele lokalne…", "Local models…"), run: openEngine },
  ];
}

async function chooseMode(host: ComposerHost, mode: Mode): Promise<void> {
  const now = host.choices().mode;
  if (mode === "full" && now !== "full") {
    const sure = await appConfirm(langText(
      "Agent będzie zmieniał dowolne pliki, czytał wszędzie i uruchamiał każde polecenie bez pytania, także te, których nie da się cofnąć: usuwanie folderów, git push --force, git reset --hard, pobieranie z internetu. Zapyta tylko o to, co szkodzi samemu komputerowi: foldery systemu, całe dyski, formatowanie, wyłączenie.\n\nTekst w plikach i na stronach może próbować nim pokierować. Włączaj to tylko w projektach, którym ufasz i które masz w Git.",
      "The agent will change any file, read anywhere and run every command without asking, also those that cannot be undone: deleting folders, git push --force, git reset --hard, downloads from the web. It will ask only about what harms the computer itself: folders of the system, whole drives, formatting, shutting down.\n\nText in files and on web pages can try to direct it. Switch this on only in projects that you trust and keep in Git.",
    ), { confirmLabel: langText("Włącz", "Switch on"), primaryAction: "cancel" });
    if (!sure) return;
  }
  if (mode === "auto" && now !== "auto" && now !== "full") {
    const sure = await appConfirm(langText(
      "Agent będzie zmieniał pliki i uruchamiał polecenia w folderze sesji bez pytania. Zapyta tylko o to, czego nie da się cofnąć albo co sięga poza folder czy ten komputer.\n\nTekst w plikach i na stronach może próbować nim pokierować, więc używaj tego w projektach, którym ufasz i które masz w Git.",
      "The agent will change files and run commands in the folder of the session without asking. It will ask only about what cannot be undone or reaches beyond the folder or this computer.\n\nText in files and on web pages can try to direct it, so use this in projects that you trust and keep in Git.",
    ), { confirmLabel: langText("Włącz", "Switch on"), primaryAction: "cancel" });
    if (!sure) return;
  }
  host.setChoices({ mode });
}

function choiceButtons(host: ComposerHost): { elements: HTMLElement[]; refresh: () => void } {
  const of = () => agentModel(host.choices().model, knownModels());
  const all = [
    choiceButton(() => langText("Sposób pracy", "Way of working"), () => modeName(host.choices().mode), () => MODES.map(mode => ({ label: modeAbout(mode), checked: host.choices().mode === mode, run: () => void chooseMode(host, mode) }))),
    choiceButton(() => (host.team?.() ? langText("Domyślny model członków zespołu, którzy nie mają własnego", "The default model of the members of the team who have none of their own") : langText("Model", "Model")), () => of().label.replace(/^Claude /, ""), () => modelItems(host.choices().model, item => chooseModel(host, item))),
    choiceButton(() => langText("Wysiłek modelu", "Effort of the model"), () => effortName(host.choices().effort), () => of().efforts.map(effort => ({ label: effortName(effort), checked: host.choices().effort === effort, run: () => host.setChoices({ effort }) }))),
    choiceButton(() => langText("Rozmiar kontekstu: ile rozmowy model pamięta, zanim ją podsumuje", "Size of the context: how much of the conversation the model keeps before it sums it up"), () => langText(`Kontekst ${tokens(host.choices().contextSize)}`, `Context ${tokens(host.choices().contextSize)}`), () => contextSizes(of()).map(size => ({
      label: `${tokens(size)} ${langText("tokenów", "tokens")}`, checked: host.choices().contextSize === size, run: () => host.setChoices({ contextSize: size }),
    }))),
  ];
  const effortChoice = all[2].element;
  const web = textButton("code-choice", langText("Internet", "Web"), () => host.setChoices({ web: !host.choices().web })), copy = textButton("code-choice", langText("Osobna kopia", "Own copy"), () => host.setCopy(!host.copy()));
  const sampling = textButton("code-choice", "", () => openSampling(of(), host.choices().sampling ?? {}, next => host.setChoices({ sampling: next })));
  const sync = (button: HTMLButtonElement, shown: boolean, on: boolean, words: string, label: string): void => {
    button.hidden = !shown;
    button.querySelector("span")!.textContent = words;
    button.setAttribute("aria-pressed", String(on));
    button.dataset.tooltip = label;
    button.setAttribute("aria-label", `${words}: ${label}`);
  };
  return {
    elements: [...all.map(item => item.element), sampling, web, copy],
    refresh() {
      for (const item of all) item.refresh();
      const own = host.copy(), outside = isOutsideModel(of()), words = samplingWords(host.choices().sampling ?? {});
      // A model with one way of thinking has nothing to choose; the web search and the parameters belong to some services only.
      effortChoice.hidden = of().efforts.length <= 1;
      sampling.hidden = !samplingTaken(of()).length;
      sampling.querySelector("span")!.textContent = words;
      sampling.dataset.tooltip = langText("Temperatura, top P i kary: jak model dobiera słowa", "Temperature, top P and the penalties: how the model chooses its words");
      sampling.setAttribute("aria-label", `${words}: ${sampling.dataset.tooltip}`);
      sync(web, host.isNew() && !outside, host.choices().web, langText("Internet", "Web"), host.choices().web ? langText("Agent może szukać w internecie (0,01 $ za wyszukanie)", "The agent may search the web ($0.01 for a search)") : langText("Agent nie korzysta z internetu", "The agent does not use the web"));
      sync(copy, host.isNew() && own !== null, !!own, langText("Osobna kopia", "Own copy"), own ? langText("Agent pracuje w osobnej kopii repozytorium, od ostatniego commita, na własnej gałęzi", "The agent works in a copy of the repository, from the last commit, on a branch of its own") : langText("Agent pracuje wprost w wybranym folderze", "The agent works right in the chosen folder"));
    },
  };
}

// ---- Names to complete

const ownCommands = (): Offer[] => [
  { name: "compact", about: langText("Podsumuj rozmowę i zwolnij miejsce", "Sum the conversation up and make room"), insert: "/compact" },
  { name: "clear", about: langText("Zacznij nową sesję w tym folderze", "Begin a new session in this folder"), insert: "/clear" },
  { name: "init", about: langText("Poznaj projekt i zapisz wskazówki w CLAUDE.md", "Get to know the project and write CLAUDE.md"), insert: "/init" },
  { name: "task", about: langText("Wczytaj zadanie ze strony Zadania (także #)", "Load a task from the Tasks page (also #)"), insert: "/task " },
  { name: "context", about: langText("Pokaż, co zajmuje kontekst", "Show what takes up the context"), insert: "/context" },
  { name: "loop", about: langText("Powtarzaj polecenie, np. /loop 10m sprawdź testy", "Repeat a prompt, e.g. /loop 10m check the tests"), insert: "/loop " },
  { name: "goal", about: langText("Pracuj, aż warunek będzie spełniony", "Work until a condition holds"), insert: "/goal " },
];

async function offersFor(host: ComposerHost, kind: "slash" | "file" | "task", query: string): Promise<Offer[]> {
  if (kind === "file") return bestFiles(await host.files(), query, MAX_OFFERED).map(path => ({ name: path.split("/").pop() ?? path, about: path, insert: `@${path} ` }));
  if (kind === "task") return taskOffers(query);
  const wanted = query.toLowerCase(), all = [...ownCommands(), ...host.commands().map(item => ({ name: item.name, about: item.description, insert: `/${item.name} ` }))];
  return [...all.filter(item => item.name.toLowerCase().startsWith(wanted)), ...all.filter(item => !item.name.toLowerCase().startsWith(wanted) && item.name.toLowerCase().includes(wanted))].slice(0, 40);
}

/** The list over the field. The keyboard stays in the field; the arrows choose, Enter or Tab takes, Escape closes. */
function nameList(field: HTMLTextAreaElement, host: ComposerHost): { element: HTMLElement; update: () => Promise<void>; key: (event: KeyboardEvent) => boolean; close: () => void } {
  const element = el("div", "code-names");
  element.id = "codeNames";
  element.hidden = true;
  element.setAttribute("role", "listbox");
  let offers: Offer[] = [], at = 0, from = 0, asked = 0;
  const close = (): void => { asked++; element.hidden = true; offers = []; field.removeAttribute("aria-activedescendant"); field.setAttribute("aria-expanded", "false"); };
  const take = (offer: Offer): void => {
    const caret = field.selectionStart;
    field.setRangeText(offer.insert, from, caret, "end");
    close();
    field.focus();
    field.dispatchEvent(new Event("input"));
  };
  const mark = (): void => {
    [...element.children].forEach((child, index) => child.setAttribute("aria-selected", String(index === at)));
    const chosen = element.children[at];
    if (chosen) { chosen.scrollIntoView({ block: "nearest" }); field.setAttribute("aria-activedescendant", chosen.id); }
  };
  return {
    element, close,
    async update() {
      const name = nameAt(field.value, field.selectionStart), mine = ++asked;
      if (!name) { close(); return; }
      const found = await offersFor(host, name.kind, name.query);
      if (mine !== asked) return;
      if (!found.length) { close(); return; }
      offers = found; at = 0; from = name.from;
      element.setAttribute("aria-label", { file: langText("Pliki", "Files"), task: langText("Zadania", "Tasks"), slash: langText("Polecenia i umiejętności", "Commands and skills") }[name.kind]);
      element.replaceChildren(...found.map((offer, index) => {
        const row = el("div", "code-name");
        row.id = `codeName-${index}`;
        row.setAttribute("role", "option");
        row.append(el("b", "", name.kind === "slash" ? `/${offer.name}` : offer.name), el("small", "", offer.about));
        row.addEventListener("pointerdown", event => { event.preventDefault(); take(offer); });
        return row;
      }));
      element.hidden = false;
      field.setAttribute("aria-expanded", "true");
      mark();
    },
    key(event) {
      if (element.hidden || event.isComposing) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { at = (at + (event.key === "ArrowDown" ? 1 : -1) + offers.length) % offers.length; mark(); return true; }
      if (event.key === "Escape") { close(); return true; }
      if (event.key !== "Tab" && event.key !== "Enter") return false;
      // A whole command followed by Enter is sent, not completed once more.
      if (event.key === "Enter" && field.value.trim() === offers[at].insert.trim()) { close(); return false; }
      take(offers[at]);
      return true;
    },
  };
}

// ---- Pictures

/** The pictures attached to a message, shown over its field. */
export function pictures(onChange: () => void): { element: HTMLElement; add: (files: Iterable<File>) => void; take: () => Message["images"]; count: () => number } {
  const element = el("div", "code-pictures");
  element.hidden = true;
  let list: { mediaType: string; data: string; name: string }[] = [];
  const draw = (): void => {
    element.hidden = !list.length;
    element.replaceChildren(...list.map(image => {
      const box = el("div", "code-picture"), shown = el("img");
      shown.src = `data:${image.mediaType};base64,${image.data}`;
      shown.alt = image.name;
      box.append(shown, iconButton("close", langText(`Usuń obraz ${image.name}`, `Remove the picture ${image.name}`), () => { list = list.filter(item => item !== image); draw(); onChange(); }, "code-picture-remove"));
      return box;
    }));
  };
  const read = (file: File): Promise<string> => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1] ?? ""); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
  return {
    element, count: () => list.length,
    add(files) {
      for (const file of files) {
        if (!/^image\/(?:png|jpeg|gif|webp)$/.test(file.type)) { showToast(langText("Można załączyć obrazy PNG, JPEG, GIF i WebP.", "PNG, JPEG, GIF and WebP pictures can be attached.")); continue; }
        if (file.size > MAX_IMAGE_BYTES || list.length >= MAX_IMAGES) { showToast(langText("Obraz może mieć najwyżej 5 MB, a w wiadomości może być ich 10.", "A picture can have at most 5 MB, and a message at most 10 of them.")); continue; }
        void read(file).then(data => { list.push({ mediaType: file.type, data, name: file.name || langText("obraz", "picture") }); draw(); onChange(); }).catch(() => showToast(langText("Nie można odczytać obrazu.", "The picture could not be read.")));
      }
    },
    take() { const taken = list.map(({ mediaType, data }) => ({ mediaType, data })); list = []; draw(); return taken; },
  };
}

export function createComposer(host: ComposerHost): Composer {
  const element = el("form", "code-composer"), field = el("textarea", "code-field"), bar = el("div", "code-bar"), picker = el("input");
  field.rows = 1;
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-autocomplete", "list");
  field.setAttribute("aria-controls", "codeNames");
  field.setAttribute("aria-expanded", "false");
  picker.type = "file";
  picker.accept = "image/png,image/jpeg,image/gif,image/webp";
  picker.multiple = true;
  picker.hidden = true;
  const names = nameList(field, host), choices = choiceButtons(host), images = pictures(() => refresh());
  const attach = iconButton("plus", "", () => picker.click(), "icon-button code-attach"), send = iconButton("chevronUp", "", () => submit(), "code-send primary"), stop = iconButton("stop", "", () => host.stop(), "code-send primary");
  // Its words and pressed state come from the dictation, which also opens it.
  const mic = iconButton("mic", "", () => undefined, "icon-button code-mic");
  addDictationField(field, mic);
  const grow = (): void => { field.style.height = "auto"; field.style.height = `${Math.min(field.scrollHeight, 260)}px`; };

  function submit(): void {
    const text = field.value.trim();
    if (!text && !images.count()) return;
    names.close();
    field.value = "";
    grow();
    host.send({ text, images: images.take() });
    refresh();
  }
  function refresh(): void {
    choices.refresh();
    const running = host.running(), empty = !field.value.trim() && !images.count(), label = langText("Napisz, co zrobić. / to polecenia, @ to pliki, # to zadania", "Say what to do. / for commands, @ for files, # for tasks");
    field.placeholder = running ? langText("Dopisz coś do trwającej pracy", "Add something to the work in progress") : label;
    field.setAttribute("aria-label", langText("Wiadomość do agenta", "Message to the agent"));
    for (const [button, text] of [[attach, langText("Dodaj obraz (można też wkleić)", "Add a picture (or paste one)")], [send, langText("Wyślij (Enter)", "Send (Enter)")], [stop, langText("Przerwij (Esc)", "Stop (Esc)")]] as const) { button.dataset.tooltip = text; button.setAttribute("aria-label", text); }
    send.disabled = empty;
    send.hidden = running && empty;
    stop.hidden = !running || !empty;
  }

  field.addEventListener("input", () => { grow(); refresh(); void names.update(); });
  field.addEventListener("blur", () => names.close());
  field.addEventListener("keydown", event => {
    if (names.key(event)) { event.preventDefault(); event.stopPropagation(); return; }
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); }
  });
  field.addEventListener("paste", event => {
    const files = [...event.clipboardData?.files ?? []].filter(file => file.type.startsWith("image/"));
    if (files.length) { event.preventDefault(); images.add(files); }
  });
  picker.addEventListener("change", () => { images.add([...picker.files ?? []]); picker.value = ""; field.focus(); });
  element.addEventListener("submit", event => { event.preventDefault(); submit(); });
  const choiceRow = el("div", "code-bar-choices"), endRow = el("div", "code-bar-end");
  choiceRow.append(attach, ...choices.elements);
  endRow.append(mic, send, stop);
  bar.append(choiceRow, endRow);
  element.append(names.element, images.element, field, bar, picker);
  return { element, refresh, focus: () => field.focus({ preventScroll: true }), setText(text, offer = false) { field.value = text; grow(); refresh(); if (offer) { field.focus(); void names.update(); } }, hasText: () => !!field.value.trim() };
}
