/** The blocks of the Writer mode that take more than a line: a table is drawn as a table whose cells are edited in place, a display formula (`$$ … $$`) as a formula, a fenced code block as the preview draws code (a Mermaid or chart block as its diagram). CodeMirror asks for block decorations from a state field, so they are found in the whole syntax tree: only top-level nodes are looked at, only when the text or the tree changed. A caret that moves only decides which of the found blocks show their Markdown, so it costs nothing in a long document. */
import { syntaxTree } from "@codemirror/language";
import { StateField, type ChangeSet, type EditorState, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { languageLabel, mathBlock, touches } from "./writer-model";
import { EditableTableWidget } from "./table-widget";
import { CodeBlockWidget, DiagramWidget, MathWidget } from "./writer-widgets";

const DIAGRAMS = new Set(["mermaid", "chart"]);

/** The widget for a top-level fenced code block: a diagram for Mermaid and chart blocks, the highlighted code for any other. */
function fenced(state: EditorState, from: number, to: number, infoText: string): Decoration {
  const { doc } = state;
  const first = doc.lineAt(from).number, last = doc.lineAt(to).number;
  const closed = last > first && /^\s*(?:```|~~~)/.test(doc.line(last).text);
  const lines: string[] = [];
  for (let number = first + 1; number <= (closed ? last - 1 : last); number++) lines.push(doc.line(number).text);
  const language = languageLabel(infoText).toLowerCase();
  const source = lines.join("\n");
  return Decoration.replace({ widget: DIAGRAMS.has(language) ? new DiagramWidget(source, language, lines.length) : new CodeBlockWidget(source, language, lines.length), block: true });
}

/** The places of `$$` between two positions of the text. */
function dollarsBetween(doc: Text, from: number, to: number): number[] {
  const found: number[] = [];
  const text = doc.sliceString(from, to);
  for (let at = text.indexOf("$$"); at >= 0; at = text.indexOf("$$", at + 1)) found.push(from + at);
  return found;
}

/** The places of `$$` after a change: the ones outside it move along, the changed part is read again. Paragraphs without one need not be read at all. */
function dollarsAfter(old: readonly number[], doc: Text, changes: ChangeSet): number[] {
  const kept = old.filter(at => !changes.touchesRange(Math.max(0, at - 1), at + 3)).map(at => changes.mapPos(at, 1));
  const read: number[] = [];
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => { read.push(...dollarsBetween(doc, Math.max(0, fromB - 4), Math.min(doc.length, toB + 4))); });
  return [...new Set([...kept, ...read])].sort((a, b) => a - b);
}

function rangesOf(state: EditorState, dollars: readonly number[]): Range<Decoration>[] {
  const found: Range<Decoration>[] = [];
  const { doc } = state;
  const tree = syntaxTree(state);
  const cursor = tree.cursor();
  if (cursor.firstChild()) do {
    if (cursor.name !== "Table" && cursor.name !== "FencedCode") continue;
    const from = doc.lineAt(cursor.from).from, to = doc.lineAt(cursor.to).to;
    if (cursor.name === "Table") { found.push(Decoration.replace({ widget: new EditableTableWidget(doc.sliceString(from, to)), block: true }).range(from, to)); continue; }
    const info = cursor.node.getChild("CodeInfo");
    found.push(fenced(state, from, to, info ? doc.sliceString(info.from, info.to) : "").range(from, to));
  } while (cursor.nextSibling());
  let done = -1;
  for (const at of dollars) {
    if (at < done) continue;
    let node = tree.resolve(at, 1);
    while (node.parent && node.parent.name !== "Document") node = node.parent;
    if (node.name !== "Paragraph" || node.parent?.name !== "Document") continue;
    const from = doc.lineAt(node.from).from, to = doc.lineAt(node.to).to;
    done = to;
    const latex = mathBlock(doc.sliceString(from, to));
    if (latex) found.push(Decoration.replace({ widget: new MathWidget(latex, true, true), block: true }).range(from, to));
  }
  return found.sort((a, b) => a.from - b.from);
}

interface Blocks {
  all: readonly Range<Decoration>[];
  dollars: readonly number[];
  /** Which of `all` show their Markdown now (the caret is in them). */
  open: string;
  shown: DecorationSet;
}

function show(state: EditorState, all: readonly Range<Decoration>[], dollars: readonly number[], previous?: Blocks): Blocks {
  const ranges = state.selection.ranges;
  const open: number[] = [];
  all.forEach((block, index) => { if (touches(ranges, block.from, block.to)) open.push(index); });
  const key = open.join(",");
  if (previous?.all === all && previous.open === key) return previous;
  const closed = open.length ? all.filter((_block, index) => !open.includes(index)) : all;
  return { all, dollars, open: key, shown: Decoration.set([...closed]) };
}

/** The top-level tables, display formulas, code blocks and diagrams that are drawn as widgets now (the others, and the ones with the caret in them, show their Markdown). */
export const writerBlocks = StateField.define<Blocks>({
  create: state => { const dollars = dollarsBetween(state.doc, 0, state.doc.length); return show(state, rangesOf(state, dollars), dollars); },
  update: (value, transaction) => {
    const { state } = transaction;
    if (transaction.docChanged || syntaxTree(state) !== syntaxTree(transaction.startState)) {
      const dollars = transaction.docChanged ? dollarsAfter(value.dollars, state.doc, transaction.changes) : value.dollars;
      return show(state, rangesOf(state, dollars), dollars);
    }
    return transaction.selection ? show(state, value.all, value.dollars, value) : value;
  },
  provide: field => EditorView.decorations.from(field, value => value.shown),
});
