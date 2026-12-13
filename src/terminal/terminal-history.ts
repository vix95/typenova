/** The history of commands: a window with everything that was run in the terminals (kept between starts of the program), to find a command and run it again or only type it. */
import { button, el } from "../editor/bookmark-browser";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { showToast } from "../ui/toast";
import { clearHistory, commandHistory, rememberTerminals } from "./terminal-memory";
import { searchHistory, type CommandEntry } from "./terminal-memory-model";
import type { TerminalTab } from "./terminal-store";

/** More rows than this are not drawn: the search narrows them down. */
const MAX_ROWS = 200;

let open: HTMLDialogElement | null = null;

function timeOf(at: number): string {
  const date = new Date(at), today = new Date().toDateString() === date.toDateString(), locale = langText("pl-PL", "en-GB");
  return today ? date.toLocaleTimeString(locale, { timeStyle: "short" }) : date.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
}

function rowOf(entry: CommandEntry, type: () => void, run: () => void): HTMLElement {
  const row = el("li", "terminal-history-row");
  const main = el("button", "terminal-history-main");
  main.type = "button";
  const command = el("code", "terminal-history-command", entry.command.split("\n").join(" ⏎ "));
  const about = [timeOf(entry.at), entry.name, entry.folder].filter(Boolean).join(" · ");
  main.append(command, el("span", "terminal-history-about", about));
  main.dataset.tooltip = langText("Wpisz w terminalu (bez uruchamiania)", "Type in the terminal (without running it)");
  main.setAttribute("aria-label", langText(`Wpisz w terminalu: ${entry.command}, ${about}`, `Type in the terminal: ${entry.command}, ${about}`));
  main.addEventListener("click", type);
  const runButton = button("terminal-action", "play", langText("Uruchom w tym terminalu (Ctrl+Enter)", "Run in this terminal (Ctrl+Enter)"), run);
  row.append(main, runButton);
  row.addEventListener("keydown", event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); run(); } });
  return row;
}

/** Arrow keys go through the rows, from the search field and back to it. */
function moveFocus(event: KeyboardEvent, search: HTMLInputElement, list: HTMLElement): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const stops = [search, ...list.querySelectorAll<HTMLElement>(".terminal-history-main")];
  const row = (event.target as HTMLElement).closest(".terminal-history-row")?.querySelector<HTMLElement>(".terminal-history-main");
  const at = stops.indexOf(row ?? search), next = stops[at + (event.key === "ArrowDown" ? 1 : -1)];
  event.preventDefault();
  next?.focus();
}

/** Opens the window for a terminal: what is chosen goes to it. */
export async function openTerminalHistory(tab: TerminalTab): Promise<void> {
  const all = await commandHistory();
  open?.close();
  const dialog = el("dialog", "bookmark-dialog terminal-history-dialog");
  const content = el("div", "dialog-content bookmark-content");
  const title = el("div", "dialog-title", langText("Historia poleceń", "Command history"));
  title.id = "terminalHistoryTitle";
  dialog.setAttribute("aria-labelledby", title.id);

  const search = el("input", "bookmark-input");
  search.type = "search"; search.spellcheck = false; search.autocomplete = "off";
  search.placeholder = langText("Szukaj polecenia lub folderu", "Search for a command or a folder");
  search.setAttribute("aria-label", search.placeholder);
  const onlyThis = el("label", "terminal-history-only");
  const only = el("input");
  only.type = "checkbox";
  onlyThis.append(only, el("span", "", langText(`Tylko terminal „${tab.setup.name}”`, `Only the terminal “${tab.setup.name}”`)));
  const list = el("ul", "terminal-history-list");
  const empty = el("p", "terminal-history-empty");
  empty.setAttribute("role", "status");
  let shown: CommandEntry[] = [], entries = all;

  const send = (entry: CommandEntry | undefined, run: boolean) => {
    if (!entry) return;
    dialog.close();
    if (!tab.session.isAlive) { showToast(langText("Powłoka tego terminala nie działa. Naciśnij w nim Enter, aby ją uruchomić.", "The shell of this terminal is not running. Press Enter in it to start it.")); tab.session.focus(); return; }
    void (run ? tab.session.runCommand(entry.command) : tab.session.typeText(entry.command)).catch(() => undefined);
    tab.session.focus();
  };
  const draw = () => {
    shown = searchHistory(entries, search.value, only.checked ? tab.setup.id : null);
    list.replaceChildren(...shown.slice(0, MAX_ROWS).map(entry => rowOf(entry, () => send(entry, false), () => send(entry, true))));
    clear.disabled = !entries.length;
    const rest = shown.length - MAX_ROWS;
    empty.textContent = !rememberTerminals() ? langText("Pamiętanie terminali jest wyłączone w ustawieniach terminala.", "Remembering terminals is switched off in the terminal settings.")
      : !entries.length ? langText("Nie uruchomiono jeszcze żadnego polecenia.", "No command has been run yet.")
      : !shown.length ? langText("Żadne polecenie nie pasuje.", "No command matches.")
      : rest > 0 ? langText(`I jeszcze ${rest}. Wpisz szukany tekst, aby zawęzić listę.`, `And ${rest} more. Type to narrow the list.`) : "";
  };
  const clear = button("", "trash", langText("Wyczyść historię", "Clear the history"), () => void (async () => {
    if (!await appConfirm(langText("Usunąć całą historię poleceń ze wszystkich terminali?", "Remove the whole command history of all terminals?"), { confirmLabel: langText("Wyczyść", "Clear"), primaryAction: "cancel" })) return;
    await clearHistory();
    entries = [];
    draw();
  })(), true);

  search.addEventListener("input", draw);
  only.addEventListener("change", draw);
  search.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); send(shown[0], event.ctrlKey || event.metaKey); } });
  content.addEventListener("keydown", event => moveFocus(event, search, list));
  const actions = el("div", "dialog-actions bookmark-actions");
  actions.append(clear, el("span", "bookmark-actions-gap"), button("", "close", langText("Zamknij", "Close"), () => dialog.close(), true));
  content.append(title, search, onlyThis, list, empty, actions);
  dialog.append(content);
  dialog.addEventListener("close", () => { if (open === dialog) open = null; dialog.remove(); });
  open = dialog;
  document.body.append(dialog);
  draw();
  dialog.showModal();
  search.focus();
}
