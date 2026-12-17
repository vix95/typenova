/**
 * The servers page: a connection to an FTP server, the open folders of this computer on the left, the server on the right, and the transfers
 * below. Files go across by dragging, by Send and Fetch, or by a double click; folders go with all they hold. A file of the server can be opened
 * in the editor: a copy is fetched, and every save sends it back.
 */
import { mkdir, readDir, rename, stat } from "@tauri-apps/plugin-fs";
import { registerPage, showPage, shownPage } from "../app/pages";
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { openTextInTab } from "../documents/file-actions";
import { loadTextFile } from "../filesystem/text-io";
import { langText } from "../i18n/language";
import { showGitMenu, type MenuEntry } from "../git-ui/git-menu";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { askForName } from "../ui/name-dialog";
import { showToast } from "../ui/toast";
import { themeSelect } from "../ui/custom-select";
import { FilePane } from "./file-pane";
import * as ftp from "./ftp-backend";
import { portField, localInside, localJoin, localParent, nameAllowed, readAddress, remoteJoin, remoteNormal, remoteParent, type Entry, type Job, type Security, type Site } from "./ftp-model";
import { openSitesDialog, saveSite, SECURITY_WORDS, sites, sitesStore } from "./ftp-sites";
import { TransferQueue } from "./transfer-queue";
import { hosting, installHosting, openHostDialog } from "./host-panel";
import { installServerSettings } from "./server-settings";
import { existingRule, QUICK_KEY, rememberAddress } from "./server-prefs";

interface Connection { session: string; host: string; user: string; secure: boolean; site: Site | null }

let connection: Connection | null = null;
let connecting = false;
/** Copies of server files open in the editor: the local copy, and where it goes back to. */
const editCopies = new Map<string, { host: string; remote: string }>();

const page = (): HTMLElement => $("serversPage");
const roots = (): string[] => documentState.projectRoots;
const rootOf = (path: string): string | undefined => roots().find(root => localInside(path, root));

// ---- The two sides

async function listLocal(path: string): Promise<Entry[]> {
  if (!rootOf(path)) throw new Error(langText("ten folder nie jest otwarty w TypeNova", "the folder is not open in TypeNova"));
  const entries = await readDir(path);
  return Promise.all(entries.filter(entry => entry.name).map(async entry => {
    try { const info = await stat(localJoin(path, entry.name)); return { name: entry.name, dir: info.isDirectory, size: info.size, modified: info.mtime ? info.mtime.getTime() : 0 }; }
    catch { return { name: entry.name, dir: entry.isDirectory, size: 0, modified: 0 }; }
  }));
}

const local = new FilePane("local", {
  list: listLocal,
  parent: path => { const root = rootOf(path); return root && localInside(localParent(path), root) && path.replace(/[\\/]+$/, "") !== root.replace(/[\\/]+$/, "") ? localParent(path) : null; },
  join: localJoin,
  typed: text => (rootOf(text.trim()) ? text.trim() : null),
  open: entries => { const folder = entries.length === 1 && entries[0].dir ? entries[0] : null; if (folder) void local.go(localJoin(local.path, folder.name)); else void send(entries); },
  menu: (event, entries) => localMenu(event, entries),
  dropped: folder => void fetch(remote.selection(), folder),
  remove: () => showToast(langText("Pliki tego komputera usuwasz w drzewie plików.", "Files of this computer are deleted in the file tree.")),
  rename: entry => void renameLocal(entry),
}, () => langText("Ten komputer", "This computer"));

const remote = new FilePane("remote", {
  list: path => { if (!connection) throw new Error(langText("brak połączenia", "not connected")); return ftp.list(connection.session, path); },
  parent: path => (path === "/" ? null : remoteParent(path)),
  join: remoteJoin,
  typed: (text, from) => (connection ? remoteNormal(text.trim(), from) : null),
  open: entries => { const folder = entries.length === 1 && entries[0].dir ? entries[0] : null; if (folder) void remote.go(remoteJoin(remote.path, folder.name)); else void fetch(entries, local.path); },
  menu: (event, entries) => remoteMenu(event, entries),
  dropped: folder => void send(local.selection(), folder),
  remove: entries => void removeRemote(entries),
  rename: entry => void renameRemote(entry),
}, () => langText("Serwer", "Server"));

