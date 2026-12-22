import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/tasks/note-tasks-model.js");

test("the dated tasks of a note, not those in code or without a real day", async () => {
  const { tasksOfNote } = await model();
  const text = ["# Plan", "- [ ] Send the report @2026-12-24", "  * [x] Fix the slides @2026-12-19.", "1. [ ] Book @2026-12-28 the room", "- [ ] No date", "- [ ] mail@2026-12-24 is not a date", "```", "- [ ] In code @2026-12-24", "```", "- [ ] Wrong day @2026-02-30", "Text @2026-12-24"].join("\n");
  assert.deepEqual(tasksOfNote("a.md", text), [
    { path: "a.md", line: 2, title: "Send the report", due: "2026-12-24", done: false },
    { path: "a.md", line: 3, title: "Fix the slides.", due: "2026-12-19", done: true },
    { path: "a.md", line: 4, title: "Book the room", due: "2026-12-28", done: false },
  ]);
});

test("days until a task, the open ones in order and the ones due now", async () => {
  const { daysUntil, openTasks, dueNow } = await model();
  assert.equal(daysUntil("2026-12-24", "2026-12-22"), 2);
  assert.equal(daysUntil("2026-12-20", "2026-12-22"), -2);
  assert.equal(daysUntil("2027-01-01", "2026-12-31"), 1);
  const tasks = [
    { path: "b.md", line: 1, title: "B", due: "2026-12-30", done: false },
    { path: "a.md", line: 9, title: "A", due: "2026-12-20", done: false },
    { path: "a.md", line: 2, title: "Done", due: "2026-12-01", done: true },
    { path: "c.md", line: 1, title: "C", due: "2026-12-22", done: false },
  ];
  assert.deepEqual(openTasks(tasks, "2026-12-22").map(task => task.title), ["A", "C", "B"]);
  assert.deepEqual(openTasks(tasks, "2026-12-22", 7).map(task => task.title), ["A", "C"]);
  assert.equal(dueNow(tasks, "2026-12-22"), 2);
});

test("an hour and a repetition are read after the day", async () => {
  const { dueOf, tasksOfNote } = await model();
  assert.deepEqual(dueOf("- [ ] A @2026-12-24 9:30 +2w, then"), { from: 8, to: 28, day: "2026-12-24", time: "09:30", repeat: { every: 2, unit: "w" } });
  assert.deepEqual([dueOf("x @2026-12-24+1m").repeat, dueOf("x @2026-12-24 25:00").time, dueOf("x @2026-02-30"), dueOf("x @2026-12-24 +0d").repeat], [{ every: 1, unit: "m" }, null, null, null]);
  assert.deepEqual(tasksOfNote("a.md", "- [ ] Water @2026-12-24 9:30 +1w the plants"), [{ path: "a.md", line: 1, title: "Water the plants", due: "2026-12-24", time: "09:30", done: false }]);
  assert.equal(tasksOfNote("a.md", "- [ ] Call @2026-12-24 12 people")[0].title, "Call 12 people");
});

test("the next turn of a closed task keeps its line and goes past today", async () => {
  const { nextDay, nextTurn } = await model();
  assert.equal(nextDay("2026-12-24", { every: 1, unit: "w" }, "2026-12-22"), "2026-12-31");
  assert.equal(nextDay("2026-12-01", { every: 3, unit: "d" }, "2026-12-22"), "2026-12-25");
  assert.equal(nextDay("2026-01-31", { every: 1, unit: "m" }, "2026-01-31"), "2026-02-28");
  assert.equal(nextDay("2026-01-31", { every: 1, unit: "m" }, "2026-03-01"), "2026-03-31", "the day of the month is not lost on the way");
  assert.equal(nextDay("2024-02-29", { every: 1, unit: "y" }, "2024-03-01"), "2025-02-28");
  assert.equal(nextTurn("  - [ ] A @2026-12-24 9:30 +1w b", "  - [x] A @2026-12-24 9:30 +1w b", "2026-12-22"), "  - [ ] A @2026-12-31 9:30 +1w b");
  assert.equal(nextTurn("- [ ] A @2026-12-24", "- [x] A @2026-12-24", "2026-12-22"), null);
  assert.equal(nextTurn("- [x] A @2026-12-24 +1w", "- [ ] A @2026-12-24 +1w", "2026-12-22"), null);
});

test("a task is told when its hour comes, once", async () => {
  const { reminderKey, timeCome } = await model();
  const task = { path: "a", line: 1, title: "A", due: "2026-12-22", time: "09:30", done: false };
  assert.equal(timeCome([task], "2026-12-22", "09:29", new Set()).length, 0);
  assert.equal(timeCome([task, { ...task, done: true }, { ...task, due: "2026-12-21" }], "2026-12-22", "10:00", new Set()).length, 1);
  assert.equal(timeCome([task], "2026-12-22", "10:00", new Set([reminderKey(task)])).length, 0);
});
