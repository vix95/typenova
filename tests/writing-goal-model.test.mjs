import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/documents/writing-goal-model.js");

test("words are counted without the marks of Markdown", async () => {
  const { countWords, wordsAdded } = await model();
  assert.equal(countWords("## Zażółć gęślą jaźń"), 3);
  assert.equal(countWords("- [ ] don't stop, well-known 2026"), 4);
  assert.equal(countWords("**  ** --- |"), 0);
  assert.equal(wordsAdded("one two", "one two three"), 1);
  assert.equal(wordsAdded("one tw", "one two"), 0, "a word that grows is one word");
  assert.equal(wordsAdded("one two three", "one"), -2);
});

test("the goal and the stored days are read safely", async () => {
  const { readGoal, readDays } = await model();
  assert.equal(readGoal("500"), 500);
  for (const bad of [null, "", "0", "-3", "1.5", "abc", "1000000"]) assert.equal(readGoal(bad), 0, String(bad));
  assert.deepEqual(readDays({ "2026-12-22": { words: 10.4, minutes: 3, last: 600 }, bad: { words: 1, minutes: 1 }, "2026-12-21": { words: "x" } }), { "2026-12-22": { words: 10, minutes: 3, last: 600 } });
  assert.deepEqual(readDays([1]), {});
});

test("edits add words and minutes to their day, never below zero", async () => {
  const { recordEdit } = await model();
  let days = recordEdit({}, "2026-12-22", 5, 600);
  days = recordEdit(days, "2026-12-22", 3, 600);
  assert.deepEqual(days["2026-12-22"], { words: 8, minutes: 1, last: 600 }, "the same minute counts once");
  days = recordEdit(days, "2026-12-22", -20, 601);
  assert.deepEqual(days["2026-12-22"], { words: 0, minutes: 2, last: 601 });
  // At most 400 days are kept, the newest.
  const dated = {};
  for (let i = 0; i < 405; i++) { const d = new Date(2025, 0, 1 + i); dated[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`] = { words: 1, minutes: 1, last: 0 }; }
  const kept = recordEdit(dated, "2026-12-22", 1, 0);
  assert.equal(Object.keys(kept).length, 400);
  assert.ok(kept["2026-12-22"]);
});

test("the days in a row with the goal reached", async () => {
  const { streak } = await model();
  const days = { "2026-12-19": { words: 600, minutes: 1, last: 0 }, "2026-12-20": { words: 500, minutes: 1, last: 0 }, "2026-12-21": { words: 700, minutes: 1, last: 0 }, "2026-12-22": { words: 100, minutes: 1, last: 0 } };
  assert.equal(streak(days, "2026-12-22", 500), 3, "today is not reached yet: up to yesterday");
  assert.equal(streak({ ...days, "2026-12-22": { words: 500, minutes: 1, last: 0 } }, "2026-12-22", 500), 4);
  assert.equal(streak(days, "2026-12-22", 650), 1, "only yesterday");
  assert.equal(streak(days, "2026-12-22", 800), 0, "yesterday missed it");
  assert.equal(streak(days, "2026-12-22", 0), 0);
  assert.equal(streak({ "2026-12-31": { words: 9, minutes: 1, last: 0 }, "2027-01-01": { words: 9, minutes: 1, last: 0 } }, "2027-01-01", 5), 2, "across the year");
});
