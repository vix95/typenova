import test from "node:test";
import assert from "node:assert/strict";

const { groupLines, notesOfSections } = await import("../.test-build/editor/document-margin-model.js");

test("lines that follow each other are one fragment", () => {
  assert.deepEqual(groupLines([{ line: 7 }, { line: 3 }, { line: 4 }, { line: 4 }]), [{ from: 3, to: 4 }, { from: 7, to: 7 }]);
  assert.deepEqual(groupLines([]), []);
});

test("a section knows what is in it, and nothing belongs to the text before the first heading", () => {
  const notes = notesOfSections([3, 10], [1, 4], [10]);
  assert.deepEqual(notes, [{ changed: true, bookmark: false }, { changed: false, bookmark: true }]);
});
