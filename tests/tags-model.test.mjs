import test from "node:test";
import assert from "node:assert/strict";
import { factKey, factsOf, isTagName, listFacts, notesWith, renameTag, tagPlaces } from "../.test-build/search/tags-model.js";

const names = text => tagPlaces(text).map(place => place.name);
const renamed = (text, from, to) => renameTag(text, from, to).reduceRight((all, edit) => all.slice(0, edit.from) + edit.insert + all.slice(edit.to), text);

test("tags are read from the front matter however they are written", () => {
  assert.deepEqual(names("---\ntags: [work, 'home', \"#x\"]\n---\n"), ["work", "home", "x"]);
  assert.deepEqual(names("---\ntags:\n  - work\n  - a/b\ntag: one, two\n---\n"), ["work", "a/b", "one", "two"]);
  assert.deepEqual(names("---\ntitle: no tags\n---\n"), []);
});

test("words with # are tags only in the prose, and neither headings, colours nor addresses", () => {
  assert.deepEqual(names("# Heading\n#praca i #żółć/a, (#no) x#no #123 #fff #a1b2c3 [a](#no) `#no` https://x.y/#no\n```\n#no\n```\n#end."), ["praca", "żółć/a", "end"]);
});

test("a tag is renamed everywhere with the tags inside it, and nothing else changes", () => {
  const text = "---\r\ntags: [Work, work/urgent, homework]\r\n---\r\n#work `#work` #workshop #WORK\r\n".replace(/\r\n/g, "\n");
  assert.equal(renamed(text, "work", "job"), "---\ntags: [job, job/urgent, homework]\n---\n#job `#work` #workshop #job\n");
  assert.deepEqual(renameTag("#job", "job", "job"), []);
  assert.equal(isTagName("a/b-c_1"), true);
  for (const wrong of ["", "1a", "a b", "a/", "a#b"]) assert.equal(isTagName(wrong), false, wrong);
});

test("the notes are counted and narrowed by several facts at once", () => {
  const notes = [
    { path: "a", text: "---\ntags: [work/urgent, x]\nstatus: open\n---\n#Work" },
    { path: "b", text: "---\ntags: work\nstatus: Done\n---\n" },
    { path: "c", text: "plain" },
  ].map(factsOf);
  const facts = listFacts(notes);
  assert.deepEqual(facts.map(fact => [factKey(fact), fact.count]), [["#work", 2], ["#work/urgent", 1], ["#x", 1], ["status: done", 1], ["status: open", 1]]);
  assert.deepEqual(notesWith(notes, ["#work", "status: done"]).map(note => note.path), ["b"]);
});
