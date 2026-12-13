/** The list of all highlights in the side panel, opened from the view of the document (its menu) and from the search. */
import { $ } from "./dom";
import { openSidebarTab, setSidebarTab } from "./sidebar";
import { createHighlightBrowser } from "../editor/highlight-browser";
import { openHighlightEditor } from "../editor/highlight-dialogs";
import { langText } from "../i18n/language";

export function showHighlightsPanel(): void {
  openSidebarTab("highlights");
  $("highlightsViewHost").querySelector<HTMLInputElement>("input")?.focus();
}

function label(): void {
  $("highlightsViewBack").dataset.tooltip = langText("Wróć do dokumentu", "Back to the document");
}

export function initHighlightSidebar(): void {
  label();
  document.addEventListener("typenova:language-changed", label);
  $("highlightsViewBack").addEventListener("click", () => setSidebarTab("document"));
  $("showAllHighlights").addEventListener("click", showHighlightsPanel);
  const browser = createHighlightBrowser({ onEdit: openHighlightEditor, onCount: total => { $("highlightsViewCount").textContent = String(total); } });
  $("highlightsViewHost").append(browser.element);
}
