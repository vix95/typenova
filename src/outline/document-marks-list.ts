/** "Bookmarks and highlights" in the view of the document: what is marked in the document in use, from its beginning to its end. The lists of all files are one command away (the menu of the panel). */
import { $ } from "../app/dom";
import { documentState } from "../documents/document-state";
import { bookmarksOfFile } from "../editor/bookmarks-model";
import { getBookmarks, goToBookmark, onBookmarksChanged, titleOf } from "../editor/bookmarks";
import { view } from "../editor/editor-view";
import { highlightsOfFile } from "../editor/highlights-model";
import { getHighlights, goToHighlight, highlightExcerpt, isHighlightMissing, onHighlightsChanged } from "../editor/highlights";
import { langText } from "../i18n/language";
import { ICONS } from "../ui/icons";

export interface DocumentMark { kind: "bookmark" | "highlight"; line: number; title: string; note: string; color: string; go: () => void }

/** The marks of the document in use, in the order they stand in it. */
export function marksOfDocument(): DocumentMark[] {
  const path = documentState.currentPath;
  if (!path) return [];
  const doc = view.state.doc;
  const bookmarks = bookmarksOfFile(getBookmarks(), path).map((item): DocumentMark => ({ kind: "bookmark", line: item.line, title: titleOf(item), note: item.note, color: "", go: () => void goToBookmark(item) }));
  const highlights = highlightsOfFile(getHighlights(), path).filter(item => !isHighlightMissing(item.id)).map((item): DocumentMark => ({
    kind: "highlight", line: doc.lineAt(Math.min(item.from, doc.length)).number, title: highlightExcerpt(item, 80), note: item.note, color: item.color, go: () => void goToHighlight(item),
  }));
  return [...bookmarks, ...highlights].sort((a, b) => a.line - b.line);
}

function row(mark: DocumentMark): HTMLElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `side-row mark-row mark-${mark.kind}`;
  if (mark.color) button.dataset.color = mark.color;
  button.innerHTML = mark.kind === "bookmark" ? ICONS.bookmarkFilled : '<span class="mark-swatch" aria-hidden="true"></span>';
  const title = document.createElement("span");
  title.textContent = mark.title;
  button.append(title);
  const line = langText(`wiersz ${mark.line}`, `line ${mark.line}`);
  button.dataset.tooltip = mark.note || `${mark.title}, ${line}`;
  button.setAttribute("aria-label", `${mark.kind === "bookmark" ? langText("Zakładka", "Bookmark") : langText("Wyróżnienie", "Highlight")}: ${mark.title}, ${line}`);
  button.addEventListener("click", mark.go);
  return button;
}

function render(): void {
  const marks = marksOfDocument();
  $("documentMarks").hidden = !marks.length;
  $("documentMarksList").replaceChildren(...marks.map(row));
}

export function installDocumentMarksList(): void {
  onBookmarksChanged(render);
  onHighlightsChanged(render);
  for (const event of ["typenova:document-shown", "typenova:language-changed"]) document.addEventListener(event, render);
  render();
}
