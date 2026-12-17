/** One cell of a notebook on the page: its own small editor, the button that runs it, its number and its outputs (code), or its text drawn as a page (Markdown, edited after a double click). */
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { syntaxTheme } from "../editor/themes";
import { langText } from "../i18n/language";
import { ensurePreviewFallbackRenderer } from "../preview/preview-fallback";
import { el, iconButton } from "../ui/element";
import { drawOutputs } from "./notebook-output";
import type { Cell } from "./notebook-model";

export type RunHow = "stay" | "next" | "insert";

export interface CellActions {
  changed(cell: Cell): void;
  run(cell: Cell, how: RunHow): void;
  move(cell: Cell, step: -1 | 1): void;
  add(after: Cell, kind: "code" | "markdown"): void;
  remove(cell: Cell): void;
  turn(cell: Cell, kind: "code" | "markdown"): void;
  focusNeighbour(cell: Cell, step: -1 | 1): void;
}

const cellTheme = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "var(--ink)" },
  ".cm-content": { fontFamily: "var(--tn-font-mono)", fontSize: "var(--editor-font-size)", lineHeight: "1.6", padding: "8px 0" },
  ".cm-line": { padding: "0 12px" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor": { borderLeftColor: "var(--ink)", borderLeftWidth: "2px" },
  ".cm-selectionBackground": { backgroundColor: "var(--ui-selection) !important" },
});

let python: Promise<import("@codemirror/language").LanguageSupport | null> | null = null;
const pythonSupport = () => (python ??= LanguageDescription.matchFilename(languages, "cell.py")?.load().catch(() => null) ?? Promise.resolve(null));

export class CellView {
  readonly element = el("section", "nb-cell");
  readonly editor: EditorView;
  private readonly count = el("span", "nb-count");
  private readonly outputs = el("div", "nb-outputs");
  private readonly page = el("div", "nb-page markdown-body");
  private readonly language = new Compartment();
  private editing = false;

  constructor(readonly cell: Cell, private readonly actions: CellActions) {
    this.element.dataset.cell = cell.id;
    this.element.classList.add(`nb-${cell.cell_type}`);
    const run = (how: RunHow) => () => { this.actions.run(this.cell, how); return true; };
    this.editor = new EditorView({
      state: EditorState.create({
        doc: cell.source,
        extensions: [
          Prec.highest(keymap.of([
            { key: "Shift-Enter", run: run("next") },
            { key: "Mod-Enter", run: run("stay") },
            { key: "Alt-Enter", run: run("insert") },
            { key: "Escape", run: view => { view.contentDOM.blur(); this.element.focus(); return true; } },
            { key: "ArrowUp", run: view => { if (view.state.doc.lineAt(view.state.selection.main.head).number > 1) return false; this.actions.focusNeighbour(this.cell, -1); return true; } },
            { key: "ArrowDown", run: view => { if (view.state.doc.lineAt(view.state.selection.main.head).number < view.state.doc.lines) return false; this.actions.focusNeighbour(this.cell, 1); return true; } },
          ])),
          history(), keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          this.language.of(cell.cell_type === "markdown" ? markdown() : []),
          syntaxTheme(), cellTheme, EditorView.lineWrapping,
          placeholder(cell.cell_type === "markdown" ? langText("Tekst w Markdown…", "Text in Markdown…") : langText("Kod Pythona…", "Python code…")),
          EditorView.updateListener.of(update => { if (update.docChanged) { this.cell.source = update.state.doc.toString(); this.actions.changed(this.cell); } }),
          EditorView.contentAttributes.of({ "aria-label": cell.cell_type === "markdown" ? langText("Tekst komórki", "Text of the cell") : langText("Kod komórki", "Code of the cell") }),
        ],
      }),
    });
    if (cell.cell_type === "code") void pythonSupport().then(support => { if (support) this.editor.dispatch({ effects: this.language.reconfigure(support) }); });
    this.element.tabIndex = -1;
    this.element.append(this.gutter(), this.body(), this.tools());
    this.refresh();
  }

