/** Callouts: a quote whose first line is `[!type] Title`, folded with `-` or unfolded with `+` after the type.
 * `> [!warning] Mind the gap` becomes a box with a coloured edge, an icon and the title; `> [!tip]- More` can be opened and closed. */
import type MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";

/** The known types (and their other names); any other type is shown like a note, under its own name. */
const ALIASES: Record<string, string> = {
  summary: "abstract", tldr: "abstract", hint: "tip", important: "tip", check: "success", done: "success",
  help: "question", faq: "question", caution: "warning", attention: "warning", fail: "failure", missing: "failure",
  error: "danger", cite: "quote",
};
const KNOWN = new Set(["note", "abstract", "info", "todo", "tip", "success", "question", "warning", "failure", "danger", "bug", "example", "quote"]);

const svg = (paths: string) => `<svg class="callout-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
const ICONS: Record<string, string> = {
  note: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
  abstract: svg('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/>'),
  info: svg('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>'),
  todo: svg('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
  tip: svg('<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3.2.3 1.5 1.2 2.7 2.5 2.7Z"/>'),
  success: svg('<path d="M20 6 9 17l-5-5"/>'),
  question: svg('<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>'),
  warning: svg('<path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z"/><path d="M12 9v4M12 17h.01"/>'),
  failure: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  danger: svg('<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z"/>'),
  bug: svg('<rect x="8" y="6" width="8" height="14" rx="4"/><path d="m19 7-3 2M5 7l3 2M19 19l-3-2M5 19l3-2M20 13h-4M4 13h4M10 4l1 2M14 4l-1 2"/>'),
  example: svg('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  quote: svg('<path d="M3 21c3 0 7-1 7-8V5c0-1.3-.8-2-2-2H4c-1.3 0-2 .7-2 2v6c0 1.3.7 2 2 2h3c0 3-1 5-4 5M15 21c3 0 7-1 7-8V5c0-1.3-.8-2-2-2h-4c-1.3 0-2 .7-2 2v6c0 1.3.7 2 2 2h3c0 3-1 5-4 5"/>'),
};
const CHEVRON = '<svg class="callout-fold" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 6 6 6-6 6"/></svg>';

export interface CalloutHead { type: string; kind: string; fold: "" | "+" | "-"; title: string }

/** Reads the first line of a quote: `[!type]`, an optional `+`/`-`, and an optional title. */
export function parseCalloutHead(line: string): CalloutHead | null {
  const match = /^\[!([A-Za-z][\w-]*)\]([+-]?)(?:[ \t]+(.*))?$/.exec(line.trim());
  if (!match) return null;
  const type = match[1].toLowerCase();
  const kind = ALIASES[type] ?? (KNOWN.has(type) ? type : "note");
  const title = (match[3] ?? "").trim() || type.charAt(0).toUpperCase() + type.slice(1);
  return { type, kind, fold: match[2] as CalloutHead["fold"], title };
}

/** The index of the token that closes the one at `open` (same type, same depth). */
function closingIndex(tokens: Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < tokens.length; i++) {
    if (tokens[i].type === "blockquote_open") depth++;
    else if (tokens[i].type === "blockquote_close" && --depth === 0) return i;
  }
  return -1;
}

/** The words of the first line of a quote without the marker, as they were already read: parsing them again would count a footnote in them twice. */
function titleWords(words: Token[], head: CalloutHead, line: string): Token[] {
  let marker = /^\s*\[![\w-]+\][+-]?[ \t]*/.exec(line)?.[0].length ?? 0;
  const left = words.map(word => word);
  while (marker > 0 && left[0]?.type === "text") {
    const cut = Math.min(marker, left[0].content.length);
    marker -= cut;
    if (cut === left[0].content.length) left.shift(); else left[0].content = left[0].content.slice(cut);
  }
  if (left.some(word => word.content.trim() || word.type !== "text")) return left;
  const name = new (words[0].constructor as typeof Token)("text", "", 0);
  name.content = head.title;
  return [name];
}

export function callouts(md: MarkdownIt): void {
  md.core.ruler.after("inline", "callouts", state => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== "blockquote_open" || tokens[i + 1]?.type !== "paragraph_open" || tokens[i + 2]?.type !== "inline") continue;
      const inline = tokens[i + 2];
      const newline = inline.content.indexOf("\n");
      const head = parseCalloutHead(newline >= 0 ? inline.content.slice(0, newline) : inline.content);
      const close = head ? closingIndex(tokens, i) : -1;
      if (!head || close < 0) continue;
      tokens[i].meta = { ...tokens[i].meta, callout: head };
      tokens[close].meta = { ...tokens[close].meta, callout: head };
      const rest = newline >= 0 ? inline.content.slice(newline + 1) : "";
      const words = inline.children ?? [], end = words.findIndex(word => word.type === "softbreak" || word.type === "hardbreak");
      tokens[i].meta.title = titleWords(end < 0 ? words : words.slice(0, end), head, inline.content.split("\n", 1)[0]);
      inline.content = rest; inline.children = end < 0 ? [] : words.slice(end + 1);
      if (!rest.trim()) { tokens[i + 1].hidden = true; tokens[i + 3].hidden = true; }
    }
  });

  const defaultOpen = md.renderer.rules.blockquote_open ?? ((tokens, index, options, _env, self) => self.renderToken(tokens, index, options));
  const defaultClose = md.renderer.rules.blockquote_close ?? ((tokens, index, options, _env, self) => self.renderToken(tokens, index, options));
  md.renderer.rules.blockquote_open = (tokens, index, options, env, self) => {
    const token = tokens[index], head = token.meta?.callout as CalloutHead | undefined;
    if (!head) return defaultOpen(tokens, index, options, env, self);
    // The tokens are kept and rendered again (the preview caches them): the attributes are added to the text, not to the token.
    const attrs = `${self.renderAttrs(token)} class="callout callout-${head.kind}" data-callout="${md.utils.escapeHtml(head.type)}"`;
    const title = `${ICONS[head.kind]}<span class="callout-title-text">${self.renderInline(token.meta.title as Token[], options, env)}</span>`;
    if (head.fold) return `<details${attrs}${head.fold === "+" ? " open" : ""}><summary class="callout-title">${title}${CHEVRON}</summary><div class="callout-content">\n`;
    return `<div${attrs}><div class="callout-title">${title}</div><div class="callout-content">\n`;
  };
  md.renderer.rules.blockquote_close = (tokens, index, options, env, self) => {
    const head = tokens[index].meta?.callout as CalloutHead | undefined;
    if (!head) return defaultClose(tokens, index, options, env, self);
    return head.fold ? "</div></details>\n" : "</div></div>\n";
  };
}
