/** The window of the quick note. It only takes the words down: the main window keeps them and answers (`quick-note.ts`), and until it has, the text stays here. */
import { invoke } from "@tauri-apps/api/core";
import "../styles/tokens.css";
import "../styles/fonts.css";
import "../styles/controls.css";
import "../styles/quick.css";

type Target = "daily" | "sticky";
const TARGET_KEY = "typenova.quick.target", NO_ANSWER_MS = 8000;
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const text = byId<HTMLTextAreaElement>("quickText"), problem = byId("quickProblem"), save = byId<HTMLButtonElement>("quickSave"), cancel = byId<HTMLButtonElement>("quickCancel"), targets = [...document.querySelectorAll<HTMLButtonElement>("#quickTarget button")];
let target: Target = localStorage.getItem(TARGET_KEY) === "sticky" ? "sticky" : "daily";
let waiting = 0;

const stored = (key: string): string | null => localStorage.getItem(`typenova.${key}`);
const say = (pl: string, en: string): string => (stored("language") === "pl" ? pl : en);

/** The look and the language may have changed since the window was last seen. */
function dress(): void {
  const root = document.documentElement, mode = stored("look.mode") ?? "system";
  root.lang = stored("language") === "pl" ? "pl" : "en";
  root.dataset.theme = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  root.dataset.marker = stored("look.marker") ?? "yellow";
  if (stored("look.contrast") === "true") root.dataset.contrast = "high"; else delete root.dataset.contrast;
  text.placeholder = say("Zapisz coś na szybko…", "Write something down…");
  text.setAttribute("aria-label", say("Szybka notatka", "Quick note"));
  byId("quickTarget").setAttribute("aria-label", say("Gdzie zapisać", "Where to keep it"));
  targets[0].textContent = say("Dzisiejsza notatka", "Today's note");
  targets[1].textContent = say("Karteczka", "Sticky note");
  cancel.textContent = say("Anuluj", "Cancel");
  save.textContent = say("Zapisz", "Save");
  cancel.title = "Esc"; save.title = "Ctrl+Enter";
  for (const button of targets) { const on = button.dataset.target === target; button.setAttribute("aria-checked", String(on)); button.tabIndex = on ? 0 : -1; }
  save.disabled = !text.value.trim() || waiting > 0;
}

function tell(message: string): void { problem.textContent = message; problem.hidden = !message; }

function choose(next: Target): void { target = next; localStorage.setItem(TARGET_KEY, next); dress(); }

function send(): void {
  if (!text.value.trim() || waiting) return;
  tell("");
  waiting = window.setTimeout(() => finish(say("Główne okno programu nie odpowiada. Tekst został tutaj.", "The main window does not answer. The text is still here.")), NO_ANSWER_MS);
  dress();
  void invoke("quick_save", { text: text.value, target }).catch(error => finish(String(error)));
}

function finish(message: string | null): void {
  window.clearTimeout(waiting);
  waiting = 0;
  if (message === null) text.value = "";
  tell(message ?? "");
  dress();
  if (message !== null) text.focus();
}

Object.assign(window, { quickShown: () => { dress(); text.focus(); }, quickDone: finish });
byId("quickForm").addEventListener("submit", event => { event.preventDefault(); send(); });
text.addEventListener("input", dress);
for (const button of targets) button.addEventListener("click", () => { choose(button.dataset.target as Target); text.focus(); });
byId("quickTarget").addEventListener("keydown", event => {
  if (!/^Arrow/.test(event.key)) return;
  event.preventDefault();
  choose(target === "daily" ? "sticky" : "daily");
  targets.find(button => button.dataset.target === target)?.focus();
});
// What was not kept stays for the next time.
const hide = (): void => { void invoke("quick_hide"); };
cancel.addEventListener("click", hide);
window.addEventListener("keydown", event => {
  if (event.key === "Escape") { event.preventDefault(); hide(); }
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); send(); }
});
document.addEventListener("contextmenu", event => event.preventDefault());
dress();
text.focus();
