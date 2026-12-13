export type FontSizeLevel = "small" | "medium" | "large";
/** The text of the source and the text that is read (the rendered document), in pixels. */
export const EDITOR_FONT_PIXELS: Readonly<Record<FontSizeLevel, number>> = Object.freeze({ small: 13, medium: 14, large: 16 });
export const PREVIEW_FONT_PIXELS: Readonly<Record<FontSizeLevel, number>> = Object.freeze({ small: 15, medium: 16.5, large: 18.5 });
import { MARKDOWN_EXTENSIONS } from "../filesystem/file-types.js";
import { JSON_PREVIEW_EXTENSIONS, XML_PREVIEW_EXTENSIONS } from "../preview/structured-preview.js";

/** "table" (CSV, TSV and TXT, with statistics when the text is delimited) and "diagram" (Mermaid files) are previewed by turning them into Markdown first; "page" (HTML files) shows the rendered web page; "json" and "xml" (XML, XAML...) are shown as a tree. */
export type DocumentMode = "markdown" | "plain" | "notebook" | "table" | "diagram" | "page" | "json" | "xml" | "canvas";

export function resolveDocumentMode(path: string): DocumentMode {
  const ext = path.split(".").pop()?.toLowerCase() || "";
  if (ext === "ipynb") return "notebook";
  if (ext === "csv" || ext === "tsv" || ext === "txt") return "table";
  if (ext === "mmd" || ext === "mermaid") return "diagram";
  if (ext === "canvas") return "canvas";
  if (JSON_PREVIEW_EXTENSIONS.has(ext)) return "json";
  if (XML_PREVIEW_EXTENSIONS.has(ext)) return "xml";
  if (ext === "html" || ext === "htm" || ext === "xhtml") return "page";
  return MARKDOWN_EXTENSIONS.has(ext) ? "markdown" : "plain";
}
