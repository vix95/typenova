/**
 * Settings › Data: where the mottos, the tasks and the sticky notes are kept (TypeNova's own memory, or a file chosen anywhere, e.g. in a repository
 * to share it), and the whole configuration of TypeNova written to one file and read back from one.
 */
import { getVersion } from "@tauri-apps/api/app";
import { chooseOpenFile, chooseSavePath as chooseTarget } from "../ui/file-dialogs";
import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { $ } from "../app/dom";
import { allStores, dataFileKey } from "../app/data-store";
import { installSettingsFile, placeSettings, settingsFile, settingsFileKind } from "./settings-file";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { DATA_LEFT_OUT, makeConfig, PENDING_KEY, readConfig } from "./config-transfer-model";

/** The stores whose place the person may choose, with their names in the settings. */
const PLACES: readonly { store: string; title: () => string; file: string }[] = [
  { store: "settings", title: () => langText("Ustawienia", "Settings"), file: "typenova-settings.json" },
  { store: "mottos", title: () => langText("Motta", "Mottos"), file: "typenova-mottos.json" },
  { store: "tasks", title: () => langText("Zadania (tablica)", "Tasks (the board)"), file: "typenova-tasks.json" },
  { store: "sticky-notes", title: () => langText("Karteczki", "Sticky notes"), file: "typenova-sticky-notes.json" },
  { store: "snippets", title: () => langText("Własne fragmenty", "Your own snippets"), file: "typenova-snippets.json" },
  { store: "servers", title: () => langText("Zapisane serwery (bez haseł)", "Saved servers (without passwords)"), file: "typenova-servers.json" },
];

/** What a place can do: the settings (kept in the program's settings) and the data stores the same way. */
interface Place { location: () => string | null; readsFile: (path: string) => Promise<"empty" | "data" | "foreign">; relocate: (path: string | null, take: "file" | "mine") => Promise<void> }

const SETTINGS_PLACE: Place = { location: settingsFile, readsFile: settingsFileKind, relocate: placeSettings };
const placeOf = (name: string): Place | undefined => (name === "settings" ? SETTINGS_PLACE : allStores.get(name));

const JSON_FILTER = [{ name: "JSON", extensions: ["json"] }];

