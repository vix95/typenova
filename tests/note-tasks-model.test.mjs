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