  private gutter(): HTMLElement {
    const gutter = el("div", "nb-gutter");
    if (this.cell.cell_type === "code") {
      gutter.append(iconButton("play", langText("Uruchom komórkę (Shift+Enter)", "Run the cell (Shift+Enter)"), () => this.actions.run(this.cell, "stay"), "nb-run"), this.count);
    }
    return gutter;
  }

  private body(): HTMLElement {
    const body = el("div", "nb-body"), frame = el("div", "nb-editor");
    frame.append(this.editor.dom);
    if (this.cell.cell_type === "markdown") {
      this.page.setAttribute("role", "button");
      this.page.tabIndex = 0;
      this.page.setAttribute("aria-label", langText("Tekst komórki; Enter albo podwójne kliknięcie edytuje", "Text of the cell; Enter or a double click edits it"));
      this.page.addEventListener("dblclick", () => this.edit(true));
      this.page.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); this.edit(true); } });
      this.editor.contentDOM.addEventListener("blur", () => { if (this.cell.source.trim()) window.setTimeout(() => { if (!this.editor.hasFocus) this.edit(false); }, 0); });
      body.append(this.page);
    }
    this.outputs.setAttribute("aria-live", "polite");
    body.append(frame, this.outputs);
    return body;
  }

  private tools(): HTMLElement {
    const tools = el("div", "nb-cell-tools");
    tools.append(
      iconButton("arrowUp", langText("Przesuń komórkę wyżej", "Move the cell up"), () => this.actions.move(this.cell, -1)),
      iconButton("arrowDown", langText("Przesuń komórkę niżej", "Move the cell down"), () => this.actions.move(this.cell, 1)),
      iconButton(this.cell.cell_type === "code" ? "note" : "code", this.cell.cell_type === "code" ? langText("Zmień na tekst (Markdown)", "Turn into text (Markdown)") : langText("Zmień na kod", "Turn into code"), () => this.actions.turn(this.cell, this.cell.cell_type === "code" ? "markdown" : "code")),
      iconButton("trash", langText("Usuń komórkę", "Delete the cell"), () => this.actions.remove(this.cell)),
    );
    return tools;
  }

  /** Markdown: the text as a page, or its source while it is edited (an empty cell is always edited). */
  edit(on: boolean): void {
    if (this.cell.cell_type !== "markdown") return;
    this.editing = on || !this.cell.source.trim();
    this.element.classList.toggle("is-editing", this.editing);
    if (!this.editing) this.page.innerHTML = ensurePreviewFallbackRenderer().render(this.cell.source);
    if (on) requestAnimationFrame(() => this.editor.focus());
  }

  /** The number of the cell, its outputs and its state are drawn again. */
  refresh(state: "idle" | "queued" | "running" = "idle"): void {
    if (this.cell.cell_type === "markdown") { this.edit(this.editing); return; }
    this.count.textContent = state === "idle" ? (this.cell.execution_count === null ? "[ ]" : `[${this.cell.execution_count}]`) : "[*]";
    this.count.setAttribute("aria-label", state === "running" ? langText("Komórka działa", "The cell is running") : state === "queued" ? langText("Komórka czeka", "The cell is waiting") : langText(`Wykonanie ${this.cell.execution_count ?? "—"}`, `Run ${this.cell.execution_count ?? "—"}`));
    this.element.classList.toggle("is-running", state === "running");
    this.element.classList.toggle("is-queued", state === "queued");
    drawOutputs(this.outputs, this.cell.outputs);
  }

  focus(atEnd = false): void {
    if (this.cell.cell_type === "markdown" && !this.editing) { this.page.focus(); return; }
    this.editor.focus();
    const at = atEnd ? this.editor.state.doc.length : 0;
    this.editor.dispatch({ selection: { anchor: at }, scrollIntoView: true });
  }

  destroy(): void { this.editor.destroy(); this.element.remove(); }
}
