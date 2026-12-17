import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/notebook/notebook-model.js");

const file = JSON.stringify({
  cells: [
    { cell_type: "markdown", id: "m1", metadata: {}, source: ["# Title\n", "text"] },
    { cell_type: "code", id: "c1", metadata: { tags: ["x"] }, execution_count: 3, source: "print(1)\n1+1", outputs: [
      { output_type: "stream", name: "stdout", text: ["1\n"] },
      { output_type: "execute_result", execution_count: 3, metadata: {}, data: { "text/plain": ["2"] } },
    ] },
    { cell_type: "raw", metadata: {}, source: "raw", attachments: { a: 1 } },
  ],
  metadata: { kernelspec: { name: "python3" } }, nbformat: 4, nbformat_minor: 4, custom: true,
}, null, 1);

test("a notebook is read into cells and written back in the format of the file", async () => {
  const m = await model();
  const notebook = m.parseNotebook(file);
  assert.deepEqual(notebook.cells.map(cell => [cell.cell_type, cell.source]), [["markdown", "# Title\ntext"], ["code", "print(1)\n1+1"], ["raw", "raw"]]);
  assert.equal(notebook.cells[1].execution_count, 3);
  assert.equal(notebook.cells[1].outputs[1].data["text/plain"], "2");
  assert.ok(notebook.cells[2].id, "a cell without an id gets one");
  const written = JSON.parse(m.serializeNotebook(notebook));
  assert.deepEqual(written.cells[0].source, ["# Title\n", "text"], "text as lines with their breaks");
  assert.deepEqual(written.cells[1].metadata, { tags: ["x"] });
  assert.deepEqual(written.cells[1].outputs[0], { output_type: "stream", name: "stdout", text: ["1\n"] });
  assert.deepEqual(written.cells[2].attachments, { a: 1 }, "what the notebook had stays");
  assert.equal(written.custom, true);
  assert.equal(written.nbformat_minor, 5, "cells have ids, so the minor version is at least 5");
  assert.equal(m.serializeNotebook(m.parseNotebook(m.serializeNotebook(notebook))), m.serializeNotebook(notebook), "writing is stable");
  assert.throws(() => m.parseNotebook("{\"a\":1}"), /no list of cells/);
  assert.equal(m.parseNotebook("").cells.length, 1, "an empty file is a new notebook with one cell");
});

test("what the kernel sends becomes the outputs of the cell", async () => {
  const m = await model();
  let state = { outputs: [], pendingClear: false };
  const add = message => { state = m.applyMessage(state.outputs, message, state.pendingClear); };
  add({ t: "stream", id: 1, name: "stdout", text: "a" });
  add({ t: "stream", id: 1, name: "stdout", text: "b\n" });
  add({ t: "stream", id: 1, name: "stderr", text: "warn\n" });
  add({ t: "display", id: 1, data: { "image/png": "AAA", "text/plain": "<Figure>" } });
  add({ t: "display", id: 1, data: { "text/plain": "42" }, result: true, count: 7 });
  add({ t: "error", id: 1, ename: "ValueError", evalue: "bad", traceback: ["\x1b[31mValueError\x1b[0m: bad"] });
  assert.deepEqual(state.outputs.map(output => output.output_type), ["stream", "stream", "display_data", "execute_result", "error"]);
  assert.equal(state.outputs[0].text, "ab\n", "stream text of one kind is one output");
  assert.equal(state.outputs[3].execution_count, 7);
  assert.deepEqual(state.outputs[4].traceback, ["ValueError: bad"], "no terminal colours");
  add({ t: "clear", id: 1, wait: true });
  assert.equal(state.outputs.length, 5, "a clear that waits keeps the outputs until the next one");
  add({ t: "stream", id: 1, name: "stdout", text: "new" });
  assert.deepEqual(state.outputs.map(output => output.text), ["new"]);
  add({ t: "clear", id: 1 });
  assert.equal(state.outputs.length, 0);
});

test("the Python of a notebook: the last one chosen, else an environment of the project", async () => {
  const m = await model();
  const list = [
    { path: "D:\\p\\.venv\\Scripts\\python.exe", version: "3.12.1", kind: "venv", home: "D:\\p\\.venv", ipython: false },
    { path: "C:\\own\\python.exe", version: "3.12.10", kind: "own", home: null, ipython: false },
    { path: "C:\\Python312\\python.exe", version: "3.12.0", kind: "system", home: null, ipython: true },
  ];
  assert.equal(m.preferredInterpreter(list)?.kind, "venv");
  assert.equal(m.preferredInterpreter(list, "c:/python312/PYTHON.exe")?.kind, "system");
  assert.equal(m.preferredInterpreter(list.slice(1))?.kind, "system", "one with IPython before the own one");
  assert.equal(m.preferredInterpreter([]), undefined);
});
