/** A Jupyter notebook as cells: reading and writing the `.ipynb` format (nbformat 4) and turning what a kernel says into the outputs of a cell. Pure, no page. */

export type CellKind = "code" | "markdown" | "raw";

/** An output of a code cell, as nbformat keeps it (`data` values are strings; nbformat may split them into lines). */
export type Output =
  | { output_type: "stream"; name: "stdout" | "stderr"; text: string }
  | { output_type: "display_data"; data: Record<string, string>; metadata: Record<string, unknown> }
  | { output_type: "execute_result"; data: Record<string, string>; metadata: Record<string, unknown>; execution_count: number | null }
  | { output_type: "error"; ename: string; evalue: string; traceback: string[] };

export interface Cell {
  id: string;
  cell_type: CellKind;
  source: string;
  metadata: Record<string, unknown>;
  outputs: Output[];
  execution_count: number | null;
  /** Anything else the cell had (attachments ...), written back as it was. */
  rest: Record<string, unknown>;
}

export interface Notebook {
  cells: Cell[];
  metadata: Record<string, unknown>;
  nbformat: number;
  nbformat_minor: number;
  rest: Record<string, unknown>;
}

/** What a kernel sends while a cell runs (`runner.py`). */
export type KernelMessage =
  | { t: "stream"; id: number | null; name: "stdout" | "stderr"; text: string }
  | { t: "display"; id: number | null; data: Record<string, unknown>; result?: boolean; count?: number }
  | { t: "error"; id: number | null; ename: string; evalue: string; traceback: string[] }
  | { t: "clear"; id: number | null; wait?: boolean }
  | { t: "done"; id: number | null; count: number | null; ok: boolean }
  | { t: "ready"; version: string; executable: string; ipython: boolean }
  | { t: "log"; text: string }
  | { t: "exit"; code: number | null };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
/** nbformat keeps text as one string or as a list of lines. */
export const joined = (value: unknown): string => (Array.isArray(value) ? value.map(String).join("") : typeof value === "string" ? value : "");

