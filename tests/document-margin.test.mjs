import test from "node:test";
import assert from "node:assert/strict";

const { groupLines, headingsWithRoom, inRanges, joinSpans, lastNotAfter, notesOfSections } = await import("../.test-build/editor/document-margin-model.js");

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

test("changes that fall on the same pixels are one mark for all of their lines", () => {
  assert.deepEqual(joinSpans([{ from: 1, to: 2, top: 0, bottom: .2 }, { from: 9, to: 9, top: .9, bottom: 1 }, { from: 400, to: 410, top: 40, bottom: 41 }], 1), [{ from: 1, to: 9, top: 0, bottom: 1 }, { from: 400, to: 410, top: 40, bottom: 41 }]);
});

test("a line finds its heading and its range", () => {
  const lines = [3, 10, 20].map(line => ({ line }));
  assert.deepEqual([1, 3, 12, 99].map(line => lastNotAfter(lines, line)), [-1, 0, 1, 2]);
  assert.deepEqual([1, 2, 5, 6, 9].map(line => inRanges([{ from: 2, to: 5 }, { from: 9, to: 12 }], line)), [false, true, true, false, true]);
});
