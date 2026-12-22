/** The whole document drawn for paper: what the worker made of the text, with the embedded notes, the diagrams and the charts drawn, in a place out of sight (some of them have to be in the document to be measured). */
import { renderChartBlock } from "../data/chart-embed";
import { renderMermaidOnPaper } from "./mermaid";
import { resolveNoteEmbeds } from "./note-embeds";

const PAPER_WIDTH = 800, IMAGES_MS = 8000;

function outOfSight(): HTMLElement {
  const holder = document.createElement("div"), page = document.createElement("article");
  holder.setAttribute("aria-hidden", "true");
  holder.inert = true;
  holder.style.cssText = `position:fixed;left:-20000px;top:0;width:${PAPER_WIDTH}px;`;
  page.className = "markdown-body paper";
  holder.append(page);
  document.body.append(holder);
  return page;
}

async function drawDiagrams(page: HTMLElement): Promise<void> {
  let number = 0;
  for (const code of Array.from(page.querySelectorAll<HTMLElement>("pre code.language-mermaid"))) {
    try {
      const figure = document.createElement("div");
      figure.className = "mermaid-container";
      figure.innerHTML = await renderMermaidOnPaper(code.textContent ?? "", `typenova-paper-${Date.now()}-${number++}`);
      code.closest("pre")!.replaceWith(figure);
    } catch (error) { console.warn("A diagram stays as its text in the export", error); }
  }
}

/** Titles that open an embedded note are buttons in the program; on paper there is nothing to press. */
function withoutButtons(page: HTMLElement): void {
  for (const title of Array.from(page.querySelectorAll(".note-embed-title"))) { const heading = document.createElement("div"); heading.className = "note-embed-title"; heading.textContent = title.textContent; title.replaceWith(heading); }
  for (const tag of Array.from(page.querySelectorAll("button.front-matter-item"))) { const item = document.createElement("span"); item.className = "front-matter-item"; item.textContent = tag.textContent; tag.replaceWith(item); }
  for (const button of Array.from(page.querySelectorAll("button"))) button.remove();
  for (const fold of Array.from(page.querySelectorAll("details"))) fold.open = true;
}

/** Draws `html` for paper, lets `use` take what it needs, and clears the place away. */
export async function onPaper<T>(html: string, use: (page: HTMLElement) => Promise<T>): Promise<T> {
  const page = outOfSight();
  try {
    page.innerHTML = html;
    await resolveNoteEmbeds(page);
    await drawDiagrams(page);
    for (const code of Array.from(page.querySelectorAll<HTMLElement>("pre code.language-chart"))) await renderChartBlock(code.closest("pre")!);
    withoutButtons(page);
    return await use(page);
  } finally { page.parentElement?.remove(); }
}

/** Waits for the pictures of a page, but not for ever: one that does not come is printed as its description. */
export async function imagesReady(page: HTMLElement): Promise<void> {
  const all = Promise.all(Array.from(page.querySelectorAll("img"), image => image.decode().catch(() => undefined)));
  await Promise.race([all, new Promise(resolve => window.setTimeout(resolve, IMAGES_MS))]);
}
