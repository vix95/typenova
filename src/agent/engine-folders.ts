/**
 * The part of the window of local models with the folders of the models: the main one, where the downloads go (the one in the data of TypeNova
 * or one the person chose), and folders of their own (other programs, other disks) that are searched too but only read. The models are kept
 * for the whole computer, not for a project: any of them serves every repository.
 */
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { chooseFolder } from "../ui/file-dialogs";
import { showToast } from "../ui/toast";
import { modelFolders, setModelFolders } from "./engine";
import { MAX_EXTRA_FOLDERS, withMain, type ModelFolders } from "./engine-model";

export interface FoldersHost {
  /** A download goes on, so the folder of the downloads does not change. */
  busy: () => boolean;
  /** The folders changed: the models are read again. */
  changed: () => Promise<void>;
}

const pickFolder = (title: string): Promise<string | null> => chooseFolder({ title });

export function foldersSection(host: FoldersHost): { element: HTMLElement; refresh: () => void } {
  const box = el("section", "code-engine-box code-engine-folders"), mainPath = el("code", "code-engine-path"), list = el("div", "code-engine-models code-engine-folder-list");
  let now: ModelFolders | null = null;

  const keep = async (main: string | null, extra: string[]): Promise<void> => {
    try {
      now = await setModelFolders(main, extra);
      draw();
      await host.changed();
    } catch (error) { showToast(String(error)); }
  };

  const change = textButton("plain-button", langText("Zmień…", "Change…"), () => void (async () => {
    const folder = await pickFolder(langText("Folder, do którego mają trafiać pobrane modele", "The folder the downloaded models go to"));
    if (folder && now) { const next = withMain(now, folder); await keep(next.main, next.extra); }
  })(), "folder");
  change.dataset.tooltip = langText("Wybierz folder, do którego trafiają pobrane modele, np. na większym dysku", "Choose the folder the downloaded models go to, e.g. on a larger disk");
  const reset = textButton("plain-button", langText("Domyślny", "Default"), () => void (async () => {
    if (now) { const next = withMain(now, null); await keep(next.main, next.extra); }
  })(), "restart");
  reset.dataset.tooltip = langText("Pobrane modele znów trafiają do folderu danych TypeNova. Wybrany folder zostaje na liście dodatkowych", "The downloaded models go to the data folder of TypeNova again. The chosen folder stays among the additional ones");
  const add = textButton("plain-button", langText("Dodaj folder…", "Add a folder…"), () => void (async () => {
    const folder = await pickFolder(langText("Folder z modelami GGUF", "A folder with GGUF models"));
    if (folder && now) await keep(now.main, [...now.extra, folder]);
  })(), "plus");
  add.dataset.tooltip = langText("Dodaj folder, w którym już masz modele GGUF, np. z LM Studio albo z innego dysku", "Add a folder where you already have GGUF models, e.g. from LM Studio or another disk");

  const mainRow = el("div", "code-engine-row");
  mainRow.append(mainPath, change, reset);
  box.append(
    el("h3", "", langText("Foldery modeli", "Model folders")),
    el("p", "muted code-provider-note", langText("Modele są wspólne dla całego komputera i każdego repozytorium. Pobrane trafiają do folderu pobierania. Modele z dodatkowych folderów są tylko odczytywane, TypeNova ich nie usuwa.", "The models are shared by the whole computer and every repository. Downloads go to the download folder. The models of the additional folders are only read, TypeNova does not remove them.")),
    el("small", "code-engine-label", langText("Folder pobierania", "Download folder")), mainRow,
    el("small", "code-engine-label", langText("Dodatkowe foldery", "Additional folders")), list, add);

  const folderRow = (folder: string): HTMLElement => {
    const row = el("div", "code-engine-folder"), words = el("code", "code-engine-path", folder);
    const drop = iconButton("close", langText(`Usuń z listy: ${folder}`, `Remove from the list: ${folder}`), () => {
      if (now) void keep(now.main, now.extra.filter(item => item !== folder));
    });
    row.append(words, drop);
    return row;
  };

  function draw(): void {
    if (!now) { mainPath.textContent = langText("Sprawdzam…", "Checking…"); return; }
    const busy = host.busy();
    mainPath.textContent = now.main ?? langText(`${now.default} (domyślny)`, `${now.default} (default)`);
    change.disabled = busy;
    reset.hidden = !now.main;
    reset.disabled = busy;
    add.disabled = now.extra.length >= MAX_EXTRA_FOLDERS;
    list.replaceChildren(...(now.extra.length ? now.extra.map(folderRow) : [el("p", "muted", langText("Brak dodatkowych folderów.", "No additional folders."))]));
  }

  modelFolders().then(folders => { now = folders; draw(); }, error => showToast(String(error)));
  draw();
  let wasBusy = false;
  // Only the folder of the downloads waits for a download to end, so the rest is drawn again only when that changes.
  return { element: box, refresh: () => { if (host.busy() !== wasBusy) { wasBusy = host.busy(); draw(); } } };
}
