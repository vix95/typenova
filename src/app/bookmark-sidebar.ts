/** The list of all bookmarks in the side panel, opened from the view of the document (its menu) and from the search. */
import { $ } from "./dom";
import { openSidebarTab, setSidebarTab } from "./sidebar";
import { createBookmarkBrowser } from "../editor/bookmark-browser";
import { openBookmarkEditor } from "../editor/bookmark-dialogs";
import { langText } from "../i18n/language";

export function showBookmarksPanel(): void {
  openSidebarTab("bookmarks");
  $("bookmarksViewHost").querySelector<HTMLInputElement>("input")?.focus();
}

function label(): void {
  $("bookmarksViewBack").dataset.tooltip = langText("Wróć do dokumentu", "Back to the document");
}

export function initBookmarkSidebar(): void {
  label();
  document.addEventListener("typenova:language-changed", label);
  $("bookmarksViewBack").addEventListener("click", () => setSidebarTab("document"));
  $("showAllBookmarks").addEventListener("click", showBookmarksPanel);
  const browser = createBookmarkBrowser({ onEdit: openBookmarkEditor, onCount: total => { $("bookmarksViewCount").textContent = String(total); } });
  $("bookmarksViewHost").append(browser.element);
}
