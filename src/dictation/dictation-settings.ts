/** Settings › Writing › Dictation: the language that is spoken, and the model (download, remove). */
import { invoke } from "@tauri-apps/api/core";
import { $ } from "../app/dom";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { showToast } from "../ui/toast";
import { dictationLanguage, installDictation, LANGUAGE_KEY, modelState } from "./dictation";
import { downloadModel, MODEL_EVENT } from "./dictation-download";
import { megabytes, readLanguage } from "./dictation-model";

async function drawModel(): Promise<void> {
  const { installed, size } = await modelState(), total = megabytes(size);
  $("dictationModelNote").textContent = installed
    ? langText(`Pobrany, zajmuje ${total} MB. Dźwięk nie opuszcza tego komputera.`, `Downloaded, it takes ${total} MB. The sound does not leave this computer.`)
    : langText(`Nie jest pobrany (${total} MB). Pobierzesz go tu albo przy pierwszym dyktowaniu.`, `Not downloaded (${total} MB). Download it here or when you first dictate.`);
  const button = $("dictationModelButton");
  button.dataset.installed = String(installed);
  button.querySelector("span")!.textContent = installed ? langText("Usuń model", "Remove the model") : langText("Pobierz", "Download");
}

async function changeModel(): Promise<void> {
  if ($("dictationModelButton").dataset.installed !== "true") { await downloadModel(); return; }
  if (!await appConfirm(langText("Usunąć model dyktowania? Pobierzesz go znowu, gdy będzie potrzebny.", "Remove the model of the dictation? You can download it again when you need it."), { confirmLabel: langText("Usuń", "Remove") })) return;
  try { await invoke("dictation_remove"); } catch (error) { showToast(`${langText("Nie udało się usunąć modelu", "The model could not be removed")}: ${String(error)}`); }
  document.dispatchEvent(new CustomEvent(MODEL_EVENT));
}

export function installDictationSettings(): void {
  installDictation();
  const select = $<HTMLSelectElement>("dictationLanguageSelect"), draw = (): void => void drawModel().catch(error => console.warn("Could not read the state of the dictation", error));
  select.value = dictationLanguage();
  select.addEventListener("change", () => localStorage.setItem(LANGUAGE_KEY, readLanguage(select.value)));
  $("dictationModelButton").addEventListener("click", () => void changeModel());
  for (const event of [MODEL_EVENT, "typenova:language-changed"]) document.addEventListener(event, draw);
  draw();
}
