/** A menu that opens under a button: one at a time, closed by a choice, by Escape or by a press anywhere else, and walked with the arrow keys. */
const GAP_PX = 6, EDGE_PX = 8;

/** `open(at)`: at a point of the window (a right click) instead of under the button. */
export interface PopMenu { open: (at?: { x: number; y: number }) => void; close: (focusButton?: boolean) => void; isOpen: () => boolean }

const openMenus = new Set<PopMenu>();
export function closePopMenus(): void { for (const menu of [...openMenus]) menu.close(); }

const itemsOf = (menu: HTMLElement): HTMLButtonElement[] => Array.from(menu.querySelectorAll<HTMLButtonElement>("button")).filter(button => !button.hidden && !button.disabled);

/** Puts an element under a button (or above it, when there is no room below), inside the window. */
export function placeUnder(element: HTMLElement, anchor: DOMRect, gap = GAP_PX): void {
  const { width, height } = element.getBoundingClientRect();
  const below = anchor.bottom + gap, fits = below + height <= window.innerHeight - EDGE_PX;
  element.style.left = `${Math.round(Math.max(EDGE_PX, Math.min(anchor.left, window.innerWidth - width - EDGE_PX)))}px`;
  element.style.top = `${Math.round(fits ? below : Math.max(EDGE_PX, anchor.top - gap - height))}px`;
}

export function installPopMenu(button: HTMLElement, menu: HTMLElement, beforeOpen: () => void = () => undefined): PopMenu {
  const api: PopMenu = {
    isOpen: () => !menu.hidden,
    open(at) {
      closePopMenus();
      beforeOpen();
      menu.hidden = false;
      placeUnder(menu, at ? new DOMRect(at.x, at.y, 0, 0) : button.getBoundingClientRect(), at ? 2 : GAP_PX);
      button.setAttribute("aria-expanded", "true");
      openMenus.add(api);
      itemsOf(menu)[0]?.focus({ preventScroll: true });
    },
    close(focusButton = false) {
      menu.hidden = true;
      button.setAttribute("aria-expanded", "false");
      openMenus.delete(api);
      if (focusButton) button.focus({ preventScroll: true });
    },
  };
  button.addEventListener("click", () => (api.isOpen() ? api.close() : api.open()));
  // Closed before the command runs, so that a window it opens does not give the focus back to an item that is gone.
  menu.addEventListener("click", event => { if (event.target instanceof Element && event.target.closest("button")) api.close(); }, true);
  menu.addEventListener("keydown", event => {
    const items = itemsOf(menu), at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: (at + 1) % items.length, ArrowUp: (at - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[event.key];
    // A window without items (a slider) keeps the arrows, Home and End for itself.
    if (to !== undefined && items.length) { event.preventDefault(); items[to]?.focus(); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); api.close(true); }
    else if (event.key === "Tab") api.close();
  });
  return api;
}

export function initPopMenus(): void {
  document.addEventListener("pointerdown", event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest(".pop-menu, [aria-haspopup='menu'], [aria-haspopup='dialog']")) closePopMenus();
  }, true);
  window.addEventListener("resize", closePopMenus);
  window.addEventListener("blur", closePopMenus);
}
