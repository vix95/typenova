import test from "node:test";
import assert from "node:assert/strict";
import MarkdownIt from "markdown-it";
import { footnoteDefinitions, footnoteOrder, footnotes, footnoteUse } from "../.test-build/preview/footnotes.js";

const md = new MarkdownIt().use(footnotes);

test("footnotes are numbered in the order of the text and stand at its end", () => {
  const html = md.render("One[^b] two[^a] one again[^b].\n\n[^a]: Note `A`\n[^b]: Note **B**\n\nLast paragraph.\n");
  assert.match(html, /data-footnote="b" data-tooltip="Note B">1<\/a>.*data-footnote="a" data-tooltip="Note A">2<\/a>.*id="fnref1:1"[^>]*>1<\/a>/s);
  assert.ok(html.indexOf("Last paragraph") < html.indexOf('<section class="footnotes">'));
  assert.equal((html.match(/data-footnote-back="b"/g) ?? []).length, 2, "one way back for each use");
  assert.doesNotMatch(html, /\u21a9/);
});

test("a name without a note stays as it is written, and what is written is escaped", () => {
  assert.match(md.render("No[^x] note\n"), /No\[\^x\] note/);
  const html = md.render('A[^1]\n\n[^1]: "<b>" & `<i>`\n');
  assert.match(html, /data-tooltip="&quot;&lt;b&gt;&quot; &amp; &lt;i&gt;"/);
});

test("notes embedded in another one have their own places", () => {
  assert.match(md.render("A[^1]\n\n[^1]: n\n", { docId: "embed1" }), /href="#fn-embed1-1" id="fnref-embed1-1"/);
});

test("the numbers change what a block depends on only when they change", () => {
  const order = text => { const env = {}; md.parse(text, env); return footnoteOrder(env); };
  assert.equal(order("plain"), "");
  assert.notEqual(order("a[^1] b[^2]\n\n[^1]: x\n[^2]: y"), order("a[^2] b[^1]\n\n[^1]: x\n[^2]: y"));
  assert.equal(order("a[^1]\n\n[^1]: x"), order("more a[^1]\n\n[^1]: x"));
});

test("a note and its use are found in the source, not in code", () => {
  const lines = ["Text[^1] and `x`", "```", "[^1]: in code", "```", "[^1]: The note", "> [^q]: quoted"];
  assert.deepEqual(footnoteDefinitions(lines).get("1"), { line: 5, text: "The note" });
  assert.equal(footnoteDefinitions(lines).get("q").line, 6);
  assert.equal(footnoteUse(lines, "1"), 1);
  assert.equal(footnoteUse(lines, "q"), 0);
});

test("a coloured box keeps the footnotes of the note in one place and in order", async () => {
  const { callouts } = await import("../.test-build/preview/callouts.js");
  const html = new MarkdownIt().use(callouts).use(footnotes).render("A[^1]\n\n> [!tip] Title **b**[^2]\n> Body[^3]\n\n> [!note]\n> x\n\n[^1]: one\n[^2]: two\n[^3]: three\n");
  assert.equal((html.match(/<section class="footnotes">/g) ?? []).length, 1);
  assert.deepEqual([...html.matchAll(/data-footnote="(\d)"[^>]*>(\d)</g)].map(match => match[1] + match[2]), ["11", "22", "33"]);
  assert.equal((html.match(/class="footnote-back"/g) ?? []).length, 3, "each is used once");
  assert.match(html, /callout-title-text">Title <strong>b<\/strong><sup/);
  assert.match(html, /callout-title-text">Note<\/span>/);
});
