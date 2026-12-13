import test from "node:test";
import assert from "node:assert/strict";
import { countUse, emptyUsage, forgetNote, mostUsed, movedNotes, readUsage } from "../.test-build/start/usage-model.js";

const DAY = 86_400_000, NOW = Date.UTC(2026, 4, 20);
const use = (data, path, ...times) => times.reduce((all, time) => countUse(all, path, time), data);
const order = (data, now = NOW) => mostUsed(data, now, 10).map(note => note.path);

test("the notes opened often and lately go first", () => {
  let data = use(emptyUsage(), "a.md", NOW - 60 * DAY, NOW - 59 * DAY, NOW - 58 * DAY);
  data = use(data, "b.md", NOW - 2 * DAY, NOW - DAY);
  data = use(data, "c.md", NOW);
  assert.deepEqual(order(data), ["b.md", "c.md", "a.md"]);
});

test("coming back at once is one use, and the same file in another spelling is one note", () => {
  const data = use(use(emptyUsage(), "C:\\n\\A.md", NOW), "c:/n/a.md", NOW + 60_000);
  assert.equal(data.notes.length, 1);
  assert.ok(data.notes[0].weight < 1.01);
});

test("a moved note keeps its weight, also when its folder was moved, and can be forgotten", () => {
  const data = use(use(emptyUsage(), "C:\\n\\old\\a.md", NOW), "C:\\n\\older.md", NOW);
  const moved = movedNotes(data, "C:\\n\\old", "C:\\n\\new");
  assert.deepEqual(order(moved).sort(), ["C:\\n\\new\\a.md", "C:\\n\\older.md"]);
  assert.equal(forgetNote(moved, "C:/n/new/a.md").notes.length, 1);
});

test("a file that is not a list of uses is not read", () => {
  assert.equal(readUsage({ version: 2, notes: [] }), null);
  assert.equal(readUsage({ version: 1, notes: [{ path: 1 }, { path: "a", weight: 1, last: 1 }] }).notes.length, 1);
});