const queue = new TransferQueue({
  session: () => connection?.session ?? null,
  ended: job => {
    // What lies in the shown folder, or deeper in it (a folder sent with what it holds), is read again.
    if (job.direction === "upload" && connection && job.remote.startsWith(remoteJoin(remote.path, ""))) void remote.refresh();
    if (job.direction === "download" && localInside(job.local, local.path)) void local.refresh();
  },
});

// ---- Transfers

/** Asks once what to do with files that are already at the target; null: nothing is sent. */
async function existingChoice(count: number): Promise<"overwrite" | "resume" | "skip" | null> {
  if (!count) return "overwrite";
  const rule = existingRule();
  if (rule !== "ask") return rule;
  return new Promise(resolve => {
    const dialog = el("dialog", "server-exists-dialog"), buttons = el("div", "server-site-buttons");
    dialog.setAttribute("aria-label", langText("Pliki już są", "Files are already there"));
    const answer = (value: "overwrite" | "resume" | "skip" | null) => { resolve(value); dialog.close(); };
    buttons.append(textButton("plain-button", langText("Anuluj", "Cancel"), () => answer(null)), el("span", "page-bar-gap"),
      textButton("plain-button", langText("Pomiń te pliki", "Skip these files"), () => answer("skip")),
      textButton("plain-button", langText("Dokończ (wznów)", "Finish (resume)"), () => answer("resume")),
      textButton("primary", langText("Zastąp", "Replace"), () => answer("overwrite")));
    dialog.append(el("h2", "", langText("Pliki już są w miejscu docelowym", "Files are already at the target")),
      el("p", "", langText(`${count} z wybranych plików już tam jest. Zastąpić je, dokończyć przerwane przesyłanie, czy je pominąć?`, `${count} of the chosen files are already there. Replace them, finish an interrupted transfer, or skip them?`)), buttons);
    dialog.addEventListener("cancel", () => resolve(null));
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  });
}

type Planned = Omit<Job, "id" | "done" | "speed" | "state"> & { exists: boolean };

async function planSend(entries: readonly Entry[], from: string, to: string, depth = 0): Promise<Planned[]> {
  if (!connection || depth > 32) return [];
  let there = new Set<string>();
  try { there = new Set((await ftp.list(connection.session, to)).map(entry => entry.name)); } catch { /* a new folder */ }
  const out: Planned[] = [];
  for (const entry of entries) {
    const source = localJoin(from, entry.name), target = remoteJoin(to, entry.name);
    if (entry.dir) {
      if (!there.has(entry.name)) await ftp.makeFolder(connection.session, target);
      out.push(...await planSend(await listLocal(source), source, target, depth + 1));
    } else out.push({ direction: "upload", local: source, remote: target, size: entry.size, existing: "overwrite", exists: there.has(entry.name) });
  }
  return out;
}

async function planFetch(entries: readonly Entry[], from: string, to: string, depth = 0): Promise<Planned[]> {
  if (!connection || depth > 32) return [];
  let there = new Set<string>();
  try { there = new Set((await listLocal(to)).map(entry => entry.name)); } catch { /* a new folder */ }
  const out: Planned[] = [];
  for (const entry of entries) {
    const source = remoteJoin(from, entry.name), target = localJoin(to, entry.name);
    if (entry.dir) {
      if (!there.has(entry.name)) await mkdir(target, { recursive: true });
      out.push(...await planFetch(await ftp.list(connection.session, source), source, target, depth + 1));
    } else if (!entry.link) out.push({ direction: "download", local: target, remote: source, size: entry.size, existing: "overwrite", exists: there.has(entry.name) });
  }
  return out;
}

async function enqueue(plan: () => Promise<Planned[]>): Promise<void> {
  try {
    const planned = await plan();
    // Folders made while planning are shown at once.
    void remote.refresh(); void local.refresh();
    const choice = await existingChoice(planned.filter(job => job.exists).length);
    if (!choice) return;
    queue.add(planned.filter(job => !(job.exists && choice === "skip")).map(({ exists, ...job }) => ({ ...job, existing: exists && choice === "resume" ? "resume" : "overwrite" })));
  } catch (error) { queue.log(String((error as Error).message ?? error), "error"); showToast((error as Error).message); }
}

