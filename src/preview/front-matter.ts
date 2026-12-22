/** The front matter of a note: the block of YAML between `---` on its first line and the next `---` (or `...`). What counts as one, its properties, and the box the preview draws of it. Pure, no DOM. */
import type MarkdownIt from "markdown-it";
import { parseDocument } from "yaml";
import { frontMatterLines } from "../graph/section-model.js";

export type Properties = [name: string, value: string | string[]][];
export interface FrontMatter { /** The line after the closing `---` (from 0): where the note itself begins. */ end: number; source: string; /** Null when the YAML cannot be read. */ properties: Properties | null }

const plain = (value: unknown): string => (value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value));

/** The front matter at the beginning of `lines`, or null. A rule that merely stands first in a note is not one: the block must hold `name:` lines. */
export function readFrontMatter(lines: readonly string[]): FrontMatter | null {
  const end = frontMatterLines(lines);
  if (!end) return null;
  const source = lines.slice(1, end - 1).join("\n");
  // Dates stay as they are written, and aliases cannot blow up into something huge.
  const document = parseDocument(source, { schema: "core", logLevel: "silent" });
  if (document.errors.length) return { end, source, properties: null };
  let value: unknown;
  try { value = document.toJS({ maxAliasCount: 20 }); } catch { return { end, source, properties: null }; }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { end, source, properties: value === null ? [] : null };
  return { end, source, properties: Object.entries(value).map(([name, item]) => [name, Array.isArray(item) ? item.map(plain) : plain(item)]) };
}

export const frontMatterOf = (text: string): FrontMatter | null => (text.startsWith("---") ? readFrontMatter(text.split(/\r?\n/)) : null);

/** Draws the front matter as a list of properties in the place where Markdown would see a rule and a heading; YAML that cannot be read is shown as it is written. */
export function frontMatterBox(md: MarkdownIt): void {
  md.block.ruler.before("table", "front_matter", (state, startLine, endLine, silent) => {
    if (startLine !== 0 || state.blkIndent !== 0 || !state.src.startsWith("---")) return false;
    const found = readFrontMatter(state.getLines(0, endLine, 0, false).split("\n"));
    if (!found) return false;
    if (silent) return true;
    const token = state.push("front_matter", "", 0);
    token.map = [0, found.end];
    token.content = found.source;
    token.meta = found.properties;
    state.line = found.end;
    return true;
  }, { alt: [] });
  md.renderer.rules.front_matter = (tokens, index) => {
    const escape = md.utils.escapeHtml, properties = tokens[index].meta as Properties | null;
    if (!properties) return `<div class="front-matter is-raw"><pre><code>${escape(tokens[index].content)}</code></pre></div>\n`;
    if (!properties.length) return "";
    const value = (item: string | string[]): string => (Array.isArray(item) ? item.map(part => `<span class="front-matter-item">${escape(part)}</span>`).join("") : escape(item));
    // A tag leads to the notes that have it too (search/tags-dialog.ts).
    const tags = (item: string | string[]): string => (Array.isArray(item) ? item : item.split(/[\s,]+/)).map(tag => tag.replace(/^#/, "")).filter(Boolean).map(tag => `<button type="button" class="front-matter-item" data-tag="${escape(tag)}">${escape(tag)}</button>`).join("");
    return `<dl class="front-matter">${properties.map(([name, item]) => `<dt>${escape(name)}</dt><dd>${/^tags?$/i.test(name) ? tags(item) : value(item)}</dd>`).join("")}</dl>\n`;
  };
}
