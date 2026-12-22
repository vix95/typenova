// A note saved as DOCX: its headings, lists, table, footnote, formula, picture, diagram and chart are those of a word processor, and the file can be read back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { answerFileDialog, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const NOTE = ["---", "tags: [work, home]", "---", "", "# The plan", "", "Some **bold**, *slanted*, ~~gone~~, `code` and [a site](https://example.com/x).[^1] Again[^1].", "", "- one", "  - inner", "- two", "", "1. first", "2. second", "", "- [x] done", "- [ ] open", "", "| Name | Sum |", "| --- | ---: |", "| A & B | 5 |", "", "$$\\frac{a}{b} = \\sum_i x_i$$", "", "Inline $x^2$.", "", "```python", "print('hi')", "  second", "```", "", "> [!tip] Callout", "> Inside", "", "![pic|40](dot.png)", "", "```mermaid", "flowchart LR", "  A[Start] --> B[End]", "```", "", "```chart", "file: data.csv", "type: bar", "x: month", "y: sales", "```", "", "[^1]: The *note*.", ""].join("\n");

/** The files in a ZIP. */
function unzip(bytes) {
  const files = new Map();
  let end = bytes.length - 22;
  while (bytes.readUInt32LE(end) !== 0x06054b50) end--;
  for (let i = 0, at = bytes.readUInt32LE(end + 16); i < bytes.readUInt16LE(end + 10); i++) {
    const packed = bytes.readUInt32LE(at + 20), length = bytes.readUInt16LE(at + 28), head = bytes.readUInt32LE(at + 42), start = head + 30 + bytes.readUInt16LE(head + 26) + bytes.readUInt16LE(head + 28), data = bytes.subarray(start, start + packed);
    files.set(bytes.toString("utf8", at + 46, at + 46 + length), bytes.readUInt16LE(at + 10) ? zlib.inflateRawSync(data) : data);
    at += 46 + length + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return files;
}

test("a note becomes a DOCX with real headings, lists, a table, a footnote, a formula and drawings", { skip }, async () => {
  const folder = writeFiles(workspace("docx"), { "plan.md": NOTE, "data.csv": "month,sales\nJan,5\nFeb,9\n" });
  fs.writeFileSync(path.join(folder, "dot.png"), PIXEL);
  const app = await startApp({ projects: [folder] }), target = path.join(folder, "plan.docx");
  try {
    await app.ready();
    await openNote(app, "plan.md", "The plan");
    answerFileDialog("save", target);
    await app.click("#menuExportDocx");
    for (let i = 0; i < 150 && !fs.existsSync(target); i++) await app.sleep(200);
    await app.sleep(700);
    const files = unzip(fs.readFileSync(target)), body = files.get("word/document.xml").toString("utf8"), notes = files.get("word/footnotes.xml").toString("utf8");
    if (process.env.E2E_SHOTS) { fs.copyFileSync(target, path.join(process.env.E2E_SHOTS, "plan.docx")); for (const [name, data] of files) if (/media\//.test(name)) fs.writeFileSync(path.join(process.env.E2E_SHOTS, `docx-${path.basename(name)}`), data); }
    assert.match(body, /<w:pStyle w:val="Heading1"\/>[\s\S]*?The plan/);
    assert.match(body, /<w:b\/>[\s\S]{0,120}bold/); assert.match(body, /<w:strike\/>/);
    assert.equal((body.match(/<w:footnoteReference /g) ?? []).length, 1, "the second use only repeats the number");
    assert.match(notes, /The [\s\S]*note/);
    assert.match(body, /<w:ilvl w:val="1"\/>/, "a list in a list");
    assert.match(body, /☒ [\s\S]*done/); assert.match(body, /☐ /);
    assert.match(body, /<w:tbl>[\s\S]*A &amp; B/);
    assert.equal((body.match(/<m:oMath[ >]/g) ?? []).length, 2, "both formulas can be edited");
    assert.match(body, /<m:f>/);
    assert.match(body, /second/); assert.match(body, /Callout/); assert.match(body, /home/);
    assert.equal([...files.keys()].filter(name => /^word\/media\/.+\.png$/.test(name)).length, 3, "the picture, the diagram and the chart");
    assert.match(files.get("word/_rels/document.xml.rels").toString("utf8"), /https:\/\/example\.com\/x/);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop({ force: true }); }
});
