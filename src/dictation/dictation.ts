/** Dictation: the microphone button of the status bar (Ctrl+Alt+M) listens, and what is said comes to the caret after each pause, like typing. The words go to the editor, or to a field with a microphone of its own while it is in view (the message field of the Code page). The host does the work (`src-tauri/src/dictation`), on this computer; the model is downloaded once, after the person agreed. */
import { Channel, invoke } from "@tauri-apps/api/core";
import { $ } from "../app/dom";
import { view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";
import { downloadModel } from "./dictation-download";
import { joinSpoken, readLanguage, type DictationLanguage } from "./dictation-model";

export const LANGUAGE_KEY = "typenova.dictation.language";
export interface ModelState { installed: boolean; size: number }
export const modelState = (): Promise<ModelState> => invoke<ModelState>("dictation_state");
export const dictationLanguage = (): DictationLanguage => readLanguage(localStorage.getItem(LANGUAGE_KEY));

type Said = { kind: "listening" | "ended" } | { kind: "hearing"; value: boolean } | { kind: "waiting"; value: number } | { kind: "text" | "problem"; value: string };

/** A field outside the editor that takes the words while it is in view, with its own microphone button. */
interface Field { field: HTMLTextAreaElement; button: HTMLButtonElement }
const fields: Field[] = [];

/** Idle; the microphone is being opened; it listens; it has stopped and the last words are being written. */
let state: "off" | "opening" | "on" | "ending" = "off";
let hearing = false, waiting = 0;
/** The dictation whose events count: those of an earlier one are late. */
let current = 0;
/** Where the words of the dictation go: a field, or the editor (null). */
let target: Field | null = null;

const shown = (element: HTMLElement): boolean => element.isConnected && element.offsetParent !== null;
const fieldInView = (): Field | null => fields.find(item => shown(item.field) && !item.field.disabled) ?? null;
const editorCanWrite = (): boolean => !document.body.classList.contains("no-document") && view.contentDOM.offsetParent !== null && !view.state.readOnly;

function stateText(): string {
  if (state === "opening") return langText("Włączam mikrofon…", "Opening the microphone…");
  if (state === "ending") return langText("Zapisuję…", "Writing…");
  if (hearing) return langText("Słucham…", "Listening…");
  return waiting ? langText("Zapisuję…", "Writing…") : langText("Mów teraz", "Speak now");
}

function drawButton(button: HTMLButtonElement, active: boolean, idle: string): void {
  const label = active ? langText("Zakończ dyktowanie (Ctrl+Alt+M)", "End the dictation (Ctrl+Alt+M)") : idle;
  button.setAttribute("aria-pressed", String(active));
  button.setAttribute("aria-label", label);
  button.dataset.tooltip = label;
  button.classList.toggle("is-hearing", active && state === "on" && hearing);
}

function draw(): void {
  const active = state !== "off";
  drawButton($("dictationToggle"), active, langText("Dyktuj (Ctrl+Alt+M)", "Dictate (Ctrl+Alt+M)"));
  $("dictationState").textContent = active ? stateText() : "";
  $("dictationState").hidden = !active;
  for (const item of fields) drawButton(item.button, active && target === item, langText("Dyktuj wiadomość (Ctrl+Alt+M)", "Dictate the message (Ctrl+Alt+M)"));
}

/** The words at the caret of a field, joined to the text around them as in the editor. */
function insertInto(field: HTMLTextAreaElement, spoken: string): void {
  const { selectionStart: from, selectionEnd: to, value } = field, end = value.indexOf("\n", to);
  const text = joinSpoken(value.slice(value.lastIndexOf("\n", from - 1) + 1, from), spoken, value.slice(to, end < 0 ? value.length : end));
  field.setRangeText(text, from, to, "end");
  field.dispatchEvent(new Event("input"));
}

function insert(into: Field | null, spoken: string): void {
  if (into) {
    if (into.field.isConnected) insertInto(into.field, spoken);
    else showToast(langText(`Nie ma gdzie wpisać: „${spoken}”`, `There is nowhere to write: “${spoken}”`));
    return;
  }
  if (!editorCanWrite()) { showToast(langText(`Nie ma gdzie wpisać: „${spoken}”`, `There is nowhere to write: “${spoken}”`)); return; }
  const { from, to } = view.state.selection.main, line = view.state.doc.lineAt(from), last = view.state.doc.lineAt(to);
  const text = joinSpoken(view.state.sliceDoc(line.from, from), spoken, view.state.sliceDoc(to, last.to));
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true, userEvent: "input.dictation" });
}

