/** The window of the settings: seven sections, one at a time, and a field that shows the settings of every section that fit what is typed. */
import { $ } from "./dom";
import { langText } from "../i18n/language";
import { rank, wordsOf } from "./search-model";

const dialog = (): HTMLDialogElement => $<HTMLDialogElement>("settingsDialog");
const search = (): HTMLInputElement => $<HTMLInputElement>("settingsSearch");
const sections = (): HTMLElement[] => Array.from(dialog().querySelectorAll<HTMLElement>(".set-section"));
const buttons = (): HTMLButtonElement[] => Array.from(dialog().querySelectorAll<HTMLButtonElement>(".settings-nav [data-section]"));

let current = "look";

function showSection(name: string): void {
  current = name;
  search().value = "";
  draw();
  dialog().querySelector(".settings-page")!.scrollTop = 0;
}

/** One section as it is, or (with something typed) the rows that fit, under the names of their sections. */
function draw(): void {
  const words = wordsOf(search().value);
  let found = 0;
  for (const section of sections()) {
    const heading = section.querySelector("h2")?.textContent ?? "";
    let fitting = 0;
    for (const row of section.querySelectorAll<HTMLElement>(".set-row, .shortcut-list p")) {
      const fits = !words.length || rank(`${heading} ${row.textContent ?? ""}`, words) >= 0;
      row.classList.toggle("is-filtered", !fits);
      if (fits) fitting++;
    }
    section.hidden = words.length ? !fitting : section.dataset.section !== current;
    found += fitting;
  }
  $("settingsNothing").hidden = !words.length || found > 0;
  for (const button of buttons()) {
    if (!words.length && button.dataset.section === current) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
  }
}

export function openSettings(section = current): void {
  if (!dialog().open) dialog().showModal();
  showSection(section);
  buttons().find(button => button.dataset.section === current)?.focus({ preventScroll: true });
}

function labels(): void {
  const close = langText("Zamknij ustawienia", "Close settings");
  $("settingsClose").dataset.tooltip = close;
  $("settingsClose").setAttribute("aria-label", close);
  search().placeholder = langText("Szukaj ustawienia", "Find a setting");
  search().setAttribute("aria-label", search().placeholder);
}

export function initSettingsWindow(): void {
  // The same list as in the help, so that a shortcut is written down once.
  const shortcuts = $("shortcutsDialog").querySelector(".shortcut-list");
  if (shortcuts) $("settingsShortcuts").append(shortcuts.cloneNode(true));
  for (const button of buttons()) button.addEventListener("click", () => showSection(button.dataset.section!));
  search().addEventListener("input", draw);
  // The first Escape clears what was typed, the next one closes the window.
  search().addEventListener("keydown", event => { if (event.key === "Escape" && search().value) { event.preventDefault(); event.stopPropagation(); search().value = ""; draw(); } });
  $("settingsClose").addEventListener("click", () => dialog().close());
  labels();
  document.addEventListener("typenova:language-changed", labels);
  draw();
}
