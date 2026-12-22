import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/documents/recovery-model.js");
const draft = (key, session, path, text, updated) => ({ key, session, path, label: "", text, updated });

test("the drafts of another run are offered once a file, the newest, and only when they are not saved", async () => {
  const { draftsToOffer, readDraft } = await model();
  const drafts = [draft("a", "old", "D:\\n\\a.md", "one", 1), draft("b", "old", "D:/n/A.md", "two", 5), draft("c", "old", "D:/n/b.md", "saved", 3), draft("d", "now", "D:/n/c.md", "mine", 9), draft("e", "old", null, "loose", 2), draft("f", "old", null, "", 8), draft("g", "older", null, "another", 7)];
  assert.deepEqual(draftsToOffer(drafts, "now", path => (path.endsWith("b.md") ? "saved" : undefined)).map(item => item.key), ["g", "b", "e"]);
  assert.deepEqual(readDraft({ text: "x", path: null, updated: 1 }), { key: "last", session: "", path: null, label: "", text: "x", updated: 1 }, "the draft of an earlier program");
  for (const bad of [null, {}, { text: 1, path: null, updated: 1 }, { text: "x", path: 3, updated: 1 }, { text: "x", path: null, updated: NaN }]) assert.equal(readDraft(bad), null);
});

test("each document keeps its own newest versions, and all together fit a limit", async () => {
  const { versionsToDrop } = await model();
  const make = (path, count, from) => Array.from({ length: count }, (_, index) => ({ id: `${path}${index}`, path, updated: from + index, size: 10 }));
  const versions = [...make("a", 25, 1000), ...make("b", 3, 0)];
  assert.deepEqual(versionsToDrop(versions).sort(), ["a0", "a1", "a2", "a3", "a4"], "a busy document does not push out another one");
  assert.deepEqual(versionsToDrop(make("a", 4, 0), 20, 25), ["a1", "a0"], "the oldest go when the limit of all is reached");
  assert.deepEqual(versionsToDrop([{ id: "1", path: "D:\\x.md", updated: 1, size: 1 }, { id: "2", path: "d:/X.md", updated: 2, size: 1 }], 1), ["1"], "one document, however its path is written");
});
