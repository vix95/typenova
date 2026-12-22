/** The main window's side of the quick note (`quick.html`): it keeps what was written there, in the note of today or as a sticky note, and has the settings of the shortcut and of the icon beside the clock. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { $ } from "../app/dom";
import { isDetachedWindow } from "../app/detached-window";
import { langText } from "../i18n/language";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";
import { appendToToday } from "./daily-notes";
import { DEFAULT_SHORTCUT, quickItem, shortcutOf, shownShortcut } from "./quick-note-model";
import { keepSticky } from "./sticky-notes";

const SHORTCUT_KEY = "typenova.quick.shortcut", TRAY_KEY = "typenova.tray";
/** Empty when the person switched it off. */
const chosen = (): string => localStorage.getItem(SHORTCUT_KEY) ?? DEFAULT_SHORTCUT;

async function keep({ text, target }: { text: string; target: string }): Promise<void> {
  let problem: string | null = null;
  try {
    if (target === "sticky") await keepSticky(text.trim());
    else { const now = new Date(); problem = await appendToToday(quickItem(text, `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`)); }
  } catch (error) { problem = String(error); }
  await invoke("quick_done", { problem });
}

/** Gives the shortcut to the system; says why it cannot be used, or null. */
async function register(shortcut: string): Promise<string | null> {
  try { await invoke("quick_shortcut", { shortcut: shortcut || null }); return null; }
  catch (error) { console.warn("The shortcut of the quick note could not be used:", error); return langText("Tego skrótu używa inny program. Wybierz inny.", "Another program uses this shortcut. Choose another one."); }
}

function bindShortcut(): void {
  const field = $<HTMLInputElement>("quickShortcutInput"), problem = $("quickShortcutError"), off = $<HTMLButtonElement>("quickShortcutOff");
  const say = (text: string | null): void => { problem.textContent = text ?? ""; problem.hidden = !text; };
  const fill = (): void => { field.value = chosen() ? shownShortcut(chosen()) : ""; field.placeholder = langText("Wyłączony", "Off"); off.hidden = !chosen(); };
  const change = async (shortcut: string): Promise<void> => {
    const wrong = await register(shortcut);
    say(wrong);
    if (!wrong) localStorage.setItem(SHORTCUT_KEY, shortcut);
    fill();
  };
  field.addEventListener("keydown", event => {
    if (event.key === "Tab" || event.key === "Escape") return;
    event.preventDefault(); event.stopPropagation();
    const read = shortcutOf({ ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey, code: event.code });
    if (!read) return;
    if ("shortcut" in read) { void change(read.shortcut); return; }
    say({
      modifier: langText("Użyj co najmniej dwóch klawiszy z Ctrl, Alt, Shift i Win oraz litery.", "Use at least two of Ctrl, Alt, Shift and Win with a letter."),
      letters: langText("Ten skrót to AltGr z literą i blokowałby pisanie polskich znaków.", "This shortcut is AltGr with a letter and would stop Polish letters from being typed."),
      key: langText("Tego klawisza nie można użyć.", "This key cannot be used."),
    }[read.problem]);
  });
  off.addEventListener("click", () => { void change(""); field.focus(); });
  document.addEventListener("typenova:language-changed", fill);
  fill();
  // At the start a shortcut taken by another program is told only here, in the settings.
  if (chosen()) void register(chosen()).then(say);
}

function bindTray(): void {
  const toggle = $<HTMLInputElement>("trayToggle");
  const apply = async (): Promise<void> => {
    const on = readPreferenceFlag(TRAY_KEY, false);
    toggle.checked = on;
    try { await invoke("tray_set", { on, open: langText("Otwórz TypeNova", "Open TypeNova"), note: langText("Szybka notatka", "Quick note"), quit: langText("Zakończ", "Quit") }); }
    catch (error) { console.warn("The icon beside the clock could not be shown", error); writePreferenceFlag(TRAY_KEY, false); toggle.checked = false; }
  };
  toggle.addEventListener("change", () => { writePreferenceFlag(TRAY_KEY, toggle.checked); void apply(); });
  document.addEventListener("typenova:language-changed", () => { if (toggle.checked) void apply(); });
  void apply();
}

export const openQuickNote = (): void => void invoke("quick_show");

export function installQuickNote(): void {
  if (isDetachedWindow) return;
  void listen<{ text: string; target: string }>("quick-note", event => void keep(event.payload)).catch(() => undefined);
  bindShortcut();
  bindTray();
}
