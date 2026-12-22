/** The controls of the incognito mode: Settings › Privacy (on and off, the hidden projects and files), the button of the status bar, and the map drawn again. */
import { chooseFolder, chooseOpenFile } from "../ui/file-dialogs";
import { $ } from "../app/dom";
import { openSettings } from "../app/settings-nav";
import { onPageChanged, shownPage } from "../app/pages";
import { buildGraph } from "../graph-ui/indexing";
import { langText } from "../i18n/language";
import { el, iconButton } from "../ui/element";
import { addHidden, hiddenPaths, INCOGNITO_EVENT, incognitoLabel, incognitoOn, removeHidden, setIncognito } from "./incognito";

function drawList(): void {
  const host = $("incognitoList"), list = hiddenPaths();
  host.replaceChildren(...list.map(path => {
    const row = el("div", "set-row incognito-item"), copy = el("span", "set-copy");
    copy.append(el("span", "set-title incognito-path", path));
    row.append(copy, iconButton("close", langText(`Przestań ukrywać ${path}`, `Stop hiding ${path}`), () => removeHidden(path), "icon-button"));
    return row;
  }));
  if (!list.length) host.append(el("p", "set-intro", langText("Nic nie jest ukrywane. Dodaj folder albo plik.", "Nothing is hidden. Add a folder or a file.")));
}

function drawButton(): void {
  const button = $("incognitoToggle"), on = incognitoOn();
  button.setAttribute("aria-pressed", String(on));
  button.setAttribute("aria-label", incognitoLabel());
  button.dataset.tooltip = `${incognitoLabel()} · ${hiddenPaths().length ? langText("kliknij, aby przełączyć", "click to switch") : langText("kliknij, aby wybrać, co ukrywać", "click to choose what to hide")}`;
  $<HTMLInputElement>("incognitoEnabled").checked = on;
}

async function add(directory: boolean): Promise<void> {
  const picked = directory ? await chooseFolder({ title: langText("Folder do ukrywania", "A folder to hide") }) : await chooseOpenFile({ title: langText("Plik do ukrywania", "A file to hide") });
  if (picked) addHidden(picked);
}

export function installIncognitoSettings(): void {
  $("incognitoEnabled").addEventListener("change", event => setIncognito((event.target as HTMLInputElement).checked));
  $("incognitoToggle").addEventListener("click", () => {
    // With nothing to hide the mode would do nothing: first the person chooses what.
    if (!incognitoOn() && !hiddenPaths().length) { openSettings("privacy"); $("incognitoAddFolder").focus(); return; }
    setIncognito(!incognitoOn());
  });
  $("incognitoAddFolder").addEventListener("click", () => void add(true));
  $("incognitoAddFile").addEventListener("click", () => void add(false));
  // The map is drawn again when it is shown, or the next time it is.
  let mapStale = false;
  document.addEventListener(INCOGNITO_EVENT, () => { drawList(); drawButton(); if (shownPage() === "map") void buildGraph(); else mapStale = true; });
  onPageChanged(() => { if (mapStale && shownPage() === "map") { mapStale = false; void buildGraph(); } });
  document.addEventListener("typenova:language-changed", () => { drawList(); drawButton(); });
  drawList(); drawButton();
}
