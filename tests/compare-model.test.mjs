import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/documents/compare-model.js");
const show = rows => rows.map(row => `${row.kind === "same" ? " " : "~"} ${row.left ? `${row.left.number}:${row.left.text}` : "-"} | ${row.right ? `${row.right.number}:${row.right.text}` : "-"}`);

test("two texts side by side, a changed stretch paired", async () => {
  const { compareTexts } = await model();
  const result = compareTexts("# Plan\nStage 1\nStage 2\nNote\n", "# Plan\nStage 1 by Friday\nStage 2\nStage 3\n");
  assert.deepEqual(show(result.rows), [
    "  1:# Plan | 1:# Plan",
    "~ 2:Stage 1 | 2:Stage 1 by Friday",
    "  3:Stage 2 | 3:Stage 2",
    "~ 4:Note | 4:Stage 3",
  ]);
  assert.deepEqual(result.changes, [1, 3]);
  assert.equal(result.rough, false);
});

test("lines only one side has, the same texts and empty ones", async () => {
  const { compareTexts } = await model();
  assert.deepEqual(show(compareTexts("a\nb\n", "a\nx\ny\nb\n").rows), ["  1:a | 1:a", "~ - | 2:x", "~ - | 3:y", "  2:b | 4:b"]);
  assert.deepEqual(compareTexts("same\n", "same\n").changes, []);
  assert.deepEqual(compareTexts("", "").rows, [{ left: { number: 1, text: "" }, right: { number: 1, text: "" }, kind: "same" }]);
  assert.deepEqual(show(compareTexts("a\r\nb", "a\nb\n").rows), ["  1:a | 1:a", "  2:b | 2:b"], "line ends do not matter");
});
