/** The pages that take the place of the document: the start page, the tasks, the chat with a model, the work with the agent and with a team of agents, the map of links and the servers. One at a time, or none. Each has a button that is pressed while it is shown. */
import { $ } from "./dom";

export type PageName = "start" | "tasks" | "chat" | "code" | "team" | "map" | "servers";
export interface Page { element: string; button: string; shown?: () => void; hidden?: () => void }

const pages = new Map<PageName, Page>();
const listeners: (() => void)[] = [];
let current: PageName | null = null;

export const shownPage = (): PageName | null => current;
export function registerPage(name: PageName, page: Page): void {
  pages.set(name, page);
  $(page.button).addEventListener("click", () => showPage(current === name ? null : name));
}
export function onPageChanged(listener: () => void): void { listeners.push(listener); }

/** Shows a page, or with null the document again. */
export function showPage(name: PageName | null): void {
  if (name === current || (name && !pages.has(name))) return;
  const before = current ? pages.get(current) : undefined;
  current = name;
  document.body.classList.toggle("page-mode", !!name);
  document.body.classList.toggle("graph-mode", name === "map");
  $("layout").inert = !!name;
  for (const [key, page] of pages) {
    $(page.element).hidden = key !== name;
    $(page.button).setAttribute("aria-pressed", String(key === name));
  }
  before?.hidden?.();
  for (const listener of listeners) listener();
  if (name) pages.get(name)!.shown?.();
}
