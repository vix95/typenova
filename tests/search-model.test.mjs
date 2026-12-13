import test from "node:test";
import assert from "node:assert/strict";

const { best, findInText, fold, rank, wordsOf } = await import("../.test-build/app/search-model.js");

test("letters are compared without case and accents, and every letter keeps its place", () => {
  assert.equal(fold("Źródło ŻÓŁĆ"), "zrodlo zolc");
  for (const text of ["Źródło", "İstanbul", "ﬁ 😀 ß", "é"]) assert.equal(fold(text).length, text.length, text);
});

test("every word has to fit, and a beginning comes before a middle", () => {
  const fitting = best(["Nowy terminal", "Terminal: historia", "Determinanta", "Tabela"], wordsOf("term"), name => name, 5);
  assert.deepEqual(fitting, ["Terminal: historia", "Nowy terminal", "Determinanta"]);
  assert.equal(rank("Terminal: historia", wordsOf("hist term")), 1);
  assert.equal(rank("Terminal", wordsOf("term hist")), -1);
});

test("a place in a text is given with its line and the words around it", () => {
  const text = "# Plan\n\n- ustalić termin testów z zespołem\nkoniec";
  assert.deepEqual(findInText(text, fold(text), "TERMIN test"), { line: 3, excerpt: "ustalić termin testów z zespołem" });
  assert.equal(findInText(text, fold(text), "nic"), null);
  assert.equal(findInText(text, fold(text), "  "), null);
  const long = `${"słowo ".repeat(40)}cel ${"dalej ".repeat(40)}`, hit = findInText(long, fold(long), "cel");
  assert.ok(hit.excerpt.startsWith("…") && hit.excerpt.endsWith("…") && hit.excerpt.includes("cel") && hit.excerpt.length < 120);
});