let sequence = 0;
/** An id of a new cell (nbformat 4.5 wants one: letters, digits, - and _). */
export function newCellId(): string {
  sequence = (sequence + 1) % 0x10000;
  return `${Date.now().toString(36)}${sequence.toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(0, 32);
}

function readData(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([mime, data]) => [mime, typeof data === "string" || Array.isArray(data) ? joined(data) : JSON.stringify(data)]));
}

function readOutput(value: unknown): Output | null {
  if (!isRecord(value)) return null;
  switch (value.output_type) {
    case "stream": return { output_type: "stream", name: value.name === "stderr" ? "stderr" : "stdout", text: joined(value.text) };
    case "display_data": return { output_type: "display_data", data: readData(value.data), metadata: isRecord(value.metadata) ? value.metadata : {} };
    case "execute_result": return { output_type: "execute_result", data: readData(value.data), metadata: isRecord(value.metadata) ? value.metadata : {}, execution_count: typeof value.execution_count === "number" ? value.execution_count : null };
    case "error": return { output_type: "error", ename: String(value.ename ?? ""), evalue: String(value.evalue ?? ""), traceback: Array.isArray(value.traceback) ? value.traceback.map(String) : [] };
    default: return null;
  }
}

function readCell(value: unknown): Cell | null {
  if (!isRecord(value)) return null;
  const { id, cell_type, source, metadata, outputs, execution_count, ...rest } = value;
  const kind: CellKind = cell_type === "markdown" || cell_type === "raw" ? cell_type : "code";
  return {
    id: typeof id === "string" && id ? id : newCellId(),
    cell_type: kind,
    source: joined(source),
    metadata: isRecord(metadata) ? metadata : {},
    outputs: kind === "code" && Array.isArray(outputs) ? outputs.map(readOutput).filter((output): output is Output => output !== null) : [],
    execution_count: kind === "code" && typeof execution_count === "number" ? execution_count : null,
    rest,
  };
}

/** Reads the text of an `.ipynb` file; an empty file is an empty notebook. Throws with a reason for anything else. */
export function parseNotebook(text: string): Notebook {
  if (!text.trim()) return emptyNotebook();
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || !Array.isArray(value.cells)) throw new Error("not a notebook: there is no list of cells");
  const { cells, metadata, nbformat, nbformat_minor, ...rest } = value;
  return {
    cells: (cells as unknown[]).map(readCell).filter((cell): cell is Cell => cell !== null),
    metadata: isRecord(metadata) ? metadata : {},
    nbformat: typeof nbformat === "number" ? nbformat : 4,
    nbformat_minor: typeof nbformat_minor === "number" ? Math.max(nbformat_minor, 5) : 5,
    rest,
  };
}

export function emptyNotebook(): Notebook {
  return { cells: [newCell("code")], metadata: { kernelspec: { display_name: "Python 3", language: "python", name: "python3" }, language_info: { name: "python" } }, nbformat: 4, nbformat_minor: 5, rest: {} };
}

export function newCell(kind: CellKind, source = ""): Cell {
  return { id: newCellId(), cell_type: kind, source, metadata: {}, outputs: [], execution_count: null, rest: {} };
}

/** nbformat writes text as lines, each with its line break but the last. */
export function lines(text: string): string[] {
  if (!text) return [];
  const parts = text.split(/(?<=\n)/);
  return parts;
}

const TEXT_MIMES = /^(text\/|application\/(json|javascript)|image\/svg)/;

function writeOutput(output: Output): Record<string, unknown> {
  if (output.output_type === "stream") return { output_type: "stream", name: output.name, text: lines(output.text) };
  if (output.output_type === "error") return { output_type: "error", ename: output.ename, evalue: output.evalue, traceback: output.traceback };
  const data = Object.fromEntries(Object.entries(output.data).map(([mime, value]) => [mime, TEXT_MIMES.test(mime) ? lines(value) : value]));
  return output.output_type === "execute_result"
    ? { output_type: "execute_result", data, metadata: output.metadata, execution_count: output.execution_count }
    : { output_type: "display_data", data, metadata: output.metadata };
}

function writeCell(cell: Cell): Record<string, unknown> {
  const base: Record<string, unknown> = { ...cell.rest, cell_type: cell.cell_type, id: cell.id, metadata: cell.metadata, source: lines(cell.source) };
  if (cell.cell_type === "code") { base.execution_count = cell.execution_count; base.outputs = cell.outputs.map(writeOutput); }
  return base;
}

/** The text of the `.ipynb` file, indented by one space as Jupyter writes it, so that a saved notebook changes only where it was changed. */
export function serializeNotebook(notebook: Notebook): string {
  const value = { ...notebook.rest, cells: notebook.cells.map(writeCell), metadata: notebook.metadata, nbformat: notebook.nbformat, nbformat_minor: notebook.nbformat_minor };
  return `${JSON.stringify(value, null, 1)}\n`;
}

/** The colours of a terminal in a traceback ("\x1b[31m") are left out: the notebook draws errors itself. */
export const withoutColours = (text: string): string => text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");

/**
 * The outputs of a cell after one more message of its kernel: consecutive stream text of the same kind is one output,
 * a "clear" empties the outputs (with `wait`, only when the next output comes).
 */
export function applyMessage(outputs: readonly Output[], message: KernelMessage, pendingClear = false): { outputs: Output[]; pendingClear: boolean } {
  let next = pendingClear && (message.t === "stream" || message.t === "display" || message.t === "error") ? [] : [...outputs];
  let clear = pendingClear && !(message.t === "stream" || message.t === "display" || message.t === "error");
  switch (message.t) {
    case "stream": {
      const last = next[next.length - 1];
      if (last?.output_type === "stream" && last.name === message.name) next[next.length - 1] = { ...last, text: last.text + message.text };
      else next.push({ output_type: "stream", name: message.name, text: message.text });
      break;
    }
    case "display": {
      const data = readData(message.data);
      next.push(message.result ? { output_type: "execute_result", data, metadata: {}, execution_count: message.count ?? null } : { output_type: "display_data", data, metadata: {} });
      break;
    }
    case "error": next.push({ output_type: "error", ename: message.ename, evalue: message.evalue, traceback: message.traceback.map(withoutColours) }); break;
    case "clear": if (message.wait) clear = true; else next = []; break;
    default: break;
  }
  return { outputs: next, pendingClear: clear };
}

/** The table inside an HTML output (a pandas DataFrame, ...), as text only: the HTML of an output never enters the page. */
export interface PlainTable { head: string[][]; body: string[][] }

/** A Python a notebook can run with (`notebook_pythons`). */
export interface Interpreter { path: string; version: string; kind: "venv" | "own" | "system"; home: string | null; ipython: boolean }

/** The Python to use: the one chosen last for this folder, else an environment of the project, else one with IPython, else any. */
export function preferredInterpreter(list: readonly Interpreter[], remembered?: string | null): Interpreter | undefined {
  const same = (a: string, b: string) => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();
  return (remembered ? list.find(item => same(item.path, remembered)) : undefined)
    ?? list.find(item => item.kind === "venv")
    ?? list.find(item => item.ipython)
    ?? list.find(item => item.kind === "own")
    ?? list[0];
}
