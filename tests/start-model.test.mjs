import test from "node:test";
import assert from "node:assert/strict";
import { addNote, changeNote, cleanMottos, emptySticky, pickMotto, putBack, readMottos, readSticky, removeNote } from "../.test-build/start/start-model.js";
import { boardMarkdown, readQuickTask } from "../.test-build/tasks/board-model.js";

test("the newest note lies on top, and the sheets of a stack have different colours", () => {
  let data = addNote(addNote(addNote(emptySticky(), "a", "A", 0), "b", "B", 0), "c", "C", 0);
  assert.deepEqual(data.notes.map(note => note.id), ["c", "b", "a"]);
  assert.equal(new Set(data.notes.map(note => note.colour)).size, 3);
  data = changeNote(data, "b", "B2");
  const taken = data.notes[1];
  assert.deepEqual(putBack(removeNote(data, "b"), taken, 1), data, "a note thrown away can be put back in its place");
});

test("mottos are one in a line, without repeats, and the same one does not come twice in a row", () => {
  assert.deepEqual(cleanMottos([" a ", "", "b", "a"]), ["a", "b"]);
  for (const chance of [0, .5, .999]) assert.equal(pickMotto(["a", "b"], "a", chance), "b");
  assert.equal(pickMotto(["a"], "a", .5), "a");
  assert.equal(pickMotto([], null, .5), null);
});

test("files that hold something else are not read", () => {
  assert.equal(readSticky([]), null);
  assert.equal(readMottos({ version: 1 }), null);
  assert.deepEqual(readSticky({ version: 1, notes: [{ id: "a", text: "x", colour: "black" }, 5] }).notes, [{ id: "a", text: "x", colour: "yellow", created: "" }]);
});

test("a task written in one line gives its priority and tags", () => {
  assert.deepEqual(readQuickTask("Sprawdzić rozwiązanie A P1 #wydanie #klient"), { title: "Sprawdzić rozwiązanie A", priority: 1, tags: ["#wydanie", "#klient"] });
  assert.deepEqual(readQuickTask("Punkt # 3"), { title: "Punkt # 3" });
  assert.deepEqual(readQuickTask("P1"), { title: "P1" }, "a name that is only a mark stays a name");
});

test("a project is written out as a Markdown list", () => {
  const data = { version: 1, boards: [{ id: "b", name: "Praca", stages: [{ id: "t", name: "Todo", closes: false }] }], tasks: [{ id: "1", board: "b", stage: "t", title: "A", note: "one\ntwo", priority: 1, due: "2026-05-20", tags: ["x"], created: "", closed: null, archived: null }] };
  assert.equal(boardMarkdown(data, "b", { due: "due", closed: "closed", archive: "Archive" }), "# Praca\n\n## Todo\n\n- [ ] A (P1, due 2026-05-20, #x)\n  one\n  two\n");
});
