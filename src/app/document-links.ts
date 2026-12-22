/** Links to files and anchors in rendered Markdown (the preview, the reading, an embedded note): the file opens in a tab, an anchor scrolls to its place. The window itself never follows such a link, which would load the whole program again. Web addresses go to the browser in `external-links.ts`, `[[links]]` in `wiki-link-navigation.ts`. */
import { openUrl } from "@tauri-apps/plugin-opener";
import { documentState } from "../documents/document-state";
import { showFileTab } from "../documents/file-navigation";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";
import { view } from "../editor/editor-view";
import { syncPreviewToEditor } from "../editor/scroll-sync";
import { navigateToHeadingLine } from "../outline/outline";
import { footnoteDefinitions, footnoteUse } from "../preview/footnotes";
import { anchorSlug, classifyLink, headingLineOf, shownAddress, type LinkTarget } from "../writer/writer-model";

/** Opens what a link points to. A relative path is read from the folder of `sourcePath`, the document the link is in. */
export async function followDocumentLink(target: LinkTarget, sourcePath: string | null): Promise<void> {
  if (target.kind === "external") { await openUrl(target.url).catch(() => showToast(langText("Nie można otworzyć linku.", "The link could not be opened."))); return; }
  if (target.kind !== "file") return;
  const absolute = /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(target.path);
  const base = sourcePath && !sourcePath.startsWith("untitled:") ? sourcePath.replace(/[\\/][^\\/]*$/, "") : "";
  if (!absolute && !base) { showToast(langText("Zapisz dokument, żeby otwierać linki do plików.", "Save the document to open links to files.")); return; }
  const path = absolute ? target.path : `${base}/${target.path.replace(/^\.\//, "")}`;
  const result = await showFileTab(path);
  if (result !== "shown") { showToast(langText(`Nie można otworzyć pliku ${target.path}.`, `The file ${target.path} could not be opened.`)); return; }
  if (target.section) goToSection(target.section);
}

/** In the document just shown, the heading a link names after `#`; the editor goes there and the preview follows. */
function goToSection(section: string): void {
  const line = headingLineOf(view.state.doc.toString(), section);
  if (!line) { showToast(langText(`W pliku nie ma sekcji „${section}”.`, `The file has no section “${section}”.`)); return; }
  navigateToHeadingLine(line);
  syncPreviewToEditor();
}

/** From a number of a footnote to its note, and back from the note to the text. */
function goToFootnote(note: string | undefined, back: string | undefined): void {
  const lines = view.state.doc.toString().split("\n");
  const line = note ? footnoteDefinitions(lines).get(note)?.line : footnoteUse(lines, back ?? "");
  if (line) { navigateToHeadingLine(line); syncPreviewToEditor(); }
}

/** The place an anchor names. The preview draws only the blocks on screen, so there the heading is found in the document's text and the editor goes to it (the preview follows). Elsewhere it is looked for among the drawn elements: by its id, else by a heading of the same words. */
function scrollToAnchor(link: HTMLElement, id: string): void {
  let wanted = id;
  try { wanted = decodeURIComponent(id); } catch { /* a literal percent stays */ }
  if (link.closest("#preview") && !link.closest(".note-embed")) {
    const { footnote, footnoteBack } = link.dataset;
    if (footnote || footnoteBack) { goToFootnote(footnote, footnoteBack); return; }
    const line = headingLineOf(view.state.doc.toString(), wanted);
    if (line) { navigateToHeadingLine(line); syncPreviewToEditor(); }
    return;
  }
  const root = link.closest(".reading-content, .markdown-body") ?? document.body;
  const place = [...root.querySelectorAll<HTMLElement>("[id], a[name]")].find(item => item.id === wanted || item.getAttribute("name") === wanted)
    ?? [...root.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")].find(heading => anchorSlug(heading.textContent ?? "") === anchorSlug(wanted));
  if (place) place.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function onLinkClick(event: MouseEvent): void {
  if (event.defaultPrevented) return;
  if (event.type === "auxclick" && event.button !== 1) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLElement>("a[href]") : null;
  if (!link) return;
  const target = classifyLink(link.getAttribute("href") ?? "");
  if (target.kind === "external") return;
  event.preventDefault();
  if (event.type === "auxclick") return;
  if (target.kind === "anchor") { scrollToAnchor(link, target.id); return; }
  const source = link.closest<HTMLElement>("[data-source-path]")?.dataset.sourcePath ?? documentState.currentPath;
  void followDocumentLink(target, source);
}

/** The address of a link in rendered Markdown is shown as its tooltip: where a click leads, before it is made. A link that shows its address already gets none (`tooltip.ts`). */
function tellAddress(event: Event): void {
  const link = event.target instanceof Element ? event.target.closest<HTMLElement>(".markdown-body a[href], #preview a[href], .reading-content a[href], a.wikilink[data-wiki-link]") : null;
  if (!link || link.dataset.tooltip) return;
  if (link.dataset.footnoteBack !== undefined || link.classList.contains("footnote-back")) {
    const label = langText("Wróć do tekstu", "Back to the text");
    link.dataset.tooltip = label; link.setAttribute("aria-label", label);
    return;
  }
  const written = link.dataset.wikiLink ?? link.getAttribute("href") ?? "";
  link.dataset.tooltip = shownAddress(written);
}

/** Listens after every other handler (on the window, as the event bubbles), so a part that handles its own links keeps them. */
export function listenForDocumentLinks(): void {
  window.addEventListener("click", onLinkClick);
  window.addEventListener("auxclick", onLinkClick);
  // Before the tooltips hear of it.
  for (const event of ["pointerover", "focusin"]) document.addEventListener(event, tellAddress, true);
}
