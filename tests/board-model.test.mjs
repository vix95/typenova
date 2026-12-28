import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../.test-build/tasks/board-model.js";

const DAY = 86_400_000, NOW = new Date(2026, 4, 20, 12).getTime();
const board = { id: "b", name: "Praca", stages: [{ id: "todo", name: "Todo", closes: false }, { id: "doing", name: "In progress", closes: false }, { id: "done", name: "Done", closes: true }] };
const start = () => m.addBoard(m.emptyData(), board);
const add = (data, id, stage = "todo", fields = {}, now = NOW) => m.addTask(data, id, "b", stage, { title: id, ...fields }, now);
const ids = tasks => tasks.map(task => task.id);

test("a task moves between the stages, before another card or to the end", () => {
  let data = add(add(add(start(), "one"), "two"), "three");
  data = m.moveTask(data, "three", "todo", "one", NOW);
  assert.deepEqual(ids(m.tasksIn(data, "b", "todo")), ["three", "one", "two"]);
  data = m.moveTask(data, "one", "doing", null, NOW);
  assert.deepEqual([ids(m.tasksIn(data, "b", "todo")), ids(m.tasksIn(data, "b", "doing"))], [["three", "two"], ["one"]]);
  assert.equal(m.moveTask(data, "one", "nowhere", null, NOW), data);
});

test("a closing stage gives the closing date, and leaving it takes the date away", () => {
  let data = m.moveTask(add(start(), "one"), "one", "done", null, NOW);
  assert.equal(data.tasks[0].closed, new Date(NOW).toISOString());
  data = m.moveTask(data, "one", "done", null, NOW + DAY);
  assert.equal(data.tasks[0].closed, new Date(NOW).toISOString(), "moved inside the stage: the date stays");
  assert.equal(m.moveTask(data, "one", "todo", null, NOW).tasks[0].closed, null);
});

test("a closed task is on the board for three days, then in the archive, from where it can come back", () => {
  let data = m.moveTask(add(start(), "one"), "one", "done", null, NOW);
  assert.equal(m.daysToArchive(data.tasks[0], NOW + DAY), 2);
  assert.equal(m.archiveClosed(data, NOW + 3 * DAY - 1), data, "nothing to do yet");
  data = m.archiveClosed(data, NOW + 3 * DAY);
  assert.deepEqual([ids(m.tasksIn(data, "b", "done")), ids(m.archivedTasks(data, "b")), ids(m.archivedTasks(data, null))], [[], ["one"], ["one"]]);
  data = m.restoreTask(data, "one");
  assert.deepEqual([ids(m.tasksIn(data, "b", "todo")), data.tasks[0].closed, data.tasks[0].archived], [["one"], null, null]);
});

test("the most urgent tasks go by priority, deadline and waiting, and leave out what is closed", () => {
  let data = add(start(), "p3", "todo", { priority: 3 });
  data = add(data, "p1", "todo", { priority: 1 });
  data = add(data, "p2", "todo", { priority: 2 });
  data = add(data, "p1-late", "todo", { priority: 1, due: "2026-05-18" });
  data = add(data, "p2-old", "todo", { priority: 2 }, NOW - 58 * DAY);
  data = add(data, "closed", "done", { priority: 1 });
  assert.deepEqual(ids(m.mostUrgent(data, NOW, 5)), ["p1-late", "p2-old", "p1", "p2", "p3"]);
  assert.equal(m.mostUrgent(data, NOW, 2).length, 2);
});

test("tasks are found by their title first, then by tags, project and note, and the most urgent among equals", () => {
  let data = add(start(), "a", "todo", { title: "Fix the login", priority: 3 });
  data = add(data, "b", "todo", { title: "Login page look", priority: 1 });
  data = add(data, "c", "todo", { title: "Pay invoices", tags: ["login"], priority: 1 });
  data = add(data, "d", "todo", { title: "Write notes", note: "mention the login", priority: 1 });
  data = add(data, "e", "todo", { title: "Plan the year", priority: 2 });
  data = add(data, "closed", "done", { title: "Login closed", priority: 1 });
  assert.deepEqual(ids(m.findTasks(data, "login", NOW, 10)), ["b", "a", "c", "d"]);
  assert.deepEqual(ids(m.findTasks(data, "LOG", NOW, 2)), ["b", "a"]);
  assert.deepEqual(ids(m.findTasks(data, "praca", NOW, 10)), ["b", "c", "d", "e", "a"], "by the name of the project");
  assert.deepEqual(ids(m.findTasks(data, "pty", NOW, 10)), ["e"], "the letters of the title in their order");
  assert.deepEqual(ids(m.findTasks(data, "zzz", NOW, 10)), []);
  assert.deepEqual(ids(m.findTasks(data, " ", NOW, 3)), ids(m.mostUrgent(data, NOW, 3)), "with nothing written, the most urgent");
});

