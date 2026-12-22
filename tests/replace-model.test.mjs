import test from "node:test";
import assert from "node:assert/strict";
import { findPlaces, MAX_PLACES, patternOf } from "../.test-build/search/replace-model.js";

const query = change => ({ find: "", replace: "", matchCase: false, wholeWord: false, regex: false, ...change });
const run = (text, change) => {
  const places = findPlaces([{ path: "a.md", text }], query(change)).files[0]?.places ?? [];
  return places.reduceRight((all, place) => all.slice(0, place.from) + place.insert + all.slice(place.to), text);
};

test("plain text is taken as it is typed, in any case unless asked", () => {
  assert.equal(run("a.b A.B axb", { find: "a.b", replace: "$1" }), "$1 $1 axb");
  assert.equal(run("Ab ab", { find: "ab", replace: "x", matchCase: true }), "Ab x");
  assert.equal(run("a/b [c] - x", { find: "a/b [c] -", replace: "y" }), "y x");
});

test("whole words know the letters of every language", () => {
  assert.equal(run("kot kotek żkot kot.", { find: "kot", replace: "pies", wholeWord: true }), "pies kotek żkot pies.");
  assert.equal(run("łąka łąk", { find: "łąk", replace: "x", wholeWord: true, regex: true }), "łąka x");
});

test("a regular expression fills in its groups", () => {
  assert.equal(run("2026-12-22", { find: "(\\d+)-(\\d+)-(?<day>\\d+)", replace: "$<day>.$2.$1 $$ $&", regex: true }), "22.12.2026 $ 2026-12-22");
  assert.equal(run("ab", { find: "(a)", replace: "$12\\n", regex: true }), "a2\nb");
  assert.equal(run("one\ntwo", { find: "^", replace: "> ", regex: true }), "one\ntwo", "a pattern that fits nothing changes nothing");
  assert.equal(run("a\nb", { find: "a$", replace: "x", regex: true }), "x\nb");
  assert.throws(() => patternOf(query({ find: "(", regex: true })));
  assert.equal(run("a-b", { find: "a\\-b", replace: "x", regex: true }), "x", "a needless backslash is allowed");
});

test("a place knows its line and the words around it", () => {
  const [first, second] = findPlaces([{ path: "a", text: "one\n  two cat end\n\ncat" }], query({ find: "cat", replace: "dog" })).files[0].places;
  assert.deepEqual([first.line, first.before, first.found, first.after], [2, "two ", "cat", " end"]);
  assert.equal(second.line, 4);
});

test("what stays the same is not a place, and there is a limit", () => {
  assert.equal(findPlaces([{ path: "a", text: "cat Cat" }], query({ find: "cat", replace: "cat" })).total, 1);
  const found = findPlaces([{ path: "a", text: "x".repeat(MAX_PLACES + 5) }, { path: "b", text: "x" }], query({ find: "x", replace: "y" }));
  assert.equal(found.total, MAX_PLACES);
  assert.equal(found.cut, true);
  assert.equal(findPlaces([{ path: "a", text: "x".repeat(MAX_PLACES) }], query({ find: "x", replace: "y" })).cut, false);
});
