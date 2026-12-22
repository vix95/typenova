/** The text of a PDF as the search reads it: a Markdown-like text with a heading for each page, so that a result knows its page. Pure, no DOM. */

export interface PdfItem { str: string; hasEOL?: boolean }

const PASSAGE = 600;

/** The words of a page as lines, words cut at the end of a line put together, and a blank line after a sentence now and then, where a passage may end. */
export function pageText(items: readonly PdfItem[]): string {
  const raw = items.map(item => item.str + (item.hasEOL ? "\n" : "")).join("").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").replace(/(\p{L})[-\u00ad]\n(?=\p{Ll})/gu, "$1");
  let since = 0;
  const lines = raw.split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).map(line => {
    since += line.length;
    // What would begin a heading or a block of code in Markdown is only text here.
    const safe = line.replace(/^(?=#{1,6}\s|```|~~~|---$)/, "\u200b");
    if (since < PASSAGE || !/[.!?:;]$/.test(line)) return safe;
    since = 0;
    return `${safe}\n`;
  });
  return lines.join("\n").trim();
}

/** All pages with text, each under its heading (`word` is "Page" in the language of the program). */
export const documentText = (pages: readonly string[], word: string): string => pages.flatMap((text, index) => (text ? [`# ${word} ${index + 1}\n\n${text}`] : [])).join("\n\n");

/** The page a passage is on, from its heading; 1 when it has none. */
export const pageOf = (section: string): number => Number(/(\d+)$/.exec(section)?.[1] ?? 1) || 1;
/** A passage without the heading of its page. */
export const withoutPageHeading = (text: string): string => text.replace(/^# .+\n*/, "").replaceAll("\u200b", "");
export const isPdfPath = (path: string): boolean => /\.pdf$/i.test(path);
