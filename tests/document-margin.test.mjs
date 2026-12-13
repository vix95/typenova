import test from "node:test";
import assert from "node:assert/strict";

const { groupLines, headingsWithRoom, notesOfSections } = await import("../.test-build/editor/document-margin-model.js");

test("lines that follow each other are one fragment", () => {
  assert.deepEqual(groupLines([{ line: 7 }, { line: 3 }, { line: 4 }, { line: 4 }]), [{ from: 3, to: 4 }, { from: 7, to: 7 }]);
  assert.deepEqual(groupLines([]), []);
});

test("a section knows what is in it, and nothing belongs to the text before the first heading", () => {
  const notes = notesOfSections([3, 10], [1, 4], [10]);
  assert.deepEqual(notes, [{ changed: true, bookmark: false }, { changed: false, bookmark: true }]);
});

test("names are written where they have room: the current heading first, then the higher ones", () => {
  const at = (top, level, here = false) => ({ top, level, here });
  assert.deepEqual(headingsWithRoom([at(0, 1), at(5, 2), at(40, 3), at(46, 2, true)], 15, 400), [true, false, false, true]);
  assert.deepEqual(headingsWithRoom([at(398, 1)], 15, 400), [true], "the last one is moved up so that it fits");
  assert.deepEqual(headingsWithRoom([at(0, 1)], 15, 10), [false]);
});
