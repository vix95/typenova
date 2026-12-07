/** markdown-it plugin for images written the Obsidian way: `![[picture.png]]` embeds (with `|100` or `|100x145`), and a size in the
 * description of a Markdown image (`![icon|32](icon.png)`). Embeds of audio, video and PDF become images too: the preview turns those into
 * players (`resolveLocalImages`). An embed of a note is filled in by the preview (`note-embeds.ts`); until then, and where it cannot be read, it is a link. */
import type MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import { fileKind } from "../filesystem/file-types.js";
import { parseImageAlt, parseImageEmbed, type ImageSize } from "./image-size.js";

function applySize(token: Token, size: ImageSize): void {
  if (size.width) token.attrSet("width", String(size.width));
  if (size.height) {
    token.attrSet("height", String(size.height));
    // The preview keeps images in proportion (height: auto); both numbers ask for both sides.
    token.attrSet("style", `height:${size.height}px`);
  }
}

function setAlt(token: Token, alt: string, TokenClass: new (type: string, tag: string, nesting: -1 | 0 | 1) => Token): void {
  const text = new TokenClass("text", "", 0);
  text.content = alt;
  token.children = [text];
  token.content = alt;
}

export function imageEmbeds(md: MarkdownIt): void {
  md.inline.ruler.before("link", "image_embed", (state, silent) => {
    const src = state.src, start = state.pos;
    if (src.charCodeAt(start) !== 0x21 || src.charCodeAt(start + 1) !== 0x5b || src.charCodeAt(start + 2) !== 0x5b) return false;
    const end = src.indexOf("]]", start + 3);
    if (end < 0) return false;
    const inner = src.slice(start + 3, end);
    if (!inner.trim() || /[[\]\n]/.test(inner)) return false;
    const embed = parseImageEmbed(inner);
    if (!embed) return false;
    if (!silent) {
      const kind = fileKind(embed.target);
      if (kind === "image" || kind === "audio" || kind === "video" || kind === "pdf") {
        const token = state.push("image", "img", 0);
        token.attrs = [["src", md.normalizeLink(embed.target)], ["alt", ""]];
        setAlt(token, embed.alt, state.Token);
        applySize(token, embed);
        token.meta = { embed: embed.target };
      } else {
        // A note, or a part of one: the preview reads it and shows it here (`note-embeds.ts`).
        const token = state.push("note_embed", "", 0);
        token.content = inner;
      }
    }
    state.pos = end + 2;
    return true;
  });

  md.renderer.rules.note_embed = (tokens, index) => {
    const inner = tokens[index].content;
    return `<span class="note-embed" data-note-embed="${md.utils.escapeHtml(inner)}"><a class="wikilink" role="link" tabindex="0" data-wiki-link="${md.utils.escapeHtml(inner.split("|")[0])}">${md.utils.escapeHtml(inner.split("|")[0])}</a></span>`;
  };
  // An embedded image remembers what was written, so a file that is not beside the note can be looked for in the project by its name.
  const defaultImage = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, index, options, env, self) => {
    const html = defaultImage(tokens, index, options, env, self);
    const embed = tokens[index].meta?.embed as string | undefined;
    return embed ? html.replace(/^<img/, `<img data-embed="${md.utils.escapeHtml(embed)}"`) : html;
  };

  // `![icon|32](icon.png)`: the size is taken out of the description.
  md.core.ruler.after("inline", "image_size", state => {
    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.children) continue;
      for (const token of block.children) {
        if (token.type !== "image" || token.attrGet("width")) continue;
        const alt = (token.children ?? []).map(child => child.content).join("");
        if (!/\d/.test(alt)) continue;
        const size = parseImageAlt(alt);
        if (!size.width) continue;
        setAlt(token, size.alt, state.Token);
        applySize(token, size);
      }
    }
  });
}