function problemText(problem: string): string {
  switch (problem) {
    case "none": return langText("Nie znaleziono mikrofonu. Podłącz go i spróbuj jeszcze raz.", "No microphone was found. Connect one and try again.");
    case "denied": return langText("System nie pozwala używać mikrofonu. Zezwól na to w ustawieniach prywatności systemu.", "The system does not allow the microphone. Allow it in the privacy settings of the system.");
    case "busy": return langText("Mikrofonu używa teraz inny program.", "Another program is using the microphone.");
    case "failed": return langText("Mikrofon przestał działać.", "The microphone stopped working.");
    default: return `${langText("Dyktowanie nie działa", "The dictation does not work")}: ${problem}`;
  }
}

function hear(mine: number, into: Field | null, said: Said): void {
  // The last words of a dictation that another one replaced are still the person's words, for the place they were said for.
  if (said.kind === "text") { insert(into, said.value); return; }
  if (mine !== current) return;
  if (said.kind === "listening") { if (state === "opening") state = "on"; }
  else if (said.kind === "hearing") hearing = said.value;
  else if (said.kind === "waiting") waiting = said.value;
  else if (said.kind === "problem") showToast(problemText(said.value));
  else { state = "off"; hearing = false; waiting = 0; }
  draw();
}

async function start(): Promise<void> {
  const into = fieldInView();
  if (!into && !editorCanWrite()) { showToast(langText("Otwórz dokument w trybie Pisanie, Źródło albo Podział, żeby dyktować.", "Open a document in the Write, Source or Split mode to dictate.")); return; }
  try { if (!(await modelState()).installed && !await downloadModel()) return; }
  catch (error) { showToast(problemText(String(error))); return; }
  // Pressed twice before the answer came: one dictation is enough.
  if (state !== "off") return;
  const mine = ++current;
  state = "opening"; hearing = false; waiting = 0; target = into;
  draw();
  try {
    const channel = new Channel<Said>();
    channel.onmessage = said => hear(mine, into, said);
    if (into) into.field.focus(); else view.focus();
    await invoke("dictation_start", { language: dictationLanguage(), onEvent: channel });
    // Ended before the host had begun: it did not know what to stop.
    if (mine === current && (state as string) === "ending") void invoke("dictation_stop");
  } catch (error) { if (mine === current) state = "off"; showToast(problemText(String(error))); }
  finally { draw(); }
}

export function stopDictation(): void {
  if (state === "off" || state === "ending") return;
  state = "ending"; hearing = false;
  void invoke("dictation_stop");
  draw();
}

export function toggleDictation(): void { if (state === "off") void start(); else stopDictation(); }

/** Gives a field outside the editor its microphone: while the field is in view, the dictation writes into it. */
export function addDictationField(field: HTMLTextAreaElement, button: HTMLButtonElement): void {
  fields.push({ field, button });
  // The caret stays in the field: the words are to come there.
  button.addEventListener("mousedown", event => event.preventDefault());
  button.addEventListener("click", toggleDictation);
  if (document.getElementById("dictationToggle")) draw();
}

export function installDictation(): void {
  const button = $("dictationToggle");
  // The caret stays in the text: the words are to come there.
  button.addEventListener("mousedown", event => event.preventDefault());
  button.addEventListener("click", toggleDictation);
  window.addEventListener("keydown", event => {
    if (event.ctrlKey && event.altKey && !event.shiftKey && !event.metaKey && event.code === "KeyM" && !document.querySelector("dialog[open]")) { event.preventDefault(); event.stopPropagation(); if (!event.repeat) toggleDictation(); }
  }, true);
  window.addEventListener("beforeunload", () => { if (state !== "off") void invoke("dictation_stop"); });
  document.addEventListener("typenova:language-changed", draw);
  draw();
}
