/**
 * Sharing a folder of this computer over FTP with the other computers of the network: the window to set it up (the folder, a user and a
 * password, reading only or also writing, the port), the addresses to give others, and a mark in the bar of the servers page while it runs.
 */
import { Channel, invoke } from "@tauri-apps/api/core";
import { documentState } from "../documents/document-state";
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { passwordInfo, storePassword } from "./ftp-backend";
import { portField } from "./ftp-model";

/** The password of the shared folder is sealed like those of the saved servers, under this id. */
const SECRET_ID = "host";
const SETTINGS_KEY = "typenova.servers.host";

interface HostEvent { kind: string; peer: string; text: string }
interface HostInfo { port: number; addresses: string[] }
interface Remembered { folder: string; user: string; write: boolean; port: number }

let info: HostInfo | null = null;
let shared: Remembered | null = null;
const peers = new Set<string>();
let changed: () => void = () => undefined;
let log: (text: string, kind?: "info" | "ok" | "error" | "command") => void = () => undefined;

export const hosting = (): { info: HostInfo; folder: string; peers: number } | null => (info && shared ? { info, folder: shared.folder, peers: peers.size } : null);

function remembered(): Remembered {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") as Partial<Remembered> | null;
    if (raw) return { folder: String(raw.folder ?? ""), user: String(raw.user ?? "typenova"), write: raw.write === true, port: Number(raw.port) || 2121 };
  } catch { /* nothing remembered */ }
  return { folder: documentState.projectRoots[0] ?? "", user: "typenova", write: false, port: 2121 };
}

/** A password that is easy to read aloud and type: letters and digits without ones that look alike. */
export function newPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(14)), value => letters[value % letters.length]).join("");
}

function describe(event: HostEvent): string {
  const who = event.peer || "?";
  const words: Record<string, string> = {
    connected: langText(`${who} łączy się z udostępnionym folderem`, `${who} connects to the shared folder`),
    left: langText(`${who} rozłączył się`, `${who} left`),
    login: langText(`${who} zalogował się jako ${event.text}`, `${who} signed in as ${event.text}`),
    refused: langText(`${who}: złe hasło (użytkownik ${event.text})`, `${who}: a wrong password (user ${event.text})`),
    sent: langText(`${who} pobrał ${event.text}`, `${who} fetched ${event.text}`),
    received: langText(`${who} wysłał ${event.text}`, `${who} sent ${event.text}`),
    removed: langText(`${who} usunął ${event.text}`, `${who} deleted ${event.text}`),
    made: langText(`${who} utworzył folder ${event.text}`, `${who} made the folder ${event.text}`),
    renamed: langText(`${who} zmienił nazwę na ${event.text}`, `${who} renamed to ${event.text}`),
  };
  return words[event.kind] ?? `${who}: ${event.text}`;
}

async function start(settings: Remembered, password: string): Promise<void> {
  const channel = new Channel<HostEvent>();
  channel.onmessage = event => {
    if (event.kind === "login") peers.add(event.peer);
    if (event.kind === "left") peers.delete(event.peer);
    log(describe(event), event.kind === "refused" ? "error" : event.kind === "connected" || event.kind === "left" ? "info" : "ok");
    changed();
  };
  info = await invoke<HostInfo>("ftp_host_start", { settings: { ...settings, password }, onEvent: channel });
  shared = settings;
  peers.clear();
  log(langText(`Udostępniono ${settings.folder} pod ${info.addresses.join(", ")}`, `Shared ${settings.folder} at ${info.addresses.join(", ")}`), "ok");
  changed();
}

export async function stopHosting(): Promise<void> {
  if (!info) return;
  await invoke("ftp_host_stop").catch(() => undefined);
  info = null; shared = null; peers.clear();
  log(langText("Folder nie jest już udostępniany.", "The folder is no longer shared."));
  changed();
}

function row(label: string, control: HTMLElement, hint = ""): HTMLElement {
  const box = el("label", "server-field");
  box.append(el("span", "server-field-label", label), control);
  if (hint) box.append(el("span", "server-field-hint", hint));
  return box;
}

