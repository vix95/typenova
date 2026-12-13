import test from "node:test";
import assert from "node:assert/strict";

const { headingLevel, markdownTable, markerAround, toggleList, toggleMarker, withHeading } = await import("../.test-build/editor/inline-format-model.js");

/** Applies the result to the text; the selection is shown with brackets. */
function applied(text, from, to, marker) {
  const result = toggleMarker(text, from, to, marker);
  let out = text;
  for (const change of [...result.changes].sort((a, b) => b.from - a.from)) out = out.slice(0, change.from) + change.insert + out.slice(change.to);
  return `${out.slice(0, result.from)}[${out.slice(result.from, result.to)}]${out.slice(result.to)}`;
}

test("a marker is put on and taken off, whether it is selected or not", () => {
  assert.equal(applied("to jest tekst", 3, 7, "**"), "to **[jest]** tekst");
  assert.equal(applied("to **jest** tekst", 5, 9, "**"), "to [jest] tekst");
  assert.equal(applied("to **jest** tekst", 3, 11, "**"), "to [jest] tekst");
  assert.equal(applied("to jest tekst", 2, 8, "*"), "to *[jest]* tekst", "spaces stay outside");
});

test("bold is not taken for italic, and both can be on", () => {
  assert.equal(markerAround("**a**", 2, 3, "*"), null);
  assert.equal(markerAround("*a*", 1, 2, "**"), null);
  assert.equal(markerAround("***a***", 3, 4, "*"), "outside");
  assert.equal(applied("***a***", 3, 4, "**"), "*[a]*");
});

test("lines become headings and lists, and ordinary text again", () => {
  assert.equal(headingLevel("## Zakres"), 2);
  assert.equal(withHeading("## Zakres", 3), "### Zakres");
  assert.equal(withHeading("## Zakres", 0), "Zakres");
  assert.deepEqual(toggleList(["a", "", "  b"]), ["- a", "", "  - b"]);
  assert.deepEqual(toggleList(["- a", "1. b", "- [x] c"]), ["a", "b", "c"]);
  assert.deepEqual(toggleList(["- a", "b"]), ["- a", "- b"]);
});

test("rows become a table with equal rows and safe cells", () => {
  assert.equal(markdownTable([["Etap", "Data"], ["a|b"], ["c", "d\ne"]]), "| Etap | Data |\n| --- | --- |\n| a\\|b |   |\n| c | d<br>e |");
});
