/**
 * Saved servers: kept in the app's data (without passwords), each password sealed in the store of secrets. The dialog lists them on the left
 * and shows the chosen one on the right; a server is saved, removed, or connected to from there.
 */
import { createStore } from "../app/data-store";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { syncCustomSelectControl, themeSelect } from "../ui/custom-select";
import { el, textButton } from "../ui/element";
import { forgetPassword, passwordInfo, storePassword } from "./ftp-backend";
import { readAddress, readSites, siteId, type Security, type Site, type SitesData } from "./ftp-model";

export const sitesStore = createStore<SitesData>("servers", () => ({ sites: [] }), readSites);
export const sites = (): Site[] => sitesStore.get().sites;

export function saveSite(site: Site): void {
  const list = sites();
  sitesStore.set({ sites: list.some(item => item.id === site.id) ? list.map(item => (item.id === site.id ? site : item)) : [...list, site] });
}

export const SECURITY_WORDS = (): Record<Security, string> => ({
  explicit: langText("FTPS (szyfrowane, wymagane)", "FTPS (encrypted, required)"),
  try: langText("Szyfrowane, jeśli serwer potrafi", "Encrypted when the server can"),
  none: langText("FTP bez szyfrowania", "FTP without encryption"),
});

interface Fields { name: HTMLInputElement; host: HTMLInputElement; port: HTMLInputElement; user: HTMLInputElement; password: HTMLInputElement; security: HTMLSelectElement; active: HTMLInputElement; remoteDir: HTMLInputElement; localDir: HTMLSelectElement }

function field(label: string, control: HTMLElement, hint = ""): HTMLElement {
  const row = el("label", "server-field");
  row.append(el("span", "server-field-label", label), control);
  if (hint) row.append(el("span", "server-field-hint", hint));
  return row;
}

function input(type = "text"): HTMLInputElement {
  const box = el("input");
  box.type = type;
  box.spellcheck = false;
  box.autocomplete = "off";
  return box;
}

function newFields(roots: readonly string[]): Fields {
  const fields: Fields = { name: input(), host: input(), port: input("number"), user: input(), password: input("password"), security: el("select"), active: input("checkbox"), remoteDir: input(), localDir: el("select") };
  fields.port.min = "1"; fields.port.max = "65535";
  for (const [value, words] of Object.entries(SECURITY_WORDS())) fields.security.append(new Option(words, value));
  fields.localDir.append(new Option(langText("Pierwszy otwarty folder", "The first open folder"), ""), ...roots.map(root => new Option(root, root)));
  return fields;
}

/** Remove on the left; Close, Save and Connect (the form's own submit) on the right. */
function formButtons(remove: () => void, close: () => void, save: () => void): HTMLElement {
  const buttons = el("div", "server-site-buttons"), connect = el("button", "primary server-site-connect", langText("Połącz", "Connect"));
  connect.type = "submit";
  buttons.append(textButton("plain-button server-site-remove", langText("Usuń", "Remove"), remove, "trash"), el("span", "page-bar-gap"),
    textButton("plain-button", langText("Zamknij", "Close"), close), textButton("plain-button server-site-save", langText("Zapisz", "Save"), save, "save"), connect);
  return buttons;
}

/** The fields of the form in their order, with their labels and hints. */
function layoutForm(form: HTMLFormElement, fields: Fields, passwordHint: HTMLElement, status: HTMLElement, buttons: HTMLElement): void {
  const passwordRow = field(langText("Hasło", "Password"), fields.password);
  passwordRow.append(passwordHint);
  const activeRow = el("label", "server-check");
  activeRow.append(fields.active, el("span", "", langText("Tryb aktywny (tylko gdy pasywny nie działa)", "Active mode (only when passive does not work)")));
  form.append(
    field(langText("Nazwa", "Name"), fields.name), field(langText("Adres serwera", "Server address"), fields.host, langText("Sama nazwa, albo cały adres ftp:// lub ftps://", "The name alone, or a whole ftp:// or ftps:// address")),
    field(langText("Port", "Port"), fields.port), field(langText("Szyfrowanie", "Encryption"), fields.security),
    field(langText("Użytkownik", "User"), fields.user, langText("Puste: logowanie anonimowe", "Empty: anonymous sign-in")), passwordRow,
    field(langText("Folder na serwerze", "Folder on the server"), fields.remoteDir), field(langText("Folder na tym komputerze", "Folder on this computer"), fields.localDir),
    activeRow, status, buttons,
  );
}