function send(entries: readonly Entry[], to = remote.path): Promise<void> {
  if (!connection) { showToast(langText("Najpierw połącz się z serwerem.", "Connect to a server first.")); return Promise.resolve(); }
  if (!entries.length) return Promise.resolve();
  const from = local.path;
  return enqueue(() => planSend(entries, from, to));
}

function fetch(entries: readonly Entry[], to = local.path): Promise<void> {
  if (!connection || !entries.length) return Promise.resolve();
  if (!to) { showToast(langText("Otwórz folder w TypeNova, aby mieć gdzie pobrać pliki.", "Open a folder in TypeNova to have somewhere to fetch files to.")); return Promise.resolve(); }
  const from = remote.path;
  return enqueue(() => planFetch(entries, from, to));
}

// ---- Changes on either side

async function newFolder(pane: FilePane): Promise<void> {
  const name = await askForName({ title: langText("Nowy folder", "New folder"), label: langText("Nazwa folderu", "Folder name"), confirmLabel: langText("Utwórz", "Create"),
    validate: value => (!nameAllowed(value) ? langText("Nazwa nie może zawierać / ani \\.", "The name cannot contain / or \\.") : pane.entries.some(entry => entry.name === value) ? langText("Taki już jest.", "It is already there.") : null) });
  if (!name) return;
  try {
    if (pane === remote && connection) await ftp.makeFolder(connection.session, remoteJoin(remote.path, name));
    else await mkdir(localJoin(local.path, name));
    queue.log(langText(`Utworzono folder ${name}`, `Created the folder ${name}`), "ok");
    await pane.refresh();
  } catch (error) { showToast((error as Error).message ?? String(error)); queue.log(String((error as Error).message ?? error), "error"); }
}

async function askNewName(pane: FilePane, entry: Entry): Promise<string | null> {
  return askForName({ title: langText("Zmień nazwę", "Rename"), label: langText("Nowa nazwa", "New name"), initialValue: entry.name, isFileName: !entry.dir, confirmLabel: langText("Zmień", "Rename"),
    validate: value => (!nameAllowed(value) ? langText("Nazwa nie może zawierać / ani \\.", "The name cannot contain / or \\.") : value !== entry.name && pane.entries.some(other => other.name === value) ? langText("Taka nazwa już jest.", "That name is taken.") : null) });
}

async function renameRemote(entry: Entry): Promise<void> {
  const name = await askNewName(remote, entry);
  if (!name || name === entry.name || !connection) return;
  try { await ftp.renameRemote(connection.session, remoteJoin(remote.path, entry.name), remoteJoin(remote.path, name)); queue.log(langText(`Zmieniono nazwę: ${entry.name} → ${name}`, `Renamed: ${entry.name} → ${name}`), "ok"); await remote.refresh(); }
  catch (error) { showToast((error as Error).message); queue.log((error as Error).message, "error"); }
}

async function renameLocal(entry: Entry): Promise<void> {
  const name = await askNewName(local, entry);
  if (!name || name === entry.name) return;
  try { await rename(localJoin(local.path, entry.name), localJoin(local.path, name)); await local.refresh(); }
  catch (error) { showToast(String((error as Error).message ?? error)); }
}

async function removeRemote(entries: readonly Entry[]): Promise<void> {
  if (!connection || !entries.length) return;
  const folders = entries.filter(entry => entry.dir).length;
  const what = entries.length === 1 ? `„${entries[0].name}”${entries[0].dir ? langText(" z całą zawartością", " with all it holds") : ""}` : langText(`${entries.length} pozycji${folders ? ` (w tym folderów: ${folders}, z zawartością)` : ""}`, `${entries.length} items${folders ? ` (${folders} folders, with what they hold)` : ""}`);
  if (!await appConfirm(langText(`Usunąć z serwera ${what}? Tego nie można cofnąć.`, `Delete ${what} from the server? This cannot be undone.`), { confirmLabel: langText("Usuń z serwera", "Delete from the server"), primaryAction: "cancel" })) return;
  for (const entry of entries) {
    try { await ftp.removeRemote(connection.session, remoteJoin(remote.path, entry.name), entry.dir); queue.log(langText(`Usunięto ${entry.name}`, `Deleted ${entry.name}`), "ok"); }
    catch (error) { queue.log(langText(`Nie usunięto ${entry.name}: ${(error as Error).message}`, `${entry.name} was not deleted: ${(error as Error).message}`), "error"); showToast((error as Error).message); }
  }
  await remote.refresh();
}

