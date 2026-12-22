import test from "node:test";
import assert from "node:assert/strict";
import { fillTemplate, readFolderTemplates, templateFor, withFolderTemplate } from "../.test-build/project/note-template-model.js";

const facts = { title: "Budget $1", date: "2026-12-22", time: "09:05", folder: "work" };

test("the marks of a template are filled in and the caret goes where it says", () => {
  assert.deepEqual(fillTemplate("# {title}\r\n{data} {time} {folder}\n\n{cursor}\n## End", facts), { text: "# Budget $1\n2026-12-22 09:05 work\n\n\n## End", caret: 35 });
  assert.deepEqual(fillTemplate("{other} {tytuł}", facts), { text: "{other} Budget $1", caret: 17 });
});

test("a folder uses its own template, or that of the folder above it", () => {
  let templates = withFolderTemplate({}, "\\Work", "Meeting.md");
  assert.equal(templateFor(templates, "/work/2026/may"), "Meeting.md");
  assert.equal(templateFor(templates, "home"), "");
  templates = withFolderTemplate(templates, "work/2026", "");
  assert.equal(templateFor(templates, "work/2026"), "", "none, although the folder above has one");
  assert.deepEqual(withFolderTemplate(templates, "work/2026", "Meeting.md"), { work: "Meeting.md" }, "what the folder above says is not kept twice");
  assert.deepEqual(readFolderTemplates({ a: "x.md", b: 3 }), { a: "x.md" });
  assert.deepEqual(readFolderTemplates("x"), {});
});
