/** Dragging a card to another place or stage with the pointer. Pointer events, not the drag and drop of the page, which the web view of the system loses now and then. Escape gives up. */

const THRESHOLD_PX = 6, EDGE_PX = 36, SCROLL_PX = 12;

interface Drag { card: HTMLElement; ghost: HTMLElement | null; pointer: number; startX: number; startY: number; x: number; y: number; frame: number }

/** Installed once on the page, whose content is drawn again and again. `root` holds lists `[data-stage]` with cards `[data-task]`. `onDrop` gets the stage and the card the task goes before (null: the end). */
export function installCardDrag(root: HTMLElement, onDrop: (task: string, stage: string, before: string | null) => void): void {
  const mark = document.createElement("div");
  mark.className = "task-drop-mark";
  let drag: Drag | null = null, quietClick = false;

  const target = (x: number, y: number): { list: HTMLElement; before: HTMLElement | null } | null => {
    // Anywhere in a column counts, also its heading and the empty place under the cards.
    const column = [...root.querySelectorAll<HTMLElement>(".task-stage")].find(item => { const box = item.getBoundingClientRect(); return x >= box.left && x <= box.right && y >= box.top - 40 && y <= box.bottom + 40; });
    const list = column?.querySelector<HTMLElement>("[data-stage]");
    if (!list) return null;
    const cards = [...list.querySelectorAll<HTMLElement>("[data-task]")].filter(card => card !== drag?.card);
    return { list, before: cards.find(card => { const box = card.getBoundingClientRect(); return y < box.top + box.height / 2; }) ?? null };
  };

  const paint = (): void => {
    if (!drag?.ghost) return;
    drag.ghost.style.transform = `translate(${drag.x - drag.startX}px, ${drag.y - drag.startY}px)`;
    const place = target(drag.x, drag.y);
    if (place) place.list.insertBefore(mark, place.before ?? place.list.querySelector(".task-add"));
    else mark.remove();
  };

  /** Near an edge the board or the column under the pointer scrolls by itself. */
  const scroll = (): void => {
    if (!drag?.ghost) return;
    const { x, y } = drag, stages = root.querySelector(".task-stages"), list = target(x, y)?.list;
    if (stages) { const box = stages.getBoundingClientRect(); if (x < box.left + EDGE_PX) stages.scrollLeft -= SCROLL_PX; else if (x > box.right - EDGE_PX) stages.scrollLeft += SCROLL_PX; }
    if (list) { const box = list.getBoundingClientRect(); if (y < box.top + EDGE_PX) list.scrollTop -= SCROLL_PX; else if (y > box.bottom - EDGE_PX) list.scrollTop += SCROLL_PX; }
    paint();
    drag.frame = requestAnimationFrame(scroll);
  };

  const begin = (): void => {
    const { card } = drag!, box = card.getBoundingClientRect(), ghost = card.cloneNode(true) as HTMLElement;
    ghost.className += " task-ghost";
    ghost.removeAttribute("data-task");
    Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    document.body.append(ghost);
    drag!.ghost = ghost;
    card.classList.add("is-dragging");
    document.body.classList.add("task-dragging");
    drag!.frame = requestAnimationFrame(scroll);
  };

  const end = (dropped: boolean): void => {
    if (!drag) return;
    const { card, ghost, x, y, frame } = drag, place = dropped && ghost ? target(x, y) : null;
    cancelAnimationFrame(frame);
    drag = null;
    ghost?.remove();
    mark.remove();
    card.classList.remove("is-dragging");
    document.body.classList.remove("task-dragging");
    if (!ghost) return;
    // The release of a drag is followed by a click on the card, which would open it.
    quietClick = true;
    window.setTimeout(() => { quietClick = false; }, 0);
    if (place) onDrop(card.dataset.task!, place.list.dataset.stage!, place.before?.dataset.task ?? null);
  };

  root.addEventListener("pointerdown", event => {
    const card = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-task]") : null;
    if (!card || event.button !== 0 || !event.isPrimary || event.pointerType === "touch") return;
    drag = { card, ghost: null, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, frame: 0 };
  });
  document.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.ghost) { if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < THRESHOLD_PX) return; begin(); }
    event.preventDefault();
    paint();
  });
  document.addEventListener("pointerup", event => { if (drag && event.pointerId === drag.pointer) end(true); });
  document.addEventListener("pointercancel", event => { if (drag && event.pointerId === drag.pointer) end(false); });
  document.addEventListener("keydown", event => { if (event.key === "Escape" && drag?.ghost) { event.preventDefault(); event.stopPropagation(); end(false); } }, true);
  root.addEventListener("click", event => { if (quietClick) { event.preventDefault(); event.stopPropagation(); quietClick = false; } }, true);
}
