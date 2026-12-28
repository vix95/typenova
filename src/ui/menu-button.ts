/** A button with a menu that is made when it opens, for commands that depend on the moment. */
import { ICONS } from "./icons";
import { el } from "./element";
import { installPopMenu, type PopMenu } from "./pop-menu";

export interface MenuItem { label: string; run: () => void; /** For a choice: whether it is the one in use. */ checked?: boolean; danger?: boolean; disabled?: boolean }

const menus = new WeakMap<HTMLElement, PopMenu>();

/** Gives `button` a menu. The menu is put beside the button, so it goes away with it. */
export function menuButton(button: HTMLButtonElement, name: string, items: () => (MenuItem | null)[]): HTMLElement {
  const holder = el("span", "menu-holder"), menu = el("div", "pop-menu");
  menu.hidden = true;
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", name);
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  holder.append(button, menu);
  menus.set(holder, installPopMenu(button, menu, () => { const list = items(), marked = list.some(item => item?.checked !== undefined); menu.replaceChildren(...list.map(item => {
    if (!item) return el("hr");
    const entry = el("button", item.danger ? "danger" : "");
    entry.type = "button";
    entry.disabled = !!item.disabled;
    entry.setAttribute("role", item.checked === undefined ? "menuitem" : "menuitemradio");
    if (item.checked !== undefined) entry.setAttribute("aria-checked", String(item.checked));
    // In a menu with a mark all the words begin at the same place.
    if (marked) entry.innerHTML = item.checked ? ICONS.check : ICONS.blank;
    entry.append(el("span", "", item.label));
    entry.addEventListener("click", item.run);
    return entry;
  })); }));
  return holder;
}

/** Opens the menu of a `menuButton` where the person clicked with the right button; from the keyboard (no point) under its button. */
export function openMenuAt(holder: HTMLElement, event: MouseEvent): void {
  const menu = menus.get(holder);
  if (!menu) return;
  event.preventDefault();
  menu.open(event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined);
}
