import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/git-ui/git-review-model.js");

test("a change is read with three lines around it and the long unchanged stretches folded", async () => {
  const { changeLines } = await model();
  const before = Array.from({ length: 30 }, (_, i) => `line ${i}`);
  const after = [...before];
  after[15] = "line fifteen";
  after.splice(28, 0, "a new line");
  const lines = changeLines(before, after);
  assert.deepEqual(lines.filter(l => l.kind !== "context").map(l => [l.kind, l.kind === "hunk" ? l.folded : l.text]), [
    ["hunk", 12], ["del", "line 15"], ["add", "line fifteen"], ["hunk", 6], ["add", "a new line"],
  ]);
  assert.equal(lines.filter(l => l.kind === "context").length, 3 + 3 + 3 + 2, "three lines around each change (two after the last)");
  assert.deepEqual(changeLines([], ["new file", "two"]).map(l => l.kind), ["add", "add"]);
  assert.deepEqual(changeLines(["a", "b"], ["a", "b"]), []);
});
