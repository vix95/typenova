/** The window "Version history": the versions kept at the saves of this document, or of all of them. A version comes back into its open document as an edit that can be undone, or into a new unsaved one. */
import { $ } from "../app/dom";
import { view } from "../editor/editor-view";
import { basename } from "../filesystem/path-utils";
import { remapPathPrefix } from "../filesystem/project-tree-operations";
import { langText } from "../i18n/language";
import { hiddenNow } from "../privacy/incognito";
import { el, textButton } from "../ui/element";
import { documentState } from "./document-state";
import { tabForPath } from "./open-documents";
import { documentKey, type VersionMeta } from "./recovery-model";
import { listDocumentVersions, moveVersions, readVersionText } from "./recovery-store";
import { createNewTab, switchToTab } from "./tabs";

const MAX_SHOWN = 300;
let versions: VersionMeta[] = [];
let ownOnly = true;

async function restore(version: VersionMeta): Promise<void> {
  const text = await readVersionText(version.id);
  if (text === null) { $("historyList").textContent = langText("Tej wersji już nie ma.", "This version is no longer there."); return; }
  $<HTMLDialogElement>("historyDialog").close();
  const open = version.path ? tabForPath(version.path) : undefined;
  if (!open) { createNewTab(text, version.path ? basename(version.path) : langText("Odzyskana wersja.md", "Recovered version.md")); return; }
  switchToTab(open.id);
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: "input.restore" });
  view.focus();
}

function draw(): void {
  const list = $("historyList"), key = documentKey(documentState.currentPath), own = key ? versions.filter(version => documentKey(version.path) === key) : [];
  $("historyScope").hidden = !key;
  $("historyScope").setAttribute("aria-label", langText("Czyje wersje", "Whose versions"));
  const only = ownOnly && !!key, shown = only ? own : versions.filter(version => !version.path || !hiddenNow(version.path));
  $("historyOwn").setAttribute("aria-pressed", String(only));
  $("historyAll").setAttribute("aria-pressed", String(!only));
  list.replaceChildren(...shown.slice(0, MAX_SHOWN).map(version => {
    const row = el("div", "history-row"), when = new Date(version.updated).toLocaleString(langText("pl-PL", "en-US")), size = version.size < 1024 ? langText(`${version.size} znaków`, `${version.size} characters`) : `${(version.size / 1024).toFixed(1)} KB`;
    const button = textButton("", langText("Przywróć", "Restore"), () => void restore(version));
    button.setAttribute("aria-label", langText(`Przywróć wersję z ${when}`, `Restore the version of ${when}`));
    row.append(el("span", "", [only ? "" : version.path ? basename(version.path) : langText("Dokument", "Document"), when, size].filter(Boolean).join(" · ")), button);
    return row;
  }));
  if (!shown.length) list.append(el("p", "muted", only ? langText("Ten dokument nie ma jeszcze zapisanych wersji. Powstają przy zapisie.", "This document has no kept versions yet. They are made when it is saved.") : langText("Brak zapisanych wersji. Powstają przy zapisie dokumentu.", "No kept versions. They are made when a document is saved.")));
}

export async function showVersionHistory(): Promise<void> {
  ownOnly = true;
  try { versions = await listDocumentVersions(); draw(); }
  catch (error) { $("historyList").textContent = `${langText("Nie udało się odczytać historii", "Could not read version history")}: ${String(error)}`; }
  $<HTMLDialogElement>("historyDialog").showModal();
}

export function installVersionHistory(): void {
  $("historyOwn").addEventListener("click", () => { ownOnly = true; draw(); });
  $("historyAll").addEventListener("click", () => { ownOnly = false; draw(); });
  document.addEventListener("typenova:path-moved", event => {
    const { from, to } = (event as CustomEvent<{ from: string; to: string }>).detail;
    void moveVersions(path => remapPathPrefix(path, from, to)).catch(error => console.warn("The versions could not follow their document", error));
  });
}