test("days are counted by the calendar, whatever the hour", () => {
  const late = new Date(2026, 4, 20, 23, 50).getTime();
  assert.equal(m.daysToDue({ due: "2026-05-21" }, late), 1);
  assert.equal(m.daysToDue({ due: "2026-05-18" }, late), -2);
  assert.equal(m.daysToDue({ due: null }, late), null);
  assert.equal(m.daysWaiting({ created: new Date(2026, 4, 19, 23, 59).toISOString() }, new Date(2026, 4, 20, 0, 1).getTime()), 1);
});

test("stages are added before the closing ones, reordered, and removed without losing tasks", () => {
  let data = add(add(start(), "one", "doing"), "two", "done");
  data = m.addStage(data, "b", { id: "review", name: "Review", closes: false });
  assert.deepEqual(data.boards[0].stages.map(stage => stage.id), ["todo", "doing", "review", "done"]);
  data = m.moveStage(data, "b", "review", -1);
  assert.deepEqual(data.boards[0].stages.map(stage => stage.id), ["todo", "review", "doing", "done"]);
  data = m.removeStage(data, "b", "doing", NOW);
  assert.deepEqual(ids(m.tasksIn(data, "b", "review")), ["one"]);
  data = m.removeStage(data, "b", "done", NOW);
  assert.deepEqual([ids(m.tasksIn(data, "b", "review")), data.tasks[1].closed], [["one", "two"], null], "its new stage does not close tasks");
  data = m.removeStage(m.removeStage(data, "b", "review", NOW), "b", "todo", NOW);
  assert.equal(data.boards[0].stages.length, 1, "the last stage stays");
});

test("a stage that starts to close tasks closes those it holds", () => {
  let data = m.setStageCloses(add(start(), "one"), "b", "todo", true, NOW);
  assert.ok(data.tasks[0].closed);
  data = m.setStageCloses(data, "b", "todo", false, NOW);
  assert.equal(data.tasks[0].closed, null);
});

test("tags are cleaned, filtered by and listed", () => {
  let data = add(start(), "one", "todo", { tags: ["#Wydanie", "wydanie", " do sklepu ", ""] });
  assert.deepEqual(data.tasks[0].tags, ["Wydanie", "do-sklepu"]);
  data = add(data, "two", "todo", { priority: 1 });
  assert.deepEqual(ids(m.tasksIn(data, "b", "todo", { tag: "Wydanie" })), ["one"]);
  assert.deepEqual(ids(m.tasksIn(data, "b", "todo", { priority: 1 })), ["two"]);
  assert.deepEqual(m.tagsOf(data, "b"), ["do-sklepu", "Wydanie"]);
});

test("a stored file is read back whole, and a broken part of it does not take the rest away", () => {
  const data = add(start(), "one", "todo", { priority: 1, due: "2026-06-01", tags: ["x"], note: "n" });
  assert.deepEqual(m.readBoardData(JSON.parse(JSON.stringify(data))), data);
  const broken = { version: 1, boards: [board, { id: 3 }], tasks: [{ id: "a", title: "A", board: "b", stage: "gone", priority: 9, due: "soon" }, { id: "b", board: "nowhere", title: "B" }, null] };
  const read = m.readBoardData(broken);
  assert.deepEqual([read.boards.length, read.tasks.length, read.tasks[0].stage, read.tasks[0].priority, read.tasks[0].due], [1, 1, "todo", 2, null]);
  assert.equal(m.readBoardData("text"), null);
});

test("removing a project removes its tasks", () => assert.deepEqual(m.removeBoard(add(start(), "one"), "b"), m.emptyData()));
