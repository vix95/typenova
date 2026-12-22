/** The document shown as slides over the whole window: F5 (outside the tree), the TypeNova menu or the search. Each slide is drawn like the preview (code, formulas, diagrams, pictures); the arrows, Space and Page Up / Page Down go between them, Home and End to the first and the last, Esc ends. */
import { documentState } from "../documents/document-state";
import { view } from "../editor/editor-view";
import { isMarkdownPath } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { decorateCodeBlocks, resolveLocalImages } from "./code-blocks";
import { observeMermaid, renderMermaidBlock } from "./mermaid";
import { ensurePreviewFallbackRenderer } from "./preview-fallback";
import { splitSlides } from "./slides-model";

const NEXT = new Set(["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"]), PREVIOUS = new Set(["ArrowLeft", "ArrowUp", "PageUp", "Backspace"]);

function drawSlide(stage: HTMLElement, markdown: string, path: string | null): void {
  const content = el("div", "markdown-body slide-content");
  content.innerHTML = ensurePreviewFallbackRenderer().render(markdown, {});
  resolveLocalImages(content, path);
  decorateCodeBlocks(content);
  stage.replaceChildren(content);
  observeMermaid(content);
  for (const pre of Array.from(content.querySelectorAll<HTMLElement>("pre"))) if (pre.querySelector("code.language-mermaid")) void renderMermaidBlock(pre);
}

/** Shows the open document as slides, from the slide the caret is in. */
export function startSlides(): void {
  if (document.querySelector("dialog.slides-dialog")) return;
  const path = documentState.currentPath, name = path ?? documentState.untitledLabel;
  if (!isMarkdownPath(name)) { showToast(langText("Slajdy są dla dokumentów Markdown.", "Slides are for Markdown documents.")); return; }
  const text = view.state.doc.toString(), slides = splitSlides(text);
  if (!slides.length) { showToast(langText("Dokument jest pusty.", "The document is empty.")); return; }
  // The slide that holds the caret: the one whose text the caret's line begins in.
  const caretLine = view.state.doc.lineAt(view.state.selection.main.head).text.trim();
  let index = Math.max(0, caretLine ? slides.findIndex(slide => slide.includes(caretLine)) : 0);
  const dialog = el("dialog", "slides-dialog"), stage = el("div", "slide-stage"), foot = el("div", "slide-foot"), count = el("span", "slide-count"), bar = el("span", "slide-progress"), fill = el("span");
  dialog.setAttribute("aria-label", langText("Pokaz slajdów", "Slide show"));
  stage.setAttribute("aria-live", "polite");
  bar.setAttribute("aria-hidden", "true");
  bar.append(fill);
  const go = (to: number): void => {
    index = Math.max(0, Math.min(slides.length - 1, to));
    drawSlide(stage, slides[index], path);
    count.textContent = `${index + 1} / ${slides.length}`;
    fill.style.width = `${((index + 1) / slides.length) * 100}%`;
    previous.disabled = index === 0; next.disabled = index === slides.length - 1;
  };
  const previous = iconButton("chevronLeft", langText("Poprzedni slajd", "Previous slide"), () => go(index - 1), "plain-button slide-button");
  const next = iconButton("chevronRight", langText("Następny slajd", "Next slide"), () => go(index + 1), "plain-button slide-button");
  foot.append(count, bar, previous, next, textButton("plain-button slide-button", "Esc", () => dialog.close(), "close"));
  const end = foot.lastElementChild as HTMLElement;
  end.setAttribute("aria-label", langText("Zakończ pokaz", "End the show"));
  end.dataset.tooltip = langText("Zakończ pokaz (Esc)", "End the show (Esc)");
  dialog.append(stage, foot);
  dialog.addEventListener("keydown", event => {
    if (event.target instanceof HTMLButtonElement && (event.key === " " || event.key === "Enter")) return;
    if (NEXT.has(event.key)) go(index + 1);
    else if (PREVIOUS.has(event.key)) go(index - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(slides.length - 1);
    else return;
    event.preventDefault();
  });
  dialog.addEventListener("close", () => { dialog.remove(); view.focus(); });
  document.body.append(dialog);
  dialog.showModal();
  go(index);
  dialog.focus();
}
