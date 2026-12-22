/** Footnotes: `[^1]` in the text and `[^1]: …` anywhere in the note. They are numbered in the order of the text, and the notes stand at its end. Pure, no DOM. */
import footnotePlugin from "markdown-it-footnote";
import type MarkdownIt from "markdown-it";

interface FootnoteEnv { footnotes?: { list?: { label?: string; count?: number }[] }; footnoteTexts?: string[] }

/** The arrow back to the text, drawn like the other icons of the program. */
const BACK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4 3 7l3 3M3 7h7a3 3 0 0 1 0 6H8"/></svg>';
const LONGEST_TIP = 400;

const shorten = (text: string): string => (text.length > LONGEST_TIP ? `${text.slice(0, LONGEST_TIP)}…` : text);
/** Where a footnote is defined: `[^name]:` at the beginning of a line. */
const DEFINITION = /^\s{0,3}(?:> ?)*\[\^([^\]\s]+)\]:[ \t]*(.*)$/;

export interface FootnotePlace { line: number; text: string }

/** The definitions of a text by their names, with their lines (from 1) and the words of the first line. Code blocks are skipped. */
export function footnoteDefinitions(lines: Iterable<string>): Map<string, FootnotePlace> {
  const found = new Map<string, FootnotePlace>();
  let fence = "", number = 0;
  for (const line of lines) {
    number++;
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || mark[0] === fence[0] && mark.length >= fence.length)) { fence = fence ? "" : mark; continue; }
    const match = fence ? null : DEFINITION.exec(line);
    if (match && !found.has(match[1])) found.set(match[1], { line: number, text: shorten(match[2].trim()) });
  }
  return found;
}

/** The line (from 1) of the first `[^name]` in the text that is not its definition; 0 when there is none. */
export function footnoteUse(lines: readonly string[], name: string): number {
  const mark = `[^${name}]`;
  return lines.findIndex(line => { const at = line.indexOf(mark); return at >= 0 && DEFINITION.exec(line)?.[1] !== name; }) + 1;
}

/** What the drawn numbers depend on besides the text of a block: a block is drawn again when it changes. */
export function footnoteOrder(env: object): string {
  const { footnotes, footnoteTexts } = env as FootnoteEnv;
  return footnotes?.list?.length ? JSON.stringify([footnotes.list.map(item => [item.label ?? "", item.count ?? 0]), footnoteTexts ?? []]) : "";
}

/** The footnotes with the look and the tooltips of the program: a number leads to its note, and its tooltip already tells it. */
export function footnotes(md: MarkdownIt): void {
  md.use(footnotePlugin);
  md.core.ruler.after("footnote_tail", "footnote_texts", state => {
    const texts: string[] = [];
    let id = -1;
    for (const token of state.tokens) {
      if (token.type === "footnote_open") id = Number(token.meta?.id ?? -1);
      else if (token.type === "footnote_close") id = -1;
      else if (id >= 0 && token.type === "inline") texts[id] = `${texts[id] ? `${texts[id]} ` : ""}${(token.children ?? []).map(child => (child.type === "softbreak" || child.type === "hardbreak" ? " " : child.type === "text" || child.type === "code_inline" ? child.content : "")).join("")}`;
    }
    if (texts.length) (state.env as FootnoteEnv).footnoteTexts = Array.from(texts, text => shorten((text ?? "").trim()));
  });
  const escape = md.utils.escapeHtml, { rules } = md.renderer;
  const nameOf = (env: FootnoteEnv, id: number): string => escape(env.footnotes?.list?.[id]?.label ?? "");
  const anchor = (tokens: Parameters<NonNullable<typeof rules.text>>[0], index: number, env: unknown): string => {
    const { id, subId } = tokens[index].meta as { id: number; subId: number }, doc = (env as { docId?: string }).docId;
    return `${doc ? `-${doc}-` : ""}${id + 1}${subId > 0 ? `:${subId}` : ""}`;
  };
  rules.footnote_ref = (tokens, index, _options, env) => {
    const id = Number(tokens[index].meta.id), text = escape((env as FootnoteEnv).footnoteTexts?.[id] ?? "");
    return `<sup class="footnote-ref"><a href="#fn${anchor(tokens, index, env).replace(/:\d+$/, "")}" id="fnref${anchor(tokens, index, env)}" data-footnote="${nameOf(env as FootnoteEnv, id)}"${text ? ` data-tooltip="${text}"` : ""}>${id + 1}</a></sup>`;
  };
  rules.footnote_block_open = () => '<section class="footnotes"><ol>\n';
  rules.footnote_anchor = (tokens, index, _options, env) => ` <a class="footnote-back" href="#fnref${anchor(tokens, index, env)}" data-footnote-back="${nameOf(env as FootnoteEnv, Number(tokens[index].meta.id))}">${BACK}</a>`;
}
