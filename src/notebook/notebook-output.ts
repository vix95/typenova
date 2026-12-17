/** The outputs of a code cell drawn under it: text, pictures, Markdown, tables and errors. HTML from a notebook never enters the page: a table in it is read as text and drawn again. */
import { el } from "../ui/element";
import { langText } from "../i18n/language";
import { ensurePreviewFallbackRenderer } from "../preview/preview-fallback";
import { withoutColours, type Output } from "./notebook-model";

/** Longer text is cut, so that a loop that printed a million lines does not stop the window. */
const MAX_TEXT = 60_000;
const MAX_TABLE_ROWS = 200;

function textBlock(text: string, className: string): HTMLElement {
  const clean = withoutColours(text);
  const block = el("pre", className);
  block.textContent = clean.length > MAX_TEXT ? clean.slice(0, MAX_TEXT) : clean;
  if (clean.length <= MAX_TEXT) return block;
  const box = el("div");
  box.append(block, el("p", "nb-output-note", langText(`Pokazano ${MAX_TEXT.toLocaleString("pl")} z ${clean.length.toLocaleString("pl")} znaków.`, `Showing ${MAX_TEXT.toLocaleString("en")} of ${clean.length.toLocaleString("en")} characters.`)));
  return box;
}

/** The first table of an HTML output as cells of text (the document is parsed apart from the page and only its text is taken). */
export function tableOf(html: string): { head: string[][]; body: string[][]; rows: number } | null {
  if (!/<table[\s>]/i.test(html)) return null;
  const table = new DOMParser().parseFromString(html, "text/html").querySelector("table");
  if (!table) return null;
  const row = (tr: Element) => Array.from(tr.querySelectorAll(":scope > th, :scope > td")).map(cell => (cell.textContent ?? "").trim());
  const head = Array.from(table.querySelectorAll(":scope > thead > tr")).map(row);
  const bodyRows = Array.from(table.querySelectorAll(":scope > tbody > tr, :scope > tr"));
  return { head, body: bodyRows.slice(0, MAX_TABLE_ROWS).map(row), rows: bodyRows.length };
}

function tableBlock(table: { head: string[][]; body: string[][]; rows: number }, html: string): HTMLElement {
  const box = el("div", "nb-table-box"), element = el("table", "nb-table");
  if (table.head.length) {
    const thead = el("thead");
    for (const cells of table.head) { const tr = el("tr"); for (const text of cells) tr.append(el("th", "", text)); thead.append(tr); }
    element.append(thead);
  }
  const tbody = el("tbody");
  for (const cells of table.body) {
    const tr = el("tr");
    // The first cell of a row is its index when the head says so (pandas): drawn as a heading.
    cells.forEach((text, index) => tr.append(el(index === 0 && table.head[0]?.length === cells.length ? "th" : "td", "", text)));
    tbody.append(tr);
  }
  element.append(tbody);
  box.append(element);
  // pandas says below the table how big it is ("5 rows × 3 columns").
  const after = new DOMParser().parseFromString(html, "text/html").body;
  after.querySelectorAll("table, style, script").forEach(node => node.remove());
  const note = (after.textContent ?? "").trim();
  if (table.rows > table.body.length) box.append(el("p", "nb-output-note", langText(`Pokazano ${table.body.length} z ${table.rows} wierszy.`, `Showing ${table.body.length} of ${table.rows} rows.`)));
  else if (note) box.append(el("p", "nb-output-note", note));
  return box;
}

function picture(mime: string, data: string): HTMLElement {
  const box = el("div", "nb-image"), image = el("img");
  image.alt = langText("Wynik komórki", "Output of the cell");
  image.loading = "lazy";
  image.src = `data:${mime};base64,${data.replace(/\s+/g, "")}`;
  box.append(image);
  return box;
}

function markdownBlock(source: string): HTMLElement {
  const box = el("div", "nb-markdown markdown-body");
  box.innerHTML = ensurePreviewFallbackRenderer().render(source);
  return box;
}

function rich(data: Record<string, string>): HTMLElement {
  for (const mime of ["image/png", "image/jpeg", "image/gif", "image/webp"]) if (data[mime]) return picture(mime, data[mime]);
  if (data["text/markdown"]) return markdownBlock(data["text/markdown"]);
  if (data["text/html"]) { const table = tableOf(data["text/html"]); if (table) return tableBlock(table, data["text/html"]); }
  if (data["text/latex"] && !data["text/plain"]) return textBlock(data["text/latex"], "nb-text");
  if (data["text/plain"] !== undefined) return textBlock(data["text/plain"], "nb-text");
  const kinds = Object.keys(data).join(", ");
  return el("p", "nb-output-note", langText(`Tego rodzaju wyniku notatnik nie pokazuje (${kinds}).`, `The notebook does not show this kind of output (${kinds}).`));
}

function errorBlock(output: Extract<Output, { output_type: "error" }>): HTMLElement {
  const box = el("div", "nb-error");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", langText(`Błąd ${output.ename}`, `Error ${output.ename}`));
  box.append(el("strong", "", output.evalue ? `${output.ename}: ${output.evalue}` : output.ename));
  const trace = output.traceback.join("\n").trim();
  if (trace) box.append(textBlock(trace, "nb-trace"));
  return box;
}

export function drawOutputs(host: HTMLElement, outputs: readonly Output[]): void {
  host.replaceChildren(...outputs.map(output => {
    if (output.output_type === "stream") return textBlock(output.text, output.name === "stderr" ? "nb-text nb-stderr" : "nb-text");
    if (output.output_type === "error") return errorBlock(output);
    return rich(output.data);
  }));
  host.hidden = !outputs.length;
}
