/** The document as a DOCX file: the same page that is printed, told in the words of a word processor (its headings, lists, tables, footnotes and formulas), so that it can be edited there. The library is loaded only here. */
import type { IParagraphOptions, IRunOptions, ParagraphChild, Table as TableOf, Paragraph as ParagraphOf } from "docx";
import { ommlOf } from "./omml";
import { pictureOfFigure, pictureOfImage, type Picture } from "./export-picture";

type Docx = typeof import("docx");
type Block = ParagraphOf | TableOf;
/** What the text around a piece says about it. */
type Look = Partial<Record<"bold" | "italics" | "strike" | "subScript" | "superScript", boolean>>;
interface Runs extends Look { code?: boolean; mark?: boolean; link?: boolean }
/** Where a paragraph stands: in lists and quotes. */
interface Place { list: { ordered: boolean; level: number; instance: number } | null; indent: number; quote: boolean; shade?: string }

/** The width of the text on an A4 page with ordinary margins, in pixels, and how much one level of a list or a quote takes, in twips. */
const TEXT_WIDTH = 600, STEP = 420, MONO = "Consolas", GREY = "F4F5F5", LINE = "D9DCDC";
const LEVELS = 9;

class Writer {
  readonly footnotes: Record<string, { children: ParagraphOf[] }> = {};
  private readonly noted = new Set<string>();
  private lists = 0;
  constructor(private readonly docx: Docx, private readonly page: HTMLElement) {}

  // ---- Words

  private run(text: string, look: Runs): ParagraphChild {
    const { code, mark, link, ...rest } = look;
    const options: IRunOptions = { text, ...rest, ...(code ? { font: MONO, shading: { type: "clear", fill: GREY } } : {}), ...(mark ? { highlight: "yellow" } : {}), ...(link ? { style: "Hyperlink" } : {}) };
    return new this.docx.TextRun(options);
  }

