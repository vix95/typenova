/** Keeps the graph workspace under the bars at the top of the window (the title bar and the one with the Git actions). */
import { $ } from "../app/dom";

export function updateGraphWorkspaceTop() {
  const bottom = $("quickBar").getBoundingClientRect().bottom;
  document.documentElement.style.setProperty("--tn-graph-top", `${Math.max(0, bottom)}px`);
}

export function initGraphWorkspaceLayout(): void {
  if (typeof ResizeObserver !== "undefined") {
    const graphTopObserver = new ResizeObserver(updateGraphWorkspaceTop);
    graphTopObserver.observe($("topbar"));
    graphTopObserver.observe($("quickBar"));
  }
  updateGraphWorkspaceTop();
}