/** The window of sharing: set up and start, or (while it runs) the addresses and Stop. */
export function openHostDialog(): void {
  const dialog = el("dialog", "server-host-dialog"), body = el("div", "server-host-body"), status = el("p", "server-site-status");
  status.setAttribute("role", "status");
  dialog.setAttribute("aria-label", langText("Udostępnij folder w sieci", "Share a folder in the network"));
  const draw = async (): Promise<void> => {
    const now = hosting();
    if (now) {
      const list = el("ul", "server-host-addresses");
      for (const address of now.info.addresses) {
        const item = el("li");
        item.append(el("code", "", address), iconButton("copy", langText(`Kopiuj ${address}`, `Copy ${address}`), () => void navigator.clipboard.writeText(address).then(() => showToast(langText("Skopiowano adres.", "The address was copied.")))));
        list.append(item);
      }
      body.replaceChildren(
        el("p", "", langText(`Udostępniasz ${now.folder}. Inne komputery w tej sieci łączą się pod adresem:`, `You share ${now.folder}. Other computers of this network connect at:`)), list,
        el("p", "server-field-hint", langText(`Połączonych: ${now.peers}. Bez szyfrowania: używaj tylko w sieci, której ufasz.`, `Connected: ${now.peers}. Not encrypted: use it only in a network you trust.`)),
        status, buttons(textButton("plain-button", langText("Zamknij", "Close"), () => dialog.close()), textButton("plain-button primary", langText("Zatrzymaj udostępnianie", "Stop sharing"), () => void stopHosting().then(draw), "stop")));
      return;
    }
    const settings = remembered();
    const folder = el("select"), user = el("input"), password = el("input"), port = el("input"), write = el("input");
    for (const root of documentState.projectRoots) folder.append(new Option(root, root));
    folder.value = documentState.projectRoots.includes(settings.folder) ? settings.folder : documentState.projectRoots[0] ?? "";
    user.value = settings.user; user.spellcheck = false; user.autocomplete = "off";
    password.spellcheck = false; password.autocomplete = "off";
    const stored = await passwordInfo(SECRET_ID).catch(() => null);
    password.placeholder = stored?.present && stored.readable ? langText(`zapisane (…${stored.lastChars})`, `saved (…${stored.lastChars})`) : "";
    if (!password.placeholder) password.value = newPassword();
    portField(port); port.value = String(settings.port);
    write.type = "checkbox"; write.checked = settings.write;
    const passwordRow = row(langText("Hasło (co najmniej 8 znaków)", "Password (at least 8 characters)"), password, langText("Podaj je osobom, które mają się połączyć. Puste pole zostawia zapisane hasło.", "Give it to the people who are to connect. An empty field keeps the saved one."));
    passwordRow.append(textButton("quiet-button", langText("Nowe hasło", "A new password"), () => { password.value = newPassword(); password.focus(); }, "restart"));
    const writeRow = el("label", "server-check");
    writeRow.append(write, el("span", "", langText("Pozwól wysyłać, zmieniać nazwy i usuwać (bez tego tylko pobieranie)", "Allow sending, renaming and deleting (without it, fetching only)")));
    const begin = async (): Promise<void> => {
      if (!folder.value) { status.textContent = langText("Otwórz folder w TypeNova, aby go udostępnić.", "Open a folder in TypeNova to share it."); return; }
      if (password.value && password.value.length < 8) { status.textContent = langText("Hasło musi mieć co najmniej 8 znaków.", "The password needs at least 8 characters."); return; }
      const chosen: Remembered = { folder: folder.value, user: user.value.trim() || "typenova", write: write.checked, port: Number(port.value) || 2121 };
      try {
        if (password.value) await storePassword(SECRET_ID, password.value);
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(chosen));
        await start(chosen, password.value);
        if (password.value) showToast(langText("Hasło zapisano zaszyfrowane na tym komputerze.", "The password was sealed on this computer."));
        await draw();
      } catch (error) { status.textContent = langText(`Nie udało się udostępnić: ${error}`, `It could not be shared: ${error}`); }
    };
    body.replaceChildren(
      el("p", "server-field-hint", langText("Inne komputery w tej samej sieci (Wi-Fi, kabel) zobaczą ten folder jako serwer FTP, dopóki go nie zatrzymasz. Windows może zapytać o zgodę zapory.", "Other computers of the same network (Wi-Fi, cable) see this folder as an FTP server until you stop it. Windows may ask for the firewall's permission.")),
      row(langText("Folder", "Folder"), folder), row(langText("Użytkownik", "User"), user), passwordRow, row(langText("Port", "Port"), port), writeRow, status,
      buttons(textButton("plain-button", langText("Anuluj", "Cancel"), () => dialog.close()), textButton("plain-button primary server-host-start", langText("Udostępnij", "Share"), () => void begin(), "play")));
  };
  const buttons = (...list: HTMLElement[]): HTMLElement => { const box = el("div", "server-site-buttons"); box.append(el("span", "page-bar-gap"), ...list); return box; };
  dialog.append(el("h2", "", langText("Udostępnij folder w sieci", "Share a folder in the network")), body);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  void draw().then(() => dialog.showModal());
}

export function installHosting(onChange: () => void, writeLog: typeof log): void {
  changed = onChange;
  log = writeLog;
}