  private picture(picture: Picture, name: string): ParagraphChild {
    const scale = Math.min(1, TEXT_WIDTH / picture.width);
    return new this.docx.ImageRun({ type: picture.type, data: picture.data, transformation: { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) }, altText: { name, title: name, description: name } });
  }

  private async element(node: HTMLElement, look: Runs): Promise<ParagraphChild[]> {
    const with_ = (more: Runs): Promise<ParagraphChild[]> => this.words(node, { ...look, ...more });
    if (node.matches(".footnote-ref")) return this.footnote(node, look);
    if (node.matches(".katex, eq, eqn")) { const math = node.querySelector("math"); return math ? [this.docx.ImportedXmlComponent.fromXmlString(ommlOf(math)) as unknown as ParagraphChild] : []; }
    switch (node.localName) {
      case "strong": case "b": return with_({ bold: true });
      case "em": case "i": return with_({ italics: true });
      case "s": case "del": return with_({ strike: true });
      case "sup": return with_({ superScript: true });
      case "sub": return with_({ subScript: true });
      case "mark": return with_({ mark: true });
      case "code": case "kbd": return with_({ code: true });
      case "br": return [new this.docx.TextRun({ break: 1 })];
      case "input": return [this.run((node as HTMLInputElement).checked ? "☒ " : "☐ ", look)];
      case "svg": case "style": case "script": return [];
      case "img": { const image = node as HTMLImageElement, picture = await pictureOfImage(image); return picture ? [this.picture(picture, image.alt)] : image.alt ? [this.run(`[${image.alt}]`, look)] : []; }
      case "a": {
        const target = node.getAttribute("href") ?? "";
        return /^(?:https?|mailto|tel):/i.test(target) ? [new this.docx.ExternalHyperlink({ link: target, children: await with_({ link: true }) })] : with_({});
      }
      default: return with_({});
    }
  }

  private async words(parent: Node, look: Runs = {}): Promise<ParagraphChild[]> {
    const out: ParagraphChild[] = [];
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) { const text = (node.textContent ?? "").replace(/\s+/g, " "); if (text) out.push(this.run(text, look)); }
      else if (node instanceof Element) out.push(...await this.element(node as HTMLElement, look));
    }
    return out;
  }

  /** A footnote of the word processor. It can stand in the text once; a further use of the same note repeats its number. */
  private async footnote(node: HTMLElement, look: Runs): Promise<ParagraphChild[]> {
    const link = node.querySelector("a"), number = link?.textContent?.trim() ?? "", note = this.page.querySelector(`#${CSS.escape(link?.getAttribute("href")?.slice(1) ?? "")}`);
    if (!note || this.noted.has(note.id)) return [this.run(number, { ...look, superScript: true })];
    this.noted.add(note.id);
    const id = String(this.noted.size), copy = note.cloneNode(true) as HTMLElement;
    for (const back of Array.from(copy.querySelectorAll(".footnote-back"))) back.remove();
    this.footnotes[id] = { children: [] };
    const paragraphs = Array.from(copy.querySelectorAll("p"));
    for (const paragraph of paragraphs.length ? paragraphs : [copy]) this.footnotes[id].children.push(new this.docx.Paragraph({ children: await this.words(paragraph) }));
    return [new this.docx.FootnoteReferenceRun(Number(id))];
  }

  // ---- Paragraphs

  private paragraph(children: ParagraphChild[], place: Place, more: IParagraphOptions = {}): ParagraphOf {
    const { list, indent, quote, shade } = place;
    return new this.docx.Paragraph({
      spacing: { after: list ? 60 : 160 },
      ...(list ? { numbering: { reference: list.ordered ? "ordered" : "bullets", level: Math.min(list.level, LEVELS - 1), instance: list.instance } } : indent ? { indent: { left: indent * STEP } } : {}),
      ...(quote ? { border: { left: { style: "single", size: 18, space: 10, color: LINE } } } : {}),
      ...(shade ? { shading: { type: "clear", fill: shade } } : {}),
      ...more, children,
    });
  }

  private code(node: HTMLElement, place: Place): ParagraphOf {
    const lines = (node.querySelector("code") ?? node).textContent?.replace(/\n$/, "").split("\n") ?? [];
    const edge = { style: "single", size: 4, space: 6, color: LINE } as const;
    return this.paragraph(lines.map((text, index) => new this.docx.TextRun({ text, font: MONO, size: 19, ...(index ? { break: 1 } : {}) })), { ...place, list: null }, { shading: { type: "clear", fill: GREY }, border: { top: edge, bottom: edge, left: edge, right: edge }, spacing: { before: 120, after: 200 } });
  }

  private async table(rows: { header: boolean; cells: HTMLElement[] }[]): Promise<Block[]> {
    const { Table, TableRow, TableCell, Paragraph, WidthType } = this.docx, columns = Math.max(...rows.map(row => row.cells.length)), edge = { style: "single", size: 4, color: LINE } as const, edges = { top: edge, bottom: edge, left: edge, right: edge };
    const drawn = [];
    for (const row of rows) {
      const cells = [];
      for (let at = 0; at < columns; at++) {
        const cell = row.cells[at], side = cell?.style.textAlign;
        cells.push(new TableCell({ borders: edges, margins: { top: 60, bottom: 60, left: 110, right: 110 }, ...(row.header ? { shading: { type: "clear", fill: GREY } } : {}), children: [new Paragraph({ ...(side === "center" || side === "right" ? { alignment: side } : {}), children: cell ? await this.words(cell, row.header ? { bold: true } : {}) : [] })] }));
      }
      drawn.push(new TableRow({ tableHeader: row.header, cantSplit: true, children: cells }));
    }
    // Two tables one after another would become one without a paragraph between them.
    return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: drawn }), new Paragraph({ spacing: { after: 120 }, children: [] })];
  }

  private async list(node: HTMLElement, place: Place): Promise<Block[]> {
    const ordered = node.localName === "ol", level = place.list ? place.list.level + 1 : 0, instance = place.list && !ordered ? place.list.instance : ++this.lists, out: Block[] = [];
    for (const item of Array.from(node.children)) {
      const task = item.querySelector(":scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > p > input[type=checkbox], :scope > p > label > input[type=checkbox]");
      const own: Place = { ...place, list: task ? null : { ordered, level, instance }, indent: place.indent + level + 1 };
      const inner = await this.blocks(item as HTMLElement, own);
      out.push(...(inner.length ? inner : [this.paragraph([], own)]));
    }
    return out;
  }

  private async quoted(node: HTMLElement, place: Place): Promise<Block[]> {
    return this.blocks(node, { ...place, list: null, indent: place.indent + 1, quote: true });
  }

  /** One element that stands on its own; null for one that belongs to the words around it. */
  private async block(node: HTMLElement, place: Place): Promise<Block[] | null> {
    const { HeadingLevel } = this.docx, name = node.localName;
    if (node.matches(".mermaid-container, .chart-container")) { const picture = await pictureOfFigure(node); return picture ? [this.paragraph([this.picture(picture, "")], { ...place, list: null }, { alignment: "center" })] : []; }
    if (node.matches(".footnotes, style, script")) return [];
    if (node.matches("section, eqn") && node.querySelector("math") && !node.querySelector("p")) return [this.paragraph(await this.element(node.matches("eqn") ? node : node.querySelector<HTMLElement>("eqn, .katex")!, {}), { ...place, list: null }, { alignment: "center" })];
    if (/^h[1-6]$/.test(name)) return [this.paragraph(await this.words(node), { ...place, list: null }, { heading: HeadingLevel[`HEADING_${name[1]}` as "HEADING_1"], spacing: { before: 280, after: 120 }, keepNext: true })];
    switch (name) {
      case "p": case "summary": return [this.paragraph(await this.words(node, name === "summary" ? { bold: true } : {}), place)];
      case "ul": case "ol": return this.list(node, place);
      case "pre": return [this.code(node, place)];
      case "hr": return [this.paragraph([], { ...place, list: null }, { border: { bottom: { style: "single", size: 6, space: 1, color: LINE } } })];
      case "blockquote": return this.quoted(node, place);
      case "table": return this.table(Array.from((node as HTMLTableElement).rows, row => ({ header: row.parentElement?.localName === "thead", cells: Array.from(row.cells) })));
      case "dl": { const values = Array.from(node.querySelectorAll("dd")); return this.table(Array.from(node.querySelectorAll("dt"), (term, at) => ({ header: false, cells: [term, values[at]] }))); }
      case "div": case "section": case "article": case "details": case "figure":
        if (node.matches(".callout-title")) return [this.paragraph(await this.words(node, { bold: true }), place)];
        return node.matches(".callout, .note-embed") ? this.quoted(node, place) : this.blocks(node, place);
      default: return null;
    }
  }

  /** What is in `parent`: its blocks, and the words between them as paragraphs. Only the first paragraph of an item of a list has its sign. */
  async blocks(parent: HTMLElement, place: Place = { list: null, indent: 0, quote: false }): Promise<Block[]> {
    const out: Block[] = [];
    let loose: ParagraphChild[] = [], now = place;
    const later = (): void => { if (place.list) now = { ...place, list: null }; };
    const flush = (): void => { if (loose.length) { out.push(this.paragraph(loose, now)); later(); } loose = []; };
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) { const text = (node.textContent ?? "").replace(/\s+/g, " "); if (text.trim() || (text && loose.length)) loose.push(this.run(text, {})); continue; }
      if (!(node instanceof HTMLElement)) continue;
      const nested = node.localName === "ul" || node.localName === "ol";
      if (!this.standsAlone(node)) { loose.push(...await this.element(node, {})); continue; }
      flush();
      out.push(...await this.block(node, nested ? place : now) ?? []);
      if (!nested) later();
    }
    flush();
    return out;
  }

  private standsAlone(node: HTMLElement): boolean {
    return node.matches("p, h1, h2, h3, h4, h5, h6, ul, ol, pre, hr, blockquote, table, dl, div, section, article, details, summary, figure, eqn, style, script");
  }
}

