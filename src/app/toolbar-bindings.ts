/** The optional bar with the formatting buttons above the page (off until it is asked for in the settings). */
import { $ } from "./dom";
import { snippetHooks } from "../editor/snippet-hooks";
import { insertAtCursor, prefixLine, wrapSelection } from "../editor/editing-commands";
import { snippets } from "../editor/snippets";
import { scheduleToolbarLayout } from "../layout/toolbar-layout";
import { readPreferenceFlag, writePreferenceFlag } from "../settings/preferences";

const KEY = "typenova.formatbar";

function showFormatbar(shown: boolean): void {
  $("formatbar").hidden = !shown;
  if (shown) scheduleToolbarLayout();
}

export function initToolbarBindings(): void {
  const toggle = $<HTMLInputElement>("formatbarToggle");
  toggle.checked = readPreferenceFlag(KEY, false);
  showFormatbar(toggle.checked);
  toggle.addEventListener("change", () => { writePreferenceFlag(KEY, toggle.checked); showFormatbar(toggle.checked); });
  for (const button of document.querySelectorAll<HTMLButtonElement>("#formatbar [data-wrap]")) {
    const [before, after = ""] = button.dataset.wrap!.split("|");
    button.addEventListener("click", () => wrapSelection(before, after));
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("#formatbar [data-prefix]")) button.addEventListener("click", () => prefixLine(button.dataset.prefix!));
  $("insertSnippet").addEventListener("click", () => snippetHooks.openDialog());
  $("confirmSnippet").addEventListener("click", () => {
    const value = $<HTMLSelectElement>("snippetSelect").value;
    if (!snippetHooks.insertChosen(value)) insertAtCursor("\n" + snippets[value] + "\n");
  });
  $("insertTable").addEventListener("click", () => insertAtCursor("\n| Column 1 | Column 2 |\n| --- | --- |\n| Value | Value |\n"));
  $("insertRule").addEventListener("click", () => insertAtCursor("\n---\n"));
}