// ---- Editing a file of the server

async function editOnServer(entry: Entry): Promise<void> {
  if (!connection || entry.dir) return;
  const remotePath = remoteJoin(remote.path, entry.name);
  try {
    const copy = await ftp.editCopyPath(connection.session, remotePath);
    queue.log(langText(`Otwieranie ${remotePath} w edytorze`, `Opening ${remotePath} in the editor`), "command");
    await ftp.transfer(connection.session, `edit-${Date.now()}`, "download", remotePath, copy, "overwrite", () => undefined);
    const loaded = await loadTextFile(copy);
    editCopies.set(copy.toLowerCase(), { host: connection.host, remote: remotePath });
    showPage(null);
    openTextInTab(copy, loaded.text, loaded);
    showToast(langText(`Każdy zapis wyśle ${entry.name} z powrotem na serwer.`, `Every save sends ${entry.name} back to the server.`));
  } catch (error) { showToast(langText(`Nie udało się otworzyć: ${(error as Error).message}`, `It could not be opened: ${(error as Error).message}`)); queue.log((error as Error).message, "error"); }
}

async function sendBackSaved(path: string): Promise<void> {
  const copy = editCopies.get(path.toLowerCase());
  if (!copy) return;
  const name = copy.remote.split("/").pop();
  if (!connection || connection.host !== copy.host) { showToast(langText(`${name} zapisano tylko tutaj: połącz się z ${copy.host}, aby go wysłać.`, `${name} was saved here only: connect to ${copy.host} to send it.`)); return; }
  try {
    await ftp.transfer(connection.session, `save-${Date.now()}`, "upload", copy.remote, path, "overwrite", () => undefined);
    queue.log(langText(`Wysłano zapisany ${copy.remote}`, `Sent the saved ${copy.remote}`), "ok");
    showToast(langText(`Wysłano ${name} na serwer.`, `${name} was sent to the server.`));
    if (remoteParent(copy.remote) === remote.path) void remote.refresh();
  } catch (error) { showToast(langText(`Nie wysłano ${name}: ${(error as Error).message}`, `${name} was not sent: ${(error as Error).message}`)); queue.log((error as Error).message, "error"); }
}

// ---- Menus

function remoteMenu(event: MouseEvent, entries: Entry[]): void {
  const one = entries.length === 1 ? entries[0] : null, connected = !!connection;
  const items: MenuEntry[] = [
    { label: langText("Pobierz", "Fetch"), icon: ICONS.arrowDown, run: () => fetch(entries), disabled: !entries.length || !local.path },
    { label: langText("Otwórz w edytorze", "Open in the editor"), icon: ICONS.edit, run: () => editOnServer(one!), disabled: !one || one.dir },
    "-",
    { label: langText("Zmień nazwę…", "Rename…"), icon: ICONS.insertText, run: () => renameRemote(one!), disabled: !one },
    { label: langText("Nowy folder…", "New folder…"), icon: ICONS.folder, run: () => newFolder(remote), disabled: !connected },
    { label: langText("Kopiuj ścieżkę", "Copy the path"), icon: ICONS.copy, run: () => navigator.clipboard.writeText(one ? remoteJoin(remote.path, one.name) : remote.path), disabled: !connected },
    { label: langText("Odczytaj ponownie", "Read again"), icon: ICONS.restart, run: () => void remote.refresh(), disabled: !connected },
    "-",
    { label: langText("Usuń z serwera…", "Delete from the server…"), icon: ICONS.trash, run: () => removeRemote(entries), disabled: !entries.length, danger: true },
  ];
  showGitMenu(document.body, event.clientX, event.clientY, items);
}

