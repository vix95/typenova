import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/reading/book-model.js");

test("a book has two pages side by side, numbered, turned a spread at a time", async () => {
  const m = await model();
  const size = m.bookSize(1400, 900);
  assert.equal(size.pageWidth, 624);
  assert.equal(size.pageHeight, 900 - 96 - 28);
  assert.equal(m.bookSize(4000, 900).pageWidth, 640, "a page is not wider than a page is read");
  assert.equal(m.bookSize(300, 900).pageWidth, 220);
  // Five columns of text: five pages, three spreads, the last with one page.
  const width = 5 * size.pageWidth + 4 * size.gap;
  assert.equal(m.pageCount(width, size), 5);
  assert.equal(m.spreadCount(5), 3);
  assert.deepEqual(m.spreadNumbers(0, 5), { left: 1, right: 2 });
  assert.deepEqual(m.spreadNumbers(2, 5), { left: 5, right: null });
  assert.equal(m.clampSpread(7, 5), 2);
  assert.equal(m.clampSpread(-1, 5), 0);
  assert.equal(m.spreadOffset(1, size), 2 * (size.pageWidth + size.gap));
  assert.equal(m.pageAt(m.pageOffset(3, size) + 10, size), 3);
  assert.equal(m.spreadOf(3), 1);
});

test("after the size changed the same share of the book is shown, and words are found without case", async () => {
  const m = await model();
  assert.equal(m.keepPlace(5, 21, 41), 10, "page 11 of 21 is about page 21 of 41");
  assert.equal(m.keepPlace(0, 1, 30), 0);
  assert.deepEqual(m.matchesIn("Ala ma kota, ALA ma psa", "ala"), [0, 13]);
  assert.deepEqual(m.matchesIn("abc", "  "), []);
});

test("a text is cut into blocks at blank lines, never inside code or math, and a line finds its block", async () => {
  const m = await model();
  const text = ["# Title", "", "One", "two", "", "```js", "a", "", "b", "```", "", "$$", "x", "", "y", "$$", "", "", "Last"].join("\n");
  assert.deepEqual(m.blocksOf(text), [{ start: 0, end: 1 }, { start: 2, end: 4 }, { start: 5, end: 10 }, { start: 11, end: 16 }, { start: 18, end: 19 }]);
  const blocks = m.blocksOf(text);
  assert.equal(m.blockAtLine(blocks, 0), 0);
  assert.equal(m.blockAtLine(blocks, 7), 2, "inside the code block");
  assert.equal(m.blockAtLine(blocks, 16), 4, "a blank line belongs to the next block");
  assert.equal(m.pagesBefore(10000, 2500), 4);
  // Fast enough for a very large text.
  const big = Array.from({ length: 100000 }, (_, i) => (i % 3 === 2 ? "" : `line ${i} with some words`)).join("\n");
  const begin = performance.now();
  assert.ok(m.blocksOf(big).length > 30000);
  assert.ok(performance.now() - begin < 300, "cut in a moment");
});