/** Opens the dialog; `connect` is called with a saved server when the person chooses to connect to it. */
export function openSitesDialog(roots: readonly string[], connect: (site: Site) => void, startWith?: string): void {
  const dialog = el("dialog", "server-sites-dialog");
  dialog.setAttribute("aria-label", langText("Zapisane serwery", "Saved servers"));
  const list = el("div", "server-sites-list"), form = el("form", "server-site-form");
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", langText("Serwery", "Servers"));
  const fields = newFields(roots);
  const passwordHint = el("span", "server-field-hint");
  const status = el("p", "server-site-status");
  status.setAttribute("role", "status");
  let chosen: Site | null = null;

  const draw = (): void => {
    list.replaceChildren(...sites().map(site => {
      const row = el("button", "server-site");
      row.type = "button";
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(site.id === chosen?.id));
      row.append(el("strong", "", site.name), el("span", "", `${site.user ? `${site.user}@` : ""}${site.host}`));
      row.addEventListener("click", () => choose(site));
      row.addEventListener("dblclick", () => { dialog.close(); connect(site); });
      return row;
    }));
    if (!sites().length) list.append(el("p", "server-empty", langText("Brak zapisanych serwerów.", "No saved servers.")));
  };

  const choose = (site: Site | null): void => {
    chosen = site;
    const now = site ?? { id: "", name: "", host: "", port: 21, user: "", security: "explicit" as Security, active: false, remoteDir: "", localDir: "" };
    fields.name.value = now.name; fields.host.value = now.host; fields.port.value = String(now.port); fields.user.value = now.user;
    fields.security.value = now.security; fields.active.checked = now.active; fields.remoteDir.value = now.remoteDir;
    fields.localDir.value = roots.includes(now.localDir) ? now.localDir : "";
    fields.password.value = "";
    syncCustomSelectControl(fields.security);
    syncCustomSelectControl(fields.localDir);
    passwordHint.textContent = "";
    status.textContent = "";
    if (site) void passwordInfo(site.id).then(info => {
      if (chosen?.id !== site.id) return;
      passwordHint.textContent = info.present ? (info.readable ? langText(`Hasło zapisane (…${info.lastChars}). Puste pole je zostawia.`, `A password is saved (…${info.lastChars}). An empty field keeps it.`) : langText("Zapisane hasło nie daje się odczytać na tym komputerze; wpisz je ponownie.", "The saved password cannot be read on this computer; type it again.")) : langText("Bez hasła (albo wpisz je tutaj).", "No password (or type it here).");
    }).catch(() => undefined);
    draw();
    fields.host.focus();
  };

  /** Saves what the form holds (the password sealed before it settles); false when it cannot be saved yet. */
  const save = async (): Promise<boolean> => {
    const address = readAddress(fields.host.value);
    if (!address) { status.textContent = langText("Podaj adres serwera, na przykład ftp.example.org.", "Give the address of the server, e.g. ftp.example.org."); fields.host.focus(); return false; }
    const port = Number(fields.port.value) || address.port || 21;
    const site: Site = {
      id: chosen?.id ?? siteId(), name: fields.name.value.trim() || address.host, host: address.host, port: port > 0 && port < 65536 ? port : 21,
      user: fields.user.value.trim() || address.user || "", security: fields.security.value as Security, active: fields.active.checked,
      remoteDir: fields.remoteDir.value.trim() || address.path || "", localDir: fields.localDir.value,
      // An agreement to a certificate holds for the same address only.
      ...(chosen?.trust && chosen.host === address.host && chosen.port === port ? { trust: true } : {}),
    };
    saveSite(site);
    chosen = site;
    if (fields.password.value) {
      try { await storePassword(site.id, fields.password.value); } catch (error) { status.textContent = String((error as Error).message ?? error); return false; }
      fields.password.value = "";
      choose(site);
    }
    status.textContent = langText("Zapisano.", "Saved.");
    draw();
    return true;
  };

  const remove = async (): Promise<void> => {
    if (!chosen) return;
    const site = chosen;
    if (!await appConfirm(langText(`Usunąć zapisany serwer „${site.name}” razem z jego hasłem?`, `Remove the saved server “${site.name}” with its password?`), { confirmLabel: langText("Usuń", "Remove"), primaryAction: "cancel" })) return;
    sitesStore.set({ sites: sites().filter(item => item.id !== site.id) });
    await forgetPassword(site.id);
    choose(sites()[0] ?? null);
  };

  form.addEventListener("submit", event => { event.preventDefault(); void save().then(saved => { if (saved) { dialog.close(); connect(chosen!); } }); });
  const buttons = formButtons(() => void remove(), () => dialog.close(), () => void save());
  layoutForm(form, fields, passwordHint, status, buttons);
  const side = el("div", "server-sites-side");
  side.append(list, textButton("plain-button", langText("Nowy serwer", "New server"), () => choose(null), "plus"));
  const body = el("div", "server-sites-body");
  body.append(side, form);
  const title = el("h2", "", langText("Zapisane serwery", "Saved servers"));
  dialog.append(title, body);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  choose(sites().find(site => site.id === startWith) ?? sites()[0] ?? null);
  dialog.showModal();
  themeSelect(fields.security);
  themeSelect(fields.localDir);
  fields.host.focus();
}
