import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/editor/own-snippets-model.js");

test("a stored list is read, and what is broken in it is left out", async () => {
  const { readSnippets } = await model();
  assert.equal(readSnippets(null), null);
  assert.equal(readSnippets({ version: 2, snippets: [] }), null);
  const read = readSnippets({ version: 1, snippets: [{ id: "a", name: "Sign", trigger: ";sig", body: "Bye" }, { id: "b", name: "Bad", trigger: "two words", body: "x" }, { name: "no id", body: "x" }, 5] });
  assert.deepEqual(read, { version: 1, snippets: [{ id: "a", name: "Sign", trigger: ";sig", body: "Bye" }, { id: "b", name: "Bad", trigger: "", body: "x" }] });
});

test("snippets are added, changed in place, kept by name and removed", async () => {
  const { emptySnippets, withSnippet, withoutSnippet, triggerTaken, triggerProblem } = await model();
  let data = withSnippet(emptySnippets(), { id: "1", name: " Zeta ", trigger: " ;z ", body: "z" });
  data = withSnippet(data, { id: "2", name: "Alfa", trigger: ";a", body: "a" });
  assert.deepEqual(data.snippets.map(item => [item.name, item.trigger]), [["Alfa", ";a"], ["Zeta", ";z"]]);
  data = withSnippet(data, { id: "1", name: "Beta", trigger: ";b", body: "b" });
  assert.deepEqual(data.snippets.map(item => item.name), ["Alfa", "Beta"]);
  assert.equal(triggerTaken(data, ";a", "1")?.id, "2");
  assert.equal(triggerTaken(data, ";a", "2"), null, "its own word");
  assert.equal(triggerTaken(data, "", "1"), null);
  assert.equal(triggerProblem("a b"), "space");
  assert.equal(triggerProblem("x".repeat(25)), "long");
  assert.equal(triggerProblem(";ok"), null);
  assert.deepEqual(withoutSnippet(data, "2").snippets.map(item => item.id), ["1"]);
});

test("the date and the caret are put in", async () => {
  const { expandSnippet } = await model();
  assert.deepEqual(expandSnippet("## Meeting {date}\n\n{cursor}\n", "2026-12-22"), { text: "## Meeting 2026-12-22\n\n\n", caret: 23 });
  assert.deepEqual(expandSnippet("Spotkanie {data}: {kursor}", "2026-12-22"), { text: "Spotkanie 2026-12-22: ", caret: 22 });
  assert.deepEqual(expandSnippet("plain", "x"), { text: "plain", caret: 5 });
});

test("the word before the caret brings a snippet only when it stands on its own", async () => {
  const { snippetBefore } = await model();
  const data = { version: 1, snippets: [{ id: "1", name: "S", trigger: ";s", body: "" }, { id: "2", name: "Sig", trigger: ";sig", body: "" }, { id: "3", name: "Empty", trigger: "", body: "" }] };
  assert.equal(snippetBefore(data, ";sig")?.id, "2", "the longest word wins");
  assert.equal(snippetBefore(data, "text ;s")?.id, "1");
  assert.equal(snippetBefore(data, "(;s")?.id, "1");
  assert.equal(snippetBefore(data, "word;s"), null, "glued to a word");
  assert.equal(snippetBefore(data, "nothing"), null);
  assert.equal(snippetBefore(data, ""), null, "an empty word brings nothing");
});
