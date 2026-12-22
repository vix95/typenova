import test from "node:test";
import assert from "node:assert/strict";
import MarkdownIt from "markdown-it";

const model = () => import("../.test-build/preview/front-matter.js");

test("the properties of a note are read, lists and dates as they are written", async () => {
  const { frontMatterOf } = await model();
  const read = frontMatterOf("---\ntitle: Plan\ntags: [work, dom]\ndate: 2026-12-22\ndone: true\n# a comment\nempty:\n---\n# Text\n");
  assert.equal(read.end, 7 + 1);
  assert.deepEqual(read.properties, [["title", "Plan"], ["tags", ["work", "dom"]], ["date", "2026-12-22"], ["done", "true"], ["empty", ""]]);
  assert.equal(frontMatterOf("---\ntitle: [oops\n---\ntext").properties, null, "wrong YAML is known as such");
});

test("a rule at the beginning of a note is not front matter", async () => {
  const { frontMatterOf } = await model();
  for (const text of ["---\n\nText\n\n---\n", "---\nJust words\n---\n", "text\n---\ntitle: x\n---\n", "---\ntitle: never closed\n", "---\n---\n"]) assert.equal(frontMatterOf(text), null, JSON.stringify(text));
});

test("the preview draws a list of properties, escaped, and no heading", async () => {
  const { frontMatterBox } = await model();
  const md = new MarkdownIt().use(frontMatterBox);
  const html = md.render("---\ntitle: <b>Plan</b>\ntags:\n  - a\n  - b\n---\n\n# Real\n");
  assert.match(html, /<dl class="front-matter"><dt>title<\/dt><dd>&lt;b&gt;Plan&lt;\/b&gt;<\/dd><dt>tags<\/dt><dd><button type="button" class="front-matter-item" data-tag="a">a<\/button><button type="button" class="front-matter-item" data-tag="b">b<\/button><\/dd><\/dl>/);
  assert.equal((html.match(/<h/g) ?? []).length, 1);
  assert.match(md.render("---\ntitle: [oops\n---\n"), /is-raw/);
  assert.match(md.render("---\n\nText\n"), /<hr>/);
});
