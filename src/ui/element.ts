/** Small helpers for parts of the interface that are built in code. */
import { ICONS, type IconName } from "./icons";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** A button with words, and an icon before them when there is one. */
export function textButton(className: string, text: string, run: () => void, icon?: IconName): HTMLButtonElement {
  const button = el("button", className);
  button.type = "button";
  if (icon) button.innerHTML = ICONS[icon];
  button.append(el("span", "", text));
  button.addEventListener("click", run);
  return button;
}

/** A button that is only an icon; its name is read out and shown as a tooltip. */
export function iconButton(icon: IconName, name: string, run: () => void, className = "icon-button"): HTMLButtonElement {
  const button = el("button", className);
  button.type = "button";
  button.innerHTML = ICONS[icon];
  button.dataset.tooltip = name;
  button.setAttribute("aria-label", name);
  button.addEventListener("click", run);
  return button;
}

/** Grey bars in the place of what is being loaded, with a light that runs over them. `widths` are the bars of one row, in percent. They are only for the eye: the part that waits carries `aria-busy`. */
export function skeleton(rows: number, widths: readonly number[], className = ""): HTMLElement {
  const box = el("div", `skeleton ${className}`.trim());
  box.setAttribute("aria-hidden", "true");
  for (let index = 0; index < rows; index++) {
    const row = el("div", "skeleton-row");
    for (const width of widths) { const bar = el("span"); bar.style.width = `${Math.round(width * (1 - (index * 37 % 5) * .06))}%`; row.append(bar); }
    box.append(row);
  }
  return box;
}
