/** The texts of the PDF files of the open projects, for the search: read in the background once and kept in the data of the program until the file changes. A scanned PDF has no text and is not found. */
import { BaseDirectory, mkdir, readFile, readTextFile, stat, writeTextFile } from "@tauri-apps/plugin-fs";
import { langText } from "../i18n/language";
import { loadPdfJs } from "../preview/pdf-viewer";
import { documentText, pageText, type PdfItem } from "./pdf-text-model";

const FOLDER = "pdf-text", VERSION = 1, MAX_BYTES = 150_000_000, MAX_PAGES = 3000, MAX_LETTERS = 6_000_000;
interface Kept { version: number; path: string; stamp: string; pages: string[] }

/** Changes with the file; null for one that is too large or not there. */
export async function pdfStamp(path: string): Promise<string | null> {
  try { const info = await stat(path); return info.size > MAX_BYTES ? null : `${info.mtime?.getTime() ?? "?"}:${info.size}`; } catch { return null; }
}

async function keptName(path: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(path.replace(/\\/g, "/").toLowerCase()));
  return `${FOLDER}/${Array.from(new Uint8Array(digest).slice(0, 12), byte => byte.toString(16).padStart(2, "0")).join("")}.json`;
}

async function readPages(path: string): Promise<string[]> {
  return pagesOf(await readFile(path));
}

/** The text of every page of a PDF given as its bytes, up to the limits. */
export async function pagesOf(data: Uint8Array): Promise<string[]> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data, isEvalSupported: false }), pages: string[] = [];
  try {
    const pdf = await task.promise;
    let letters = 0;
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES) && letters < MAX_LETTERS; number++) {
      const page = await pdf.getPage(number), text = pageText((await page.getTextContent()).items as PdfItem[]);
      pages.push(text);
      letters += text.length;
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return pages;
}

/** The text of a PDF; one that cannot be read (damaged, with a password) has none, and is not tried again until it changes. */
export async function pdfText(path: string, stamp: string): Promise<string> {
  const name = await keptName(path), options = { baseDir: BaseDirectory.AppData };
  let pages: string[] | null = null;
  try { const kept = JSON.parse(await readTextFile(name, options)) as Kept; if (kept.version === VERSION && kept.stamp === stamp && Array.isArray(kept.pages)) pages = kept.pages; } catch { /* not read yet */ }
  if (!pages) {
    try { pages = await readPages(path); } catch (error) { console.warn("The text of a PDF could not be read:", path, error); pages = []; }
    try { await mkdir(FOLDER, { ...options, recursive: true }); await writeTextFile(name, JSON.stringify({ version: VERSION, path, stamp, pages } satisfies Kept), options); } catch (error) { console.warn("The text of a PDF could not be kept", error); }
  }
  return documentText(pages, langText("Strona", "Page"));
}