function localMenu(event: MouseEvent, entries: Entry[]): void {
  const one = entries.length === 1 ? entries[0] : null;
  const items: MenuEntry[] = [
    { label: langText("Wyślij na serwer", "Send to the server"), icon: ICONS.arrowUp, run: () => send(entries), disabled: !entries.length || !connection },
    { label: langText("Otwórz w edytorze", "Open in the editor"), icon: ICONS.edit, run: async () => { const path = localJoin(local.path, one!.name); const loaded = await loadTextFile(path); showPage(null); openTextInTab(path, loaded.text, loaded); }, disabled: !one || one.dir },
    "-",
    { label: langText("Zmień nazwę…", "Rename…"), icon: ICONS.insertText, run: () => renameLocal(one!), disabled: !one },
    { label: langText("Nowy folder…", "New folder…"), icon: ICONS.folder, run: () => newFolder(local), disabled: !local.path },
    { label: langText("Kopiuj ścieżkę", "Copy the path"), icon: ICONS.copy, run: () => navigator.clipboard.writeText(one ? localJoin(local.path, one.name) : local.path), disabled: !local.path },
    { label: langText("Odczytaj ponownie", "Read again"), icon: ICONS.restart, run: () => void local.refresh(), disabled: !local.path },
  ];
  showGitMenu(document.body, event.clientX, event.clientY, items);
}

// ---- Connecting

const quick = { host: el("input"), user: el("input"), password: el("input"), port: el("input"), security: el("select") };

const status = el("span", "server-status");
const connectButton = el("button", "primary server-connect");

async function connectTo(site: Site | null): Promise<void> {
  if (connecting) return;
  const address = site ? { host: site.host, port: site.port, user: site.user, security: site.security, path: site.remoteDir } : readAddress(quick.host.value);
  if (!address) { showToast(langText("Podaj adres serwera.", "Give the address of the server.")); quick.host.focus(); return; }
  if (connection) await disconnect();
  if (!site && rememberAddress()) try { localStorage.setItem(QUICK_KEY, JSON.stringify({ host: quick.host.value.trim(), user: quick.user.value.trim(), port: quick.port.value, security: quick.security.value })); } catch { /* not remembered */ }
  connecting = true;
  drawBar();
  const target: ftp.Target = {
    host: address.host, port: site ? site.port : Number(quick.port.value) || address.port || 21, user: site ? site.user : quick.user.value.trim() || address.user || "",
    password: site ? undefined : quick.password.value || undefined, site: site?.id, security: site ? site.security : (address.security ?? quick.security.value as Security), active: site?.active ?? false,
    trust: site?.trust ?? false,
  };
  queue.log(langText(`Łączenie z ${target.host}:${target.port}…`, `Connecting to ${target.host}:${target.port}…`), "command");
  try {
    const done = await connectTrusting(target, site);
    connection = { session: done.session, host: target.host, user: target.user, secure: done.secure, site };
    if (done.welcome) queue.log(done.welcome.trim());
    queue.log(done.secure ? langText(`Połączono z ${target.host} (szyfrowane TLS)`, `Connected to ${target.host} (TLS encrypted)`) : langText(`Połączono z ${target.host} bez szyfrowania`, `Connected to ${target.host} without encryption`), "ok");
    const start = address.path ? remoteNormal(address.path) : done.home;
    if (!await remote.go(start)) await remote.go(done.home);
    if (site?.localDir && rootOf(site.localDir)) void local.go(site.localDir);
    remote.focus();
  } catch (error) {
    queue.log(langText(`Nie udało się połączyć: ${(error as Error).message}`, `Could not connect: ${(error as Error).message}`), "error");
    remote.setNote(langText(`Nie udało się połączyć z ${target.host}: ${(error as Error).message}`, `Could not connect to ${target.host}: ${(error as Error).message}`), true);
  } finally { connecting = false; drawBar(); }
}

/** Connects; when the server's certificate is not trusted here, the person is asked once whether to go on (and a saved server remembers it). */
async function connectTrusting(target: ftp.Target, site: Site | null): Promise<ftp.Connected> {
  try { return await ftp.connect(target); } catch (error) {
    const message = (error as Error).message;
    if (target.trust || !message.startsWith("TLS:")) throw error;
    queue.log(message, "error");
    const question = langText(`Połączenie z ${target.host} jest szyfrowane, ale ten komputer nie ufa certyfikatowi serwera (${message.slice(4).trim()}). Tak bywa z serwerami, które podpisały certyfikat same. Połączyć mimo to? Szyfrowanie zostaje, ale nie ma pewności, że to właściwy serwer.`, `The connection to ${target.host} is encrypted, but this computer does not trust the server's certificate (${message.slice(4).trim()}). That happens with servers that signed their certificate themselves. Connect anyway? The encryption stays, but there is no certainty that this is the right server.`);
    if (!await appConfirm(question, { confirmLabel: langText("Ufaj i połącz", "Trust and connect"), primaryAction: "cancel" })) throw error;
    if (site) saveSite({ ...site, trust: true });
    return ftp.connect({ ...target, trust: true });
  }
}

