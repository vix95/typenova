/** Settings › Servers: the saved servers (connect, change, remove, add) and how transfers behave. */
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, textButton } from "../ui/element";
import { forgetPassword } from "./ftp-backend";
import type { Site } from "./ftp-model";
import { openSitesDialog, SECURITY_WORDS, sites, sitesStore } from "./ftp-sites";
import { existingRule, parallelTransfers, rememberAddress, setExistingRule, setParallelTransfers, setRememberAddress, type ExistingRule } from "./server-prefs";

let connect: (site: Site) => void = () => undefined;

async function removeSite(site: Site): Promise<void> {
  if (!await appConfirm(langText(`Usunąć zapisany serwer „${site.name}” razem z jego hasłem?`, `Remove the saved server “${site.name}” with its password?`), { confirmLabel: langText("Usuń", "Remove"), primaryAction: "cancel" })) return;
  sitesStore.set({ sites: sites().filter(item => item.id !== site.id) });
  await forgetPassword(site.id);
}

function siteRow(site: Site): HTMLElement {
  const row = el("div", "set-row server-setting-site"), copy = el("span", "set-copy"), buttons = el("span", "data-place-buttons");
  copy.append(el("span", "set-title", site.name), el("span", "set-note", `${site.user ? `${site.user}@` : ""}${site.host}:${site.port} · ${SECURITY_WORDS()[site.security]}`));
  const named = (words: string, run: () => void, label: string) => { const button = textButton("plain-button", words, run); button.setAttribute("aria-label", label); return button; };
  buttons.append(
    named(langText("Połącz", "Connect"), () => { $<HTMLDialogElement>("settingsDialog").close(); connect(site); }, langText(`Połącz z ${site.name}`, `Connect to ${site.name}`)),
    named(langText("Zmień…", "Change…"), () => openSitesDialog(documentState.projectRoots, picked => { $<HTMLDialogElement>("settingsDialog").close(); connect(picked); }, site.id), langText(`Zmień ${site.name}`, `Change ${site.name}`)),
    named(langText("Usuń", "Remove"), () => void removeSite(site), langText(`Usuń ${site.name}`, `Remove ${site.name}`)),
  );
  row.append(copy, buttons);
  return row;
}

function choiceRow(title: string, note: string, options: readonly [string, string][], value: string, change: (value: string) => void): HTMLElement {
  const row = el("div", "set-row"), copy = el("span", "set-copy"), select = el("select");
  copy.append(el("span", "set-title", title), el("span", "set-note", note));
  select.setAttribute("aria-label", title);
  for (const [option, words] of options) select.append(new Option(words, option));
  select.value = value;
  select.addEventListener("change", () => change(select.value));
  row.append(copy, select);
  return row;
}

function draw(): void {
  const host = $("serverSettings");
  const list = sites();
  const add = textButton("plain-button", langText("Nowy serwer…", "New server…"), () => openSitesDialog(documentState.projectRoots, picked => { $<HTMLDialogElement>("settingsDialog").close(); connect(picked); }), "plus");
  const addRow = el("div", "set-row");
  const addCopy = el("span", "set-copy");
  addCopy.append(el("span", "set-title", langText("Zapisane serwery", "Saved servers")), el("span", "set-note", list.length ? langText(`Zapisanych: ${list.length}. Hasła są zaszyfrowane na tym komputerze.`, `Saved: ${list.length}. The passwords are sealed on this computer.`) : langText("Jeszcze żadnego. Hasła są zaszyfrowane na tym komputerze.", "None yet. The passwords are sealed on this computer.")));
  addRow.append(addCopy, add);
  const remember = el("label", "set-row"), rememberCopy = el("span", "set-copy"), toggle = el("input", "switch");
  toggle.type = "checkbox";
  toggle.checked = rememberAddress();
  toggle.addEventListener("change", () => setRememberAddress(toggle.checked));
  rememberCopy.append(el("span", "set-title", langText("Pamiętaj ostatni adres", "Remember the last address")), el("span", "set-note", langText("Adres, użytkownik i port szybkiego połączenia wracają przy następnym razie. Hasło nigdy.", "The address, user and port of the quick connection come back next time. Never the password.")));
  remember.append(rememberCopy, toggle);
  host.replaceChildren(addRow, ...list.map(siteRow),
    choiceRow(langText("Przesyłania naraz", "Transfers at once"), langText("Każde ma osobne połączenie z serwerem.", "Each has a connection of its own to the server."), ["1", "2", "3", "4", "5"].map(value => [value, value]), String(parallelTransfers()), value => setParallelTransfers(Number(value))),
    choiceRow(langText("Gdy plik już jest", "When a file is already there"), langText("Co zrobić z plikiem, który już jest w miejscu docelowym.", "What to do with a file that is already at the target."), [["ask", langText("Pytaj", "Ask")], ["overwrite", langText("Zastąp", "Replace")], ["resume", langText("Dokończ (wznów)", "Finish (resume)")], ["skip", langText("Pomiń", "Skip")]], existingRule(), value => setExistingRule(value as ExistingRule)),
    remember);
}

export function installServerSettings(connectToSite: (site: Site) => void): void {
  connect = connectToSite;
  sitesStore.onChange(draw);
  void sitesStore.ready.then(draw);
  // Drawn again whenever the settings open, in the language of that moment.
  new MutationObserver(() => { if ($<HTMLDialogElement>("settingsDialog").open) draw(); }).observe($("settingsDialog"), { attributes: true, attributeFilter: ["open"] });
  document.addEventListener("typenova:language-changed", draw);
}