/** The DOCX file of a page drawn for paper. */
export async function docxOf(page: HTMLElement, title: string): Promise<Uint8Array> {
  const docx = await import("docx"), writer = new Writer(docx, page), children = await writer.blocks(page);
  const levels = (ordered: boolean) => Array.from({ length: LEVELS }, (_, level) => ({ level, format: ordered ? docx.LevelFormat.DECIMAL : docx.LevelFormat.BULLET, text: ordered ? `%${level + 1}.` : ["•", "◦", "▪"][level % 3], alignment: docx.AlignmentType.LEFT, style: { paragraph: { indent: { left: (level + 1) * STEP, hanging: 300 } } } }));
  const heading = (size: number) => ({ run: { size, bold: true, color: "191C1C", font: "Segoe UI" } });
  const file = new docx.Document({
    title, creator: "", features: { updateFields: false },
    styles: { default: { document: { run: { font: "Segoe UI", size: 22 }, paragraph: { spacing: { line: 290 } } }, heading1: heading(38), heading2: heading(31), heading3: heading(26), heading4: heading(23), heading5: heading(22), heading6: heading(22) } },
    numbering: { config: [{ reference: "bullets", levels: levels(false) }, { reference: "ordered", levels: levels(true) }] },
    footnotes: writer.footnotes,
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1300, bottom: 1300, left: 1440, right: 1440 } } }, children }],
  });
  return new Uint8Array(await (await docx.Packer.toBlob(file)).arrayBuffer());
}
