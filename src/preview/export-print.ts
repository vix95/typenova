/** HTML export and printing of the rendered document. */
import { previewRequest } from "./preview-request";
import { exists, readFile, writeFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { normalizeLocalImagePath, basename } from "../filesystem/path-utils";
import { $ } from "../app/dom";
import { printArea } from "../app/workspace-dom";
import { documentState } from "../documents/document-state";
import { removeHiddenLines } from "../documents/section-ranges";
import { sectionVisibility } from "../documents/section-visibility";
import { view } from "../editor/editor-view";
import { langText } from "../i18n/language";
import { resolveLocalImages } from "./code-blocks";
import { imagesReady, onPaper } from "./export-figures";
import { stylesFor } from "./export-styles";
import { findProjectFile } from "../project/file-name-index";
import { appAlert } from "../ui/dialogs";
import { chooseSavePath } from "../ui/file-dialogs";
import { showToast } from "../ui/toast";

async function renderFullDocument(): Promise<string> {
  const worker = new Worker(new URL("../preview.worker.ts", import.meta.url), { type: "module" });
  // Hidden sections are left out of print and export, whether or not they are currently shown in the editor.
  const text = removeHiddenLines(view.state.doc.toString(), sectionVisibility.ranges);
  return await new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => { worker.terminate(); reject(new Error("Przekroczono czas renderowania dokumentu.")); }, 120000);
    worker.addEventListener("message", (event: MessageEvent) => { if (event.data.action !== "all") return; clearTimeout(timer); worker.terminate(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data.html as string); }, { once: true });
    worker.addEventListener("error", (event: ErrorEvent) => { clearTimeout(timer); worker.terminate(); reject(new Error(event.message)); }, { once: true });
    worker.postMessage({ id: 1, action: "all", text: previewRequest(text).text, revision: documentState.docRevision, mode: previewRequest(text).mode, language: document.documentElement.lang === "en" ? "en" : "pl" });
  });
}
function mimeForImage(path: string) { const name = path.split(/[\/\\]/).pop() || path; const ext = name.split(".").pop()?.toLowerCase(); return ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp", avif: "image/avif", ico: "image/x-icon", tif: "image/tiff", tiff: "image/tiff" } as Record<string, string>)[ext || ""] || "application/octet-stream"; }
function bytesToBase64(bytes: Uint8Array) { let binary = ""; const chunk = 0x8000; for (let i = 0; i < bytes.length; i += chunk)binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length))); return btoa(binary); }
/** Puts the pictures of the page into it as data; one that cannot be read is marked. */
async function inlineLocalImages(page: HTMLElement): Promise<void> {
  const images = Array.from(page.querySelectorAll<HTMLImageElement>("img"));
  const base = documentState.currentPath ? documentState.currentPath.replace(/[\\/][^\\/]*$/, "") : null;
  await Promise.all(images.map(async img => {
    const src = img.getAttribute("src") || "";
    // An image of an embedded note is already resolved beside that note (its path is kept); other web addresses stay as they are.
    if (!src || /^(data:|blob:|#)/i.test(src) || (/^https?:/i.test(src) && !img.dataset.localPath)) return;
    if (!base) { img.dataset.exportWarning = "no-document-path"; return; }
    try {
      const rawPath = src.replace(/^file:\/\//, "").split(/[?#]/, 1)[0];
      const clean = decodeURIComponent(rawPath);
      let path = img.dataset.localPath || (/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(clean) ? clean : `${base}/${clean.replace(/^\.\//, "")}`);
      // `![[logo.png]]` that is not beside the note: wherever the project has it, as the preview finds it.
      if (!img.dataset.localPath && img.dataset.embed && !(await exists(normalizeLocalImagePath(path)).catch(() => true))) path = (await findProjectFile(img.dataset.embed, documentState.currentPath ?? "")) ?? path;
      const bytes = await readFile(normalizeLocalImagePath(path));
      img.setAttribute("src", `data:${mimeForImage(path)};base64,${bytesToBase64(bytes)}`);
    } catch (error) { console.warn("Nie udało się osadzić obrazu w eksporcie:", src, error); img.dataset.exportWarning = "image-not-embedded"; }
  }));
}
const titleOfDocument = (): string => documentState.currentPath ? basename(documentState.currentPath).replace(/\.(md|ipynb)$/i, "") : "TypeNova";

/** The document as one HTML file that looks like the preview in the light look: styles, fonts of formulas, pictures, diagrams and charts are inside. */
async function standalonePage(): Promise<{ html: string; missing: boolean }> {
  return onPaper(await renderFullDocument(), async page => {
    await inlineLocalImages(page);
    const styles = await stylesFor(page), missing = page.querySelector("[data-export-warning]") !== null;
    for (const element of Array.from(page.querySelectorAll("[data-local-path], [data-tooltip]"))) { element.removeAttribute("data-local-path"); element.removeAttribute("data-tooltip"); }
    const title = titleOfDocument().replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);
    const own = "html{background:#fff}body{margin:0;background:#fff;color:var(--ink);font:16px/1.7 var(--tn-font-ui,system-ui),system-ui,sans-serif}.markdown-body.paper{box-sizing:border-box;max-width:900px;margin:0 auto;padding:40px 24px;background:none}.paper .mermaid-container svg,.paper img{max-width:100%;height:auto}@media print{.markdown-body.paper{padding:0}pre,table,figure,.mermaid-container,.chart-container{break-inside:avoid}}";
    return { missing, html: `<!doctype html><html lang="${document.documentElement.lang || "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>${styles.replace(/<\/style/gi, "<\\/style")}${own}</style></head><body>${page.outerHTML}</body></html>` };
  });
}

export async function exportHtml(): Promise<void> {
  const status = $("statusText");
  try {
    status.textContent = langText("Przygotowywanie eksportu…", "Preparing export…");
    const { html, missing } = await standalonePage();
    const destination = await chooseSavePath({ defaultPath: `${titleOfDocument()}.html`, filters: [{ name: "HTML", extensions: ["html"] }] });
    if (!destination) { status.textContent = ""; return; }
    await writeTextFile(destination, html);
    showToast(`${missing ? langText("Eksport HTML zakończony, ale nie udało się osadzić części obrazów", "HTML export completed, but some images could not be embedded") : langText("Eksport HTML zakończony. Wszystko jest w jednym pliku", "HTML export completed. Everything is in one file")}: ${destination}`);
    status.textContent = `${langText("Eksport", "Export")}: ${destination}`;
  } catch (error) { status.textContent = ""; await appAlert(`${langText("Nie udało się wyeksportować dokumentu", "Could not export document")}:\n${String(error)}`); }
}

/** The document for a word processor. */
export async function exportDocx(): Promise<void> {
  const status = $("statusText");
  try {
    status.textContent = langText("Przygotowywanie eksportu…", "Preparing export…");
    const { docxOf } = await import("./export-docx");
    const bytes = await onPaper(await renderFullDocument(), async page => { await inlineLocalImages(page); return docxOf(page, titleOfDocument()); });
    const destination = await chooseSavePath({ defaultPath: `${titleOfDocument()}.docx`, filters: [{ name: "DOCX", extensions: ["docx"] }] });
    if (!destination) { status.textContent = ""; return; }
    await writeFile(destination, bytes);
    showToast(`${langText("Eksport DOCX zakończony", "DOCX export completed")}: ${destination}`);
    status.textContent = `${langText("Eksport", "Export")}: ${destination}`;
  } catch (error) { status.textContent = ""; await appAlert(`${langText("Nie udało się wyeksportować dokumentu", "Could not export document")}:\n${String(error)}`); }
}

/** Paper is light: the window takes the light look while the print is made, and its own again afterwards. */
function lightWhilePrinting(): void {
  const root = document.documentElement, { theme, contrast } = root.dataset;
  root.dataset.theme = "light";
  delete root.dataset.contrast;
  window.addEventListener("afterprint", () => { if (theme) root.dataset.theme = theme; else delete root.dataset.theme; if (contrast) root.dataset.contrast = contrast; }, { once: true });
}

export async function printDocument(): Promise<void> {
  const status = $("statusText");
  try {
    status.textContent = langText("Przygotowywanie wydruku…", "Preparing print…");
    await onPaper(await renderFullDocument(), async page => { resolveLocalImages(page); await imagesReady(page); printArea.className = "markdown-body paper"; /* copies: a chart that moved would draw itself again for a place without a width */ printArea.replaceChildren(...page.cloneNode(true).childNodes); });
    status.textContent = "";
    lightWhilePrinting();
    window.print();
  } catch (error) { status.textContent = ""; await appAlert(`${langText("Nie udało się przygotować wydruku", "Could not prepare print")}:\n${String(error)}`); }
}

export function initExportPrint(): void {
  window.addEventListener("afterprint", () => { printArea.replaceChildren(); });
}
