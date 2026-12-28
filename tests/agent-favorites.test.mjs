import test from "node:test";
import assert from "node:assert/strict";

const load = () => import("../.test-build/agent/favorite-model.js");
const models = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

test("a heart marks a model and a second one takes the mark away", async () => {
  const { toggleFavorite, MAX_FAVORITES } = await load();
  assert.deepEqual(toggleFavorite([], "b"), ["b"]);
  assert.deepEqual(toggleFavorite(["b", "d"], "b"), ["d"]);
  assert.deepEqual(toggleFavorite(["b"], "d"), ["b", "d"], "the newest mark goes to the end");
  const many = Array.from({ length: MAX_FAVORITES }, (_, index) => `m${index}`);
  assert.equal(toggleFavorite(many, "new").length, MAX_FAVORITES);
  assert.equal(toggleFavorite(many, "new").at(-1), "new");
});

test("the favourites stand first, in the order of their marks, and the rest keeps its order", async () => {
  const { favoritesFirst } = await load();
  assert.deepEqual(favoritesFirst(models, ["d", "b"]).map(model => model.id), ["d", "b", "a", "c"]);
  assert.deepEqual(favoritesFirst(models, ["gone"]).map(model => model.id), ["a", "b", "c", "d"], "a mark of a model that is not there is left out");
  assert.deepEqual(favoritesFirst(models, []).map(model => model.id), ["a", "b", "c", "d"]);
});

test("only a list of names is read back", async () => {
  const { readFavorites } = await load();
  assert.deepEqual(readFavorites(JSON.stringify(["a", "b", "a", 3, ""])), ["a", "b"]);
  assert.deepEqual(readFavorites("{\"a\":1}"), []);
  assert.deepEqual(readFavorites("not json"), []);
  assert.deepEqual(readFavorites(null), []);
});
