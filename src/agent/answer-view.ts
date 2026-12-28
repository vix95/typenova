/** The words of the agent as Markdown, and differences of files. Pictures are not loaded: an address in them could carry something out of the project without anyone clicking. */
import type MarkdownIt from "markdown-it";
import hljs from "highlight.js/lib/common";
import { openGraphSection } from "../graph-ui/selection";
import { langText } from "../i18n/language";
import { decorateCodeBlocks } from "../preview/code-blocks";
import { createMarkdownRenderer } from "../preview/markdown-renderer";
import { el } from "../ui/element";
import type { DiffRow, Session } from "./session-model";

let renderer: MarkdownIt | null = null;

function markdown(): MarkdownIt {
  if (renderer) return renderer;
  renderer = createMarkdownRenderer();
  const md = renderer, escape = md.utils.escapeHtml;
  md.options.typographer = false;
  md.renderer.rules.image = (tokens, index) => escape(tokens[index].content || tokens[index].attrGet("src") || "");
  md.options.highlight = (code, language) => {
    const name = /^[A-Za-z0-9_+#.-]{1,30}$/.test(language) ? language : "";
    const body = name && hljs.getLanguage(name) && code.length < 40_000 ? hljs.highlight(code, { language: name, ignoreIllegals: true }).value : escape(code);
    return `<pre><code class="hljs${name ? ` language-${name}` : ""}">${body}</code></pre>`;
  };
  return renderer;
}

/** `src/a.ts` or `src/a.ts:12` in the code of an answer opens the file there, when the project has it. */
function linkPlaces(root: HTMLElement, session: Pick<Session, "folder">, files: ReadonlySet<string>): void {
  for (const code of root.querySelectorAll<HTMLElement>("code")) {
    const match = /^([\w@./\\ -]+\.[A-Za-z0-9]{1,8})(?::(\d+)(?:[-:]\d+)?)?$/.exec(code.textContent ?? ""), path = match?.[1].replace(/\\/g, "/").replace(/^\.\//, "");
    if (!match || !path || code.closest("pre, a") || !files.has(path.toLowerCase())) continue;
    const link = el("button", "code-place", code.textContent ?? "");
    link.type = "button";
    const label = langText(`Otwórz ${path}${match[2] ? `, wiersz ${match[2]}` : ""}`, `Open ${path}${match[2] ? `, line ${match[2]}` : ""}`);
    link.dataset.tooltip = label;
    link.setAttribute("aria-label", label);
    link.addEventListener("click", () => void openGraphSection({ path: `${session.folder.replace(/[\\/]+$/, "")}/${path}`, line: Number(match[2] ?? 1) }));
    code.replaceWith(link);
  }
}

/** Draws an answer into `root`. `whole`: it has come to its end, so its blocks of code get their buttons. */
export function drawAnswer(root: HTMLElement, text: string, session: Pick<Session, "folder">, files: ReadonlySet<string>, whole: boolean): void {
  root.innerHTML = markdown().render(text);
  for (const link of root.querySelectorAll<HTMLAnchorElement>("a[href]")) if (!/^(?:https?:|mailto:)/i.test(link.getAttribute("href") ?? "")) link.removeAttribute("href");
  for (const box of root.querySelectorAll<HTMLInputElement>("input[type=checkbox]")) box.disabled = true;
  linkPlaces(root, session, files);
  if (whole) decorateCodeBlocks(root);
}

/** The lines that differ, each with its number and a sign, so that they are told apart without the colours too. */
export function diffTable(rows: readonly DiffRow[], cut = false): HTMLElement {
  const box = el("div", "code-diff");
  box.tabIndex = 0;
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", langText("Zmienione wiersze", "Changed lines"));
  for (const row of rows) {
    const line = el("div", `code-diff-row is-${row.kind}`);
    if (row.kind === "gap") line.append(el("span", "code-diff-text", "⋯"));
    else line.append(el("span", "code-diff-number", String(row.line)), el("span", "code-diff-sign", row.kind === "add" ? "+" : row.kind === "del" ? "−" : " "), el("span", "code-diff-text", row.text || " "));
    box.append(line);
  }
  if (cut) box.append(el("p", "muted code-diff-more", langText("Dalsze zmiany są w pliku.", "More changes are in the file.")));
  return box;
}

export function diffCount(added: number, removed: number): HTMLElement {
  const count = el("span", "code-count");
  if (added) count.append(el("span", "is-add", `+${added}`));
  if (removed) count.append(el("span", "is-del", `−${removed}`));
  count.setAttribute("aria-label", langText(`dodano ${added}, usunięto ${removed}`, `${added} added, ${removed} removed`));
  return count;
}
