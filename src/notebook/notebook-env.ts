/** The Python of the notebooks: which ones there are, the one chosen for a folder, and the work that prepares one: downloading Python, making an environment `.venv`, installing packages. Each piece of work shows its progress in a small window. */
import { Channel, invoke } from "@tauri-apps/api/core";
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { preferredInterpreter, type Interpreter } from "./notebook-model";

type Progress = { kind: "bytes"; done: number; total: number } | { kind: "line"; text: string };

const KEY = "typenova.notebook.python";
const remembered = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { return {}; } };
const folderKey = (folder: string) => folder.replace(/\\/g, "/").toLowerCase();

export function rememberPython(folder: string, python: string): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...remembered(), [folderKey(folder)]: python })); } catch { /* not remembered */ }
}

export async function listPythons(folder: string): Promise<Interpreter[]> {
  return invoke<Interpreter[]>("notebook_pythons", { folder });
}

/** The Python for a notebook in `folder` among those found. */
export const choosePython = (list: readonly Interpreter[], folder: string): Interpreter | undefined => preferredInterpreter(list, remembered()[folderKey(folder)]);

/** The name of a Python in a menu: its version and where it comes from. */
export function pythonName(item: Interpreter): string {
  const where = item.kind === "venv" ? (item.home?.split(/[\\/]/).slice(-2).join("/") ?? ".venv")
    : item.kind === "own" ? langText("pobrany przez TypeNova", "downloaded by TypeNova") : langText("zainstalowany", "installed");
  return `Python ${item.version} · ${where}`;
}

/** A small window that shows the lines of a piece of work while it runs, and its end. */
/** `after` runs when the work succeeded, before the window can be closed (the list of Pythons is read again there, so that it is current when the window goes). */
async function withProgress<T>(title: string, work: (channel: Channel<Progress>, say: (text: string) => void) => Promise<T>, after?: (result: T) => Promise<void>): Promise<T | null> {
  const dialog = el("dialog", "nb-work-dialog"), content = el("div", "dialog-content"), heading = el("div", "dialog-title", title);
  const bar = el("progress", "nb-work-bar"), log = el("pre", "nb-work-log"), actions = el("div", "dialog-actions");
  const close = textButton("primary", langText("Zamknij", "Close"), () => dialog.close());
  close.disabled = true;
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");
  heading.id = `nbWork${Date.now()}`;
  dialog.setAttribute("aria-labelledby", heading.id);
  actions.append(close);
  content.append(heading, bar, log, actions);
  dialog.append(content);
  // It cannot be closed while the work runs: it would go on without anyone seeing how it ends.
  dialog.addEventListener("cancel", event => { if (close.disabled) event.preventDefault(); });
  document.body.append(dialog);
  dialog.showModal();
  const say = (text: string) => { log.textContent = `${log.textContent ?? ""}${text}\n`.slice(-20_000); log.scrollTop = log.scrollHeight; };
  const channel = new Channel<Progress>();
  channel.onmessage = progress => {
    if (progress.kind === "line") say(progress.text);
    else if (progress.total) { bar.max = progress.total; bar.value = progress.done; }
  };
  let result: T | null = null;
  try {
    result = await work(channel, say);
    if (after) { say(langText("Odczytuję listę Pythonów…", "Reading the list of Pythons…")); await after(result); }
    say(langText("Gotowe.", "Done."));
  }
  catch (error) { say(`${langText("Nie udało się", "It failed")}: ${String(error)}`); heading.textContent = `${title} — ${langText("błąd", "error")}`; }
  bar.max = 1; bar.value = 1;
  close.disabled = false;
  close.focus();
  await new Promise<void>(resolve => dialog.addEventListener("close", () => { dialog.remove(); resolve(); }, { once: true }));
  return result;
}

