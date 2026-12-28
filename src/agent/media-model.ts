/** What a PDF and a picture become for a model: the text of a PDF for a model that cannot read the file itself, and the size a picture is shrunk to. Pure: no DOM, no files. */
import { documentText } from "../search/pdf-text-model.js";

/** About a hundred thousand tokens: a whole book would fill the context of a small model. */
export const MAX_PDF_LETTERS = 400_000;
/** The longer side of a picture for a model: more costs tokens and adds nothing it can see. */
export const MAX_PICTURE_SIDE = 1568;

/** The text of a PDF, page by page, for a model that is given no file. A PDF without text (scanned pages) says so. */
export function pdfForModel(path: string, pages: readonly string[], most = MAX_PDF_LETTERS): string {
  const text = documentText(pages.map(page => page.trim()), "Page");
  if (!text.trim()) return `<document path="${path}">\n(This PDF has no text that can be read: its pages are probably scanned pictures. Tell the person, and ask for the text or for pictures of the pages.)\n</document>`;
  const cut = text.length > most;
  return `<document path="${path}" pages="${pages.length}">\n${cut ? text.slice(0, most) : text}\n</document>${cut ? `\n(The text was cut after ${most} characters; the rest of the PDF is left out.)` : ""}`;
}

/** The size a picture is shrunk to, keeping its shape; a small one stays as it is. */
export function fitSize(width: number, height: number, most = MAX_PICTURE_SIDE): { width: number; height: number } {
  const side = Math.max(width, height);
  if (side <= most || side <= 0) return { width, height };
  const scale = most / side;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
