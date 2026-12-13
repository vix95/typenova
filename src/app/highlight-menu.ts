/** The marker button of the formatting bar, and the note icon beside a highlight. */
import { $ } from "./dom";
import { openHighlightEditor } from "../editor/highlight-dialogs";
import { onHighlightNoteClick } from "../editor/highlight-field";
import { toggleHighlight } from "../editor/highlights";
import { langText } from "../i18n/language";
import { onPreviewNoteClick } from "../preview/preview-highlights";

function label(): void {
  const button = $("toggleHighlight");
  button.dataset.tooltip = langText("Wyróżnij zaznaczenie (Ctrl+Shift+H)", "Highlight the selection (Ctrl+Shift+H)");
  button.setAttribute("aria-label", langText("Wyróżnij zaznaczenie, Ctrl+Shift+H", "Highlight the selection, Ctrl+Shift+H"));
  // In the "more" menu of the bar the button is shown by this short name.
  button.dataset.overflowText = langText("Wyróżnij zaznaczenie", "Highlight selection");
}

export function initHighlightMenu(): void {
  label();
  document.addEventListener("typenova:language-changed", label);
  onHighlightNoteClick(id => openHighlightEditor(id));
  onPreviewNoteClick(id => openHighlightEditor(id));
  $("toggleHighlight").addEventListener("click", () => { void toggleHighlight(); });
}