async function disconnect(): Promise<void> {
  if (!connection) return;
  const was = connection;
  connection = null;
  queue.stopAll();
  await ftp.disconnect(was.session).catch(() => undefined);
  queue.log(langText(`Rozłączono z ${was.host}`, `Disconnected from ${was.host}`));
  remote.clear(langText("Połącz się z serwerem: wpisz adres powyżej albo wybierz zapisany serwer.", "Connect to a server: type its address above, or choose a saved server."));
  drawBar();
}

/** While a folder is shared: which, and how many are connected; a click opens the window of sharing. */
const hostState = el("button", "server-host-state");
function drawHost(): void {
  const now = hosting();
  hostState.hidden = !now;
  hostState.type = "button";
  if (!now) return;
  hostState.replaceChildren(el("span", "server-host-dot"), el("span", "", langText(`Udostępniasz · połączonych: ${now.peers}`, `Sharing · connected: ${now.peers}`)));
  hostState.dataset.tooltip = `${now.folder} → ${now.info.addresses[0]}`;
  hostState.setAttribute("aria-label", langText(`Udostępniasz ${now.folder}; połączonych: ${now.peers}`, `You share ${now.folder}; connected: ${now.peers}`));
}

function drawBar(): void {
  drawHost();
  // Without a connection the side of the server and Send have nothing to work on.
  for (const control of remote.bar.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input")) control.disabled = !connection;
  for (const control of local.bar.querySelectorAll<HTMLButtonElement>(".server-send")) control.disabled = !connection;
  connectButton.disabled = connecting;
  connectButton.replaceChildren(el("span", "", connecting ? langText("Łączenie…", "Connecting…") : connection ? langText("Rozłącz", "Disconnect") : langText("Połącz", "Connect")));
  connectButton.classList.toggle("primary", !connection);
  connectButton.classList.toggle("plain-button", !!connection);
  status.replaceChildren();
  if (connection) {
    status.insertAdjacentHTML("afterbegin", connection.secure ? '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7.5h8v6H4zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5"/></svg>' : '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7.5h8v6H4zM5.5 7.5V5a2.5 2.5 0 0 1 4.8-1"/></svg>');
    status.append(el("span", "", `${connection.site?.name ?? connection.host}${connection.secure ? "" : langText(" · bez szyfrowania", " · not encrypted")}`));
    status.dataset.secure = String(connection.secure);
  }
  for (const box of [quick.host, quick.user, quick.password, quick.port]) box.disabled = connecting;
}

function bar(): HTMLElement {
  const head = el("header", "page-bar server-bar");
  quick.host.placeholder = langText("Adres serwera", "Server address");
  quick.user.placeholder = langText("Użytkownik", "User");
  quick.password.placeholder = langText("Hasło", "Password");
  quick.port.placeholder = "21";
  quick.password.type = "password";
  portField(quick.port);
  for (const [box, words] of [[quick.host, langText("Adres serwera (np. ftp.example.org lub ftps://…)", "Server address (e.g. ftp.example.org or ftps://…)")], [quick.user, langText("Użytkownik", "User")], [quick.password, langText("Hasło", "Password")], [quick.port, langText("Port", "Port")]] as const) {
    box.setAttribute("aria-label", words); box.spellcheck = false; box.autocomplete = "off";
  }
  const chosenSecurity = quick.security.value;
  quick.security.replaceChildren(...Object.entries(SECURITY_WORDS()).map(([value, words]) => new Option(words, value)));
  if (chosenSecurity) quick.security.value = chosenSecurity;
  quick.security.setAttribute("aria-label", langText("Szyfrowanie", "Encryption"));
  if (!quick.host.value) {
    try {
      const last = JSON.parse(localStorage.getItem(QUICK_KEY) ?? "null") as { host?: string; user?: string; port?: string; security?: string } | null;
      if (last) { quick.host.value = String(last.host ?? ""); quick.user.value = String(last.user ?? ""); quick.port.value = String(last.port ?? ""); if (last.security && last.security in SECURITY_WORDS()) quick.security.value = last.security; }
    } catch { /* nothing remembered */ }
  }
  const saved = textButton("plain-button server-saved", langText("Serwery", "Servers"), () => openSitesDialog(roots(), site => void connectTo(site), connection?.site?.id), "layers");
  saved.dataset.tooltip = langText("Zapisane serwery: dodaj, zmień, połącz", "Saved servers: add, change, connect");
  const form = el("form", "server-quick");
  form.addEventListener("submit", event => { event.preventDefault(); if (connection) void disconnect(); else void connectTo(null); });
  connectButton.type = "submit";
  const choose = el("span", "server-quick-choice");
  choose.append(quick.security);
  form.append(quick.host, quick.user, quick.password, quick.port, choose, connectButton);
  const share = textButton("plain-button server-host", langText("Udostępnij folder", "Share a folder"), () => openHostDialog(), "folder");
  share.dataset.tooltip = langText("Pokaż folder tego komputera innym w sieci Wi-Fi i LAN jako serwer FTP", "Show a folder of this computer to others in the Wi-Fi and LAN network as an FTP server");
  head.append(saved, form, status, hostState, share);
  return head;
}

function draw(): void {
  page().setAttribute("aria-label", langText("Serwery", "Servers"));
  const panes = el("div", "server-panes");
  local.tools(
    textButton("quiet-button server-send", langText("Wyślij", "Send"), () => void send(local.selection()), "arrowUp"),
    iconButton("folder", langText("Nowy folder", "New folder"), () => void newFolder(local)));
  remote.tools(
    textButton("quiet-button server-fetch", langText("Pobierz", "Fetch"), () => void fetch(remote.selection()), "arrowDown"),
    iconButton("folder", langText("Nowy folder", "New folder"), () => void newFolder(remote)));
  const localTitle = el("h2", "server-side-title", langText("Ten komputer", "This computer")), remoteTitle = el("h2", "server-side-title", langText("Serwer", "Server"));
  local.element.prepend(localTitle);
  remote.element.prepend(remoteTitle);
  for (const old of local.element.querySelectorAll(".server-side-title:not(:first-child)")) old.remove();
  for (const old of remote.element.querySelectorAll(".server-side-title:not(:first-child)")) old.remove();
  panes.append(local.element, remote.element);
  page().replaceChildren(bar(), panes, queue.element);
  themeSelect(quick.security);
  local.label(); remote.label(); queue.label();
  drawBar();
}

async function shown(): Promise<void> {
  if (!local.path || !rootOf(local.path)) {
    const first = roots()[0];
    if (first) await local.go(first); else local.clear(langText("Otwórz folder w TypeNova; tutaj pokażą się jego pliki.", "Open a folder in TypeNova; its files are shown here."));
  }
  if (!connection) remote.clear(sites().length ? langText("Wybierz zapisany serwer (Serwery) albo wpisz adres powyżej.", "Choose a saved server (Servers), or type an address above.") : langText("Wpisz adres serwera powyżej i połącz się. Serwer można też zapisać (Serwery).", "Type the address of a server above and connect. A server can also be saved (Servers)."));
  (connection ? remote : quick.host.value ? local : quick.host).focus();
}

/** Shows the page and connects to a saved server (from the settings). */
export function connectToSaved(site: Site): void {
  showPage("servers");
  void connectTo(site);
}

export function installServersPage(): void {
  installHosting(drawHost, (text, kind) => queue.log(text, kind));
  hostState.addEventListener("click", () => openHostDialog());
  installServerSettings(connectToSaved);
  registerPage("servers", { element: "serversPage", button: "sidebarServersTab", shown: () => void shown() });
  draw();
  document.addEventListener("typenova:language-changed", draw);
  document.addEventListener("typenova:file-saved", event => { const path = (event as CustomEvent<{ path?: string }>).detail?.path; if (path) void sendBackSaved(path); });
  void sitesStore.ready;
  window.addEventListener("beforeunload", () => { if (connection) void ftp.disconnect(connection.session); });
  // A folder closed in TypeNova is no longer shown here.
  document.addEventListener("typenova:files-changed", () => { if (shownPage() === "servers" && local.path && !rootOf(local.path)) void shown(); });
}
