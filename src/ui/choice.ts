/** A short list of choices written out side by side instead of in a drop-down: the native `<select data-choice>` keeps the value and its `change` event, and the buttons are drawn from its options. */
import { langText } from "../i18n/language";

const groups = new Map<HTMLSelectElement, HTMLElement>();

/** Draws the chosen option again after the value was set from the program. */
export function syncChoice(select: HTMLSelectElement): void {
  for (const button of groups.get(select)?.querySelectorAll<HTMLButtonElement>("button") ?? []) {
    const on = button.dataset.value === select.value;
    button.setAttribute("aria-checked", String(on));
    button.tabIndex = on ? 0 : -1;
  }
}

function label(select: HTMLSelectElement, group: HTMLElement): void {
  group.setAttribute("aria-label", langText(select.dataset.labelPl ?? "", select.dataset.labelEn ?? ""));
  Array.from(select.options).forEach((option, index) => {
    const button = group.children[index] as HTMLButtonElement, text = langText(option.dataset.pl ?? option.text, option.dataset.en ?? option.text);
    button.querySelector(".choice-text")!.textContent = text;
    button.setAttribute("aria-label", text);
  });
}

function choose(select: HTMLSelectElement, value: string): void {
  if (select.value === value) return;
  select.value = value;
  syncChoice(select);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function build(select: HTMLSelectElement): void {
  const group = document.createElement("div");
  group.className = "choice";
  group.dataset.for = select.id;
  group.setAttribute("role", "radiogroup");
  for (const option of Array.from(select.options)) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.value = option.value;
    button.dataset.tooltipDisabled = "true";
    button.setAttribute("role", "radio");
    const text = document.createElement("span");
    text.className = "choice-text";
    button.append(text);
    button.addEventListener("click", () => choose(select, option.value));
    group.append(button);
  }
  group.addEventListener("keydown", event => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>("button"));
    const next = buttons[(buttons.findIndex(button => button.dataset.value === select.value) + step + buttons.length) % buttons.length];
    choose(select, next.dataset.value ?? "");
    next.focus();
  });
  select.hidden = true;
  select.after(group);
  groups.set(select, group);
  label(select, group);
  syncChoice(select);
}

export function initChoices(): void {
  document.querySelectorAll<HTMLSelectElement>("select[data-choice]").forEach(build);
  document.addEventListener("typenova:language-changed", () => { for (const [select, group] of groups) { label(select, group); syncChoice(select); } });
}
