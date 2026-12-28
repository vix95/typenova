import test from "node:test";
import assert from "node:assert/strict";

const load = () => import("../.test-build/agent/media-model.js");

test("a PDF becomes its text page by page for a model that gets no file", async () => {
  const { pdfForModel } = await load();
  const text = pdfForModel("docs/a.pdf", ["First page.", "", "Third page."]);
  assert.match(text, /^<document path="docs\/a\.pdf" pages="3">\n# Page 1\n\nFirst page\.\n\n# Page 3\n\nThird page\.\n<\/document>$/);
});

test("a PDF without text says so, and a long one is cut with a note", async () => {
  const { pdfForModel } = await load();
  assert.match(pdfForModel("scan.pdf", ["", " "]), /no text that can be read/);
  const long = pdfForModel("big.pdf", ["x".repeat(500)], 100);
  assert.match(long, /<\/document>\n\(The text was cut after 100 characters/);
  assert.ok(long.length < 400);
});

test("a picture is shrunk to the longer side a model uses, keeping its shape", async () => {
  const { fitSize, MAX_PICTURE_SIDE } = await load();
  assert.deepEqual(fitSize(3840, 2160), { width: MAX_PICTURE_SIDE, height: 882 });
  assert.deepEqual(fitSize(1080, 2400, 1200), { width: 540, height: 1200 });
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitSize(0, 0), { width: 0, height: 0 });
});

test("a screenshot is asked for unless the way of working or the folder allows it", async () => {
  const { screenVerdict, SCREEN_RULE } = await import("../.test-build/agent/permission-model.js");
  for (const mode of ["ask", "edits", "plan"]) assert.equal(screenVerdict(mode, []), "ask", mode);
  for (const mode of ["auto", "full"]) assert.equal(screenVerdict(mode, []), "allow", mode);
  assert.equal(screenVerdict("ask", [SCREEN_RULE]), "allow");
});

test("the screenshot tool is offered and its input is checked", async () => {
  const { toolsFor, wrongInput } = await import("../.test-build/agent/tool-specs.js");
  assert.ok(toolsFor(false).some(tool => tool.name === "take_screenshot"));
  assert.equal(wrongInput("take_screenshot", { why: "See the app" }), null);
  assert.equal(wrongInput("take_screenshot", { why: "See", monitor: 2 }), null);
  assert.equal(wrongInput("take_screenshot", {}), "why is missing.");
  assert.match(wrongInput("take_screenshot", { why: "x", monitor: "one" }), /monitor has another form/);
});