/** Three answers for a file that already holds data: use it, write over it, or leave it. */
function askAboutFile(path: string): Promise<"file" | "mine" | null> {
  return new Promise(resolve => {
    const dialog = el("dialog", "data-place-dialog"), form = el("div", "dialog-content"), actions = el("div", "dialog-actions");
    dialog.setAttribute("aria-label", langText("Plik ma już dane", "The file already holds data"));
    const answer = (value: "file" | "mine" | null) => { resolve(value); dialog.close(); };
    actions.append(textButton("", langText("Anuluj", "Cancel"), () => answer(null)), textButton("", langText("Zastąp plik moimi danymi", "Replace the file with my data"), () => answer("mine")), textButton("primary", langText("Użyj danych z pliku", "Use the data in the file"), () => answer("file")));
    form.append(el("div", "dialog-title", langText("Plik ma już dane", "The file already holds data")), el("p", "", langText(`${path} zawiera już dane tego rodzaju. Użyć ich (na przykład zapisanych na innym komputerze), czy zastąpić je tym, co masz teraz?`, `${path} already holds data of this kind. Use it (saved on another computer, for example), or replace it with what you have now?`)), actions);
    dialog.append(form);
    dialog.addEventListener("cancel", () => resolve(null));
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function chooseFileFor(store: Place, fileName: string): Promise<void> {
  const path = await chooseTarget({ title: langText("Plik na dane", "A file for the data"), defaultPath: fileName, filters: JSON_FILTER });
  if (!path) return;
  const found = await store.readsFile(path);
  if (found === "foreign") { showToast(langText("Ten plik zawiera coś innego. Wybierz nowy plik albo plik z danymi TypeNova tego rodzaju.", "That file holds something else. Choose a new file, or a file with TypeNova data of this kind.")); return; }
  const take = found === "data" ? await askAboutFile(path) : "mine";
  if (!take) return;
  await store.relocate(path, take);
  showToast(langText(`Dane są teraz w ${path}.`, `The data is now in ${path}.`));
}

function drawPlaces(): void {
  const host = $("dataPlaces");
  host.replaceChildren(...PLACES.flatMap(place => {
    const store = placeOf(place.store);
    if (!store) return [];
    const row = el("div", "set-row data-place"), copy = el("span", "set-copy"), where = store.location();
    copy.append(el("span", "set-title", place.title()), el("span", "set-note", where ?? langText("W pamięci TypeNova na tym komputerze.", "In TypeNova's memory on this computer.")));
    const buttons = el("span", "data-place-buttons");
    const pick = textButton("plain-button", where ? langText("Inny plik…", "Another file…") : langText("Plik…", "File…"), () => void chooseFileFor(store, place.file).then(drawPlaces));
    pick.dataset.tooltip = langText("Trzymaj te dane w wybranym pliku, np. w repozytorium", "Keep this data in a file you choose, e.g. in a repository");
    pick.setAttribute("aria-label", langText(`${place.title()}: wybierz plik`, `${place.title()}: choose a file`));
    buttons.append(pick);
    if (where) {
      const back = textButton("plain-button", langText("Do pamięci TypeNova", "To TypeNova's memory"), () => void store.relocate(null, "mine").then(() => { showToast(langText("Dane są znów w pamięci TypeNova. Plik został bez zmian.", "The data is in TypeNova's memory again. The file was left as it is.")); drawPlaces(); }));
      back.setAttribute("aria-label", langText(`${place.title()}: z powrotem do pamięci TypeNova`, `${place.title()}: back to TypeNova's memory`));
      buttons.append(back);
    }
    row.dataset.store = place.store;
    row.append(copy, buttons);
    return [row];
  }));
}

// ---- The whole configuration

function localEntries(): [string, string][] {
  const entries: [string, string][] = [];
  for (let index = 0; index < localStorage.length; index++) { const key = localStorage.key(index); if (key) entries.push([key, localStorage.getItem(key) ?? ""]); }
  return entries;
}

async function exportConfig(): Promise<void> {
  const path = await chooseTarget({ title: langText("Eksportuj konfigurację", "Export the configuration"), defaultPath: `typenova-config-${new Date().toISOString().slice(0, 10)}.json`, filters: JSON_FILTER });
  if (!path) return;
  await Promise.all([...allStores.values()].map(store => store.ready));
  const data: Record<string, unknown> = {};
  for (const [name, store] of allStores) data[name] = store.get();
  const file = makeConfig(await getVersion().catch(() => ""), new Date(), localEntries(), data);
  try {
    await writeTextFile(path, `${JSON.stringify(file, null, 1)}\n`);
    showToast(langText(`Zapisano konfigurację w ${path}. Klucze API i hasła nie trafiają do pliku.`, `The configuration was saved in ${path}. API keys and passwords are not put in the file.`));
  } catch (error) { showToast(langText(`Nie udało się zapisać: ${error}`, `It could not be saved: ${error}`)); }
}

async function importConfig(): Promise<void> {
  const path = await chooseOpenFile({ title: langText("Importuj konfigurację", "Import a configuration"), filters: JSON_FILTER });
  if (!path) return;
  const file = readConfig(await readTextFile(path).catch(() => ""));
  if (!file) { showToast(langText("To nie jest plik konfiguracji TypeNova.", "That is not a TypeNova configuration file.")); return; }
  const when = file.exported ? new Date(file.exported).toLocaleString(langText("pl-PL", "en-GB")) : "?";
  if (!await appConfirm(langText(`Zastąpić bieżące ustawienia, otwarte pliki i foldery oraz dane konfiguracją z ${when}${file.app ? ` (TypeNova ${file.app})` : ""}? Klucze API i hasła zostają takie, jakie są. Okno uruchomi się ponownie.`, `Replace the current settings, open files and folders, and data with the configuration from ${when}${file.app ? ` (TypeNova ${file.app})` : ""}? API keys and passwords stay as they are. The window will start again.`), { confirmLabel: langText("Importuj", "Import"), primaryAction: "cancel" })) return;
  // A data file named in the configuration is used only when it is on this computer; otherwise the data from the configuration is kept in memory.
  const settings = { ...file.settings };
  for (const key of Object.keys(settings)) if (key.startsWith(dataFileKey("")) && !await exists(settings[key]).catch(() => false)) delete settings[key];
  for (const [name, value] of Object.entries(file.data)) {
    const store = allStores.get(name);
    if (store && !DATA_LEFT_OUT.has(name)) await store.replaceMemory(value);
  }
  localStorage.setItem(PENDING_KEY, JSON.stringify(settings));
  window.location.reload();
}

export function installDataPlaces(): void {
  installSettingsFile();
  $("configExport").addEventListener("click", () => void exportConfig());
  $("configImport").addEventListener("click", () => void importConfig());
  void Promise.all([...allStores.values()].map(store => store.ready)).then(drawPlaces);
  // Drawn again whenever the settings open, in the language of that moment.
  new MutationObserver(() => { if ($<HTMLDialogElement>("settingsDialog").open) drawPlaces(); }).observe($("settingsDialog"), { attributes: true, attributeFilter: ["open"] });
  document.addEventListener("typenova:language-changed", drawPlaces);
}