/** Downloads the official Python into the data of TypeNova (the person agreed in the menu). Answers its path. */
export function downloadPython(after: (path: string) => Promise<void>): Promise<string | null> {
  return withProgress(langText("Pobieranie Pythona", "Downloading Python"), (channel, say) => {
    say(langText("Pobieram oficjalnego Pythona 3.12 (ok. 15 MB) do danych TypeNova…", "Downloading the official Python 3.12 (about 15 MB) into the data of TypeNova…"));
    return invoke<string>("notebook_python_download", { onProgress: channel });
  }, after);
}

/** Makes `.venv` in a folder with a Python and installs Jupyter into it, so that the notebook works as in Jupyter. Answers the python of the environment. */
export function createEnvironment(python: string, folder: string, withJupyter: boolean, after: (made: string) => Promise<void>): Promise<string | null> {
  return withProgress(langText("Nowe środowisko .venv", "New environment .venv"), async (channel, say) => {
    const made = await invoke<string>("notebook_venv_create", { python, folder, onProgress: channel });
    if (withJupyter) {
      say(langText("Instaluję Jupytera (ipykernel) i bibliotekę wykresów…", "Installing Jupyter (ipykernel) and the plotting library…"));
      await invoke("notebook_pip_install", { python: made, packages: ["ipykernel", "matplotlib"], onProgress: channel });
    }
    return made;
  }, after);
}

export function installPackages(python: string, packages: string[], after: () => Promise<void>): Promise<boolean | null> {
  return withProgress(langText("Instalowanie pakietów", "Installing packages"), async (channel, say) => {
    say(`pip install ${packages.join(" ")}`);
    await invoke("notebook_pip_install", { python, packages, onProgress: channel });
    return true;
  }, after);
}

/** Asks which packages to install; answers their names (empty when the window was closed). */
export function askForPackages(hasJupyter: boolean): Promise<string[]> {
  return new Promise(resolve => {
    const dialog = el("dialog", "nb-packages-dialog"), form = el("form", "dialog-content"), heading = el("div", "dialog-title", langText("Zainstaluj pakiety", "Install packages"));
    heading.id = `nbPackages${Date.now()}`;
    dialog.setAttribute("aria-labelledby", heading.id);
    const field = el("input");
    field.type = "text";
    field.spellcheck = false;
    field.placeholder = "numpy pandas requests";
    field.setAttribute("aria-label", langText("Nazwy pakietów, oddzielone spacją", "Names of packages, separated by spaces"));
    const preset = (label: string, names: string, checked: boolean) => {
      const row = el("label", "nb-preset"), box = el("input");
      box.type = "checkbox"; box.checked = checked; box.value = names;
      row.append(box, el("span", "", label));
      return row;
    };
    const presets = el("div", "nb-presets");
    presets.append(
      preset(langText("Jupyter (polecenia %, ! i wykresy w notatniku): ipykernel, matplotlib", "Jupyter (%, ! commands and figures in the notebook): ipykernel, matplotlib"), "ipykernel matplotlib", !hasJupyter),
      preset(langText("Analiza danych: numpy, pandas", "Data analysis: numpy, pandas"), "numpy pandas", false),
    );
    const actions = el("div", "dialog-actions"), install = el("button", "primary");
    install.type = "submit";
    install.textContent = langText("Zainstaluj", "Install");
    actions.append(textButton("plain-button", langText("Anuluj", "Cancel"), () => dialog.close()), install);
    form.append(heading, el("p", "muted", langText("Pakiety trafią do wybranego Pythona (do środowiska, gdy to .venv). Pobierane są z PyPI.", "The packages go into the chosen Python (into the environment when it is a .venv). They are downloaded from PyPI.")), presets, field, actions);
    let chosen: string[] = [];
    form.addEventListener("submit", event => {
      event.preventDefault();
      const names = [...presets.querySelectorAll<HTMLInputElement>("input:checked")].flatMap(box => box.value.split(" ")).concat(field.value.split(/[\s,]+/));
      chosen = [...new Set(names.map(name => name.trim()).filter(Boolean))];
      dialog.close();
    });
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener("close", () => { dialog.remove(); resolve(chosen); }, { once: true });
    dialog.showModal();
    field.focus();
  });
}
