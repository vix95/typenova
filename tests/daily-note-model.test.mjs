import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/start/daily-note-model.js");

test("a day's file is named by the pattern and read back", async () => {
  const { fileNameFor, dayOfName, DEFAULT_PATTERN } = await model();
  assert.equal(fileNameFor(DEFAULT_PATTERN, "2026-12-22"), "2026-12-22.md");
  assert.equal(fileNameFor("DD.MM.YYYY dziennik", "2026-01-05"), "05.01.2026 dziennik.md");
  assert.equal(dayOfName(DEFAULT_PATTERN, "2026-12-22.md"), "2026-12-22");
  assert.equal(dayOfName(DEFAULT_PATTERN, "2026-12-22.MD"), "2026-12-22");
  assert.equal(dayOfName("DD.MM.YYYY dziennik", "05.01.2026 dziennik.md"), "2026-01-05");
  assert.equal(dayOfName(DEFAULT_PATTERN, "2026-02-30.md"), null, "no such day");
  assert.equal(dayOfName(DEFAULT_PATTERN, "notes.md"), null);
  assert.equal(dayOfName(DEFAULT_PATTERN, "2026-12-22.txt"), null);
  assert.equal(dayOfName("DD.MM.YYYY", "05x01x2026.md"), null, "a dot of the pattern is a dot");
});

test("a pattern must hold the date and only what a file name can have", async () => {
  const { patternProblem } = await model();
  assert.equal(patternProblem("YYYY-MM-DD"), null);
  assert.equal(patternProblem("YYYY-MM"), "parts");
  assert.equal(patternProblem("YYYY/MM/DD"), "characters");
  assert.equal(patternProblem("YYYY-MM-DD."), "characters");
  assert.equal(patternProblem(" YYYY-MM-DD"), "characters");
});

test("a month is six weeks from Monday", async () => {
  const { monthWeeks } = await model();
  const december = monthWeeks(2026, 11);
  assert.equal(december.length, 42);
  assert.deepEqual(december[0], { day: "2026-11-30", date: 30, inMonth: false }, "1 December 2026 is a Tuesday");
  assert.deepEqual(december[1], { day: "2026-12-01", date: 1, inMonth: true });
  assert.equal(december.filter(cell => cell.inMonth).length, 31);
  assert.equal(monthWeeks(2026, 1)[0].day, "2026-01-26", "February 2026 starts on a Sunday");
});

test("a new note from a template, or a heading alone", async () => {
  const { noteText } = await model();
  assert.equal(noteText(null, "2026-12-22", "wtorek, 22 grudnia 2026"), "# wtorek, 22 grudnia 2026\n\n");
  assert.equal(noteText("# {title}\n\nData: {data} / {date}\n", "2026-12-22", "Tuesday"), "# Tuesday\n\nData: 2026-12-22 / 2026-12-22\n");
});
