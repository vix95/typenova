import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/preview/slides-model.js");

test("lines --- between empty lines divide the slides", async () => {
  const { splitSlides } = await model();
  assert.deepEqual(splitSlides("# One\n\nText\n\n---\n\n## Two\n\n- a\n\n---\n\n```\n---\n```\n"), ["# One\n\nText", "## Two\n\n- a", "```\n---\n```"]);
  assert.deepEqual(splitSlides("Title\n---\n\nText"), ["Title\n---\n\nText"], "a heading underlined with --- is not a divider");
});

test("without dividers every heading of the first two levels starts a slide", async () => {
  const { splitSlides } = await model();
  assert.deepEqual(splitSlides("# Deck\n\nIntro\n\n## First\n\nA\n\n### Detail\n\nB\n\n## Second\n\n```\n## not a slide\n```\n"), ["# Deck\n\nIntro", "## First\n\nA\n\n### Detail\n\nB", "## Second\n\n```\n## not a slide\n```"]);
  assert.deepEqual(splitSlides("Just text"), ["Just text"]);
  assert.deepEqual(splitSlides(""), []);
});

test("the front matter is not a slide", async () => {
  const { splitSlides } = await model();
  assert.deepEqual(splitSlides("---\ntitle: Deck\n---\n# One\n\n---\n\n# Two\n"), ["# One", "# Two"]);
});
