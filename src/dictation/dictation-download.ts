/** The one download of the dictation: the model of speech, about 250 MB, after the person agreed. The window says what comes, from where and how much is there, and can be cancelled. */
import { Channel, invoke } from "@tauri-apps/api/core";
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { megabytes } from "./dictation-model";
import type { ModelState } from "./dictation";

export const MODEL_EVENT = "typenova:dictation-model-changed";
let open: Promise<boolean> | null = null;

function problemText(error: string): string {
  if (error === "checksum") return langText("Pobrany plik jest uszkodzony, więc go usunięto. Spróbuj jeszcze raz.", "The downloaded file is damaged, so it was removed. Try again.");
  return `${langText("Nie udało się pobrać modelu", "The model could not be downloaded")}: ${error}`;
}

/** Asks and downloads; true when the model is there. */
export function downloadModel(): Promise<boolean> { return open ??= ask().finally(() => { open = null; }); }

async function ask(): Promise<boolean> {
  const size = (await invoke<ModelState>("dictation_state")).size, total = megabytes(size);
  return new Promise(resolve => {
    const dialog = el("dialog", "dictation-dialog"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText("Dyktowanie", "Dictation"));
    title.id = "dictationTitle";
    dialog.setAttribute("aria-labelledby", title.id);
    const bar = el("progress", "code-kit-progress-bar"), told = el("p", "muted dictation-told"), problem = el("p", "dictation-problem"), actions = el("div", "dialog-actions");
    bar.max = size; bar.value = 0; bar.hidden = told.hidden = problem.hidden = true;
    bar.setAttribute("aria-label", langText("Pobieranie modelu", "Downloading the model"));
    problem.setAttribute("role", "alert");
    let installed = false, running = false;
    const begin = textButton("primary", langText(`Pobierz (${total} MB)`, `Download (${total} MB)`), () => void run());
    const run = async (): Promise<void> => {
      running = true;
      begin.disabled = true; problem.hidden = true; bar.hidden = told.hidden = false;
      const show = (done: number): void => { bar.value = done; told.textContent = langText(`${megabytes(done)} z ${total} MB`, `${megabytes(done)} of ${total} MB`); };
      show(0);
      const progress = new Channel<number>();
      progress.onmessage = show;
      try { installed = await invoke<boolean>("dictation_download", { onProgress: progress }); dialog.close(); }
      catch (error) { problem.textContent = problemText(String(error)); problem.hidden = false; bar.hidden = told.hidden = true; begin.disabled = false; begin.querySelector("span")!.textContent = langText("Spróbuj ponownie", "Try again"); }
      finally { running = false; document.dispatchEvent(new CustomEvent(MODEL_EVENT)); }
    };
    actions.append(textButton("", langText("Anuluj", "Cancel"), () => dialog.close()), begin);
    content.append(title,
      el("p", "", langText(`Program zapisze to, co mówisz, po polsku i po angielsku. Potrzebuje do tego modelu mowy (${total} MB), który pobierze raz z serwisu huggingface.co.`, `The program writes down what you say, in Polish and in English. For that it needs a model of speech (${total} MB), which it downloads once from huggingface.co.`)),
      el("p", "muted", langText("Potem wszystko dzieje się na tym komputerze: dźwięk nie jest nigdzie wysyłany ani zapisywany. Model usuniesz w Ustawieniach › Pisanie.", "After that everything happens on this computer: the sound is not sent anywhere nor saved. You can remove the model in Settings › Writing.")),
      bar, told, problem, actions);
    dialog.append(content);
    dialog.addEventListener("close", () => { if (running) void invoke("dictation_download_cancel"); dialog.remove(); resolve(installed); });
    document.body.append(dialog);
    dialog.showModal();
    begin.focus();
  });
}
