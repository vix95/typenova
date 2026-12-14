/** The window with the servers and hooks of a folder. Each is a program that came with the project or was set up by the person elsewhere, so each is shown as it would run and is off until it is switched on here. */
import { basename } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { addServer, extrasOf, switchHook, switchServer, type Extras } from "./extras";
import { setupOf, type Hook } from "./extras-model";

const eventText = (event: string): string => ({
  SessionStart: langText("gdy zaczyna się sesja", "when a session begins"), UserPromptSubmit: langText("gdy wysyłasz wiadomość", "when you send a message"),
  PreToolUse: langText("zanim agent użyje narzędzia", "before the agent uses a tool"), PostToolUse: langText("po użyciu narzędzia", "after a tool was used"), Stop: langText("gdy agent kończy", "when the agent has finished"),
})[event] ?? event;
const sourceText = (source: string): string => (source === "user" ? langText("Twoje ustawienia", "your settings") : langText("z projektu", "from the project"));

/** One server or hook with its switch. `flip` does the work; what it throws is shown and the switch goes back. */
function row(name: string, about: string, command: string, on: boolean, flip: (on: boolean) => Promise<string>): HTMLElement {
  const box = el("label", "code-extra"), words = el("span", "code-extra-words"), input = el("input"), state = el("small", "code-extra-state");
  input.type = "checkbox";
  input.checked = on;
  state.setAttribute("role", "status");
  words.append(el("b", "", name), el("small", "", about), el("code", "", command), state);
  input.addEventListener("change", () => {
    input.disabled = true;
    state.classList.remove("is-error");
    state.textContent = langText("Chwila…", "A moment…");
    flip(input.checked).then(text => { state.textContent = text; }, error => { input.checked = !input.checked; state.classList.add("is-error"); state.textContent = String(error); }).finally(() => { input.disabled = false; });
  });
  box.append(input, words);
  return box;
}

const toolsText = (count: number): string => langText(`Działa, narzędzia: ${count}`, `It works, tools: ${count}`);

function addForm(folder: string, done: () => void): HTMLElement {
  const form = el("form", "code-extra-add"), name = el("input"), line = el("input"), error = el("p", "code-extra-state is-error"), add = textButton("plain-button", langText("Dodaj serwer", "Add the server"), () => undefined, "plus");
  add.type = "submit";
  for (const [field, label] of [[name, langText("Nazwa", "Name")], [line, langText("Polecenie albo adres https://", "A command or an https:// address")]] as const) { field.type = "text"; field.spellcheck = false; field.autocomplete = "off"; field.placeholder = label; field.setAttribute("aria-label", label); }
  form.addEventListener("submit", event => {
    event.preventDefault();
    const setup = setupOf(line.value);
    error.textContent = setup ? "" : langText("Wpisz polecenie, np. npx -y nazwa-serwera, albo adres.", "Write a command, such as npx -y name-of-server, or an address.");
    if (setup) void addServer(folder, name.value.trim(), setup).then(done, problem => { error.textContent = String(problem); });
  });
  form.append(name, line, add, error);
  return form;
}

/** Resolves when the window is closed. */
export async function openExtras(folder: string): Promise<void> {
  const dialog = el("dialog", "code-extras-dialog"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText(`Dodatki agenta: ${basename(folder)}`, `Extras of the agent: ${basename(folder)}`)), body = el("div", "code-extras"), actions = el("div", "dialog-actions");
  title.id = "codeExtrasTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  const draw = async (): Promise<void> => {
    let extras: Extras;
    try { extras = await extrasOf(folder); } catch (error) { body.replaceChildren(el("p", "muted", String(error))); return; }
    const hookRow = (hook: Hook & { on: boolean }): HTMLElement => row(`${hook.event}${hook.matcher && hook.matcher !== "*" ? ` (${hook.matcher})` : ""}`, `${eventText(hook.event)}, ${sourceText(hook.source)}`, hook.command, hook.on, on => { switchHook(folder, hook, on); return Promise.resolve(""); });
    body.replaceChildren(
      el("p", "muted", langText("To programy spoza TypeNova, działają z Twoimi uprawnieniami. Włącz tylko te, które znasz. Serwery dodają narzędzia nowym sesjom; już zaczęte zostają bez zmian.", "These are programs from outside of TypeNova and run with your rights. Switch on only those you know. Servers add tools to new sessions; those that have begun stay as they are.")),
      el("h2", "", langText("Serwery MCP", "MCP servers")),
      ...extras.servers.map(server => row(server.name, sourceText(server.source), server.what, server.on, async on => { const count = await switchServer(folder, server, on); return on ? toolsText(count) : ""; })),
      addForm(folder, () => void draw()),
      el("h2", "", langText("Hooki", "Hooks")),
      ...(extras.hooks.length ? extras.hooks.map(hookRow) : [el("p", "muted", langText("Nie ma hooków w .claude/settings.json.", "There are no hooks in .claude/settings.json."))]),
    );
  };
  actions.append(textButton("primary", langText("Gotowe", "Done"), () => dialog.close()));
  content.append(title, body, actions);
  dialog.append(content);
  document.body.append(dialog);
  await draw();
  dialog.showModal();
  await new Promise<void>(resolve => dialog.addEventListener("close", () => { dialog.remove(); resolve(); }, { once: true }));
}
