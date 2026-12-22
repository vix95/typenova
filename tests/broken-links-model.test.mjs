import test from "node:test";
import assert from "node:assert/strict";

const model = () => import("../.test-build/documents/broken-links-model.js");

test("the links of a note, not those in code, nor the web addresses", async () => {
  const { extractLinks } = await model();
  const text = ["# Note", "See [plan](docs/plan.md#etap-2) and ![pic](img/a.png \"title\").", "Web [site](https://example.com), [mail](mailto:a@b.c), [top](#note).", "`[not](a.md)` and [[Section|alias]] and ![[Embed]]", "```", "[inside](x.md)", "```", "    [indented](y.md)", "[spaced](<my file.md>)"].join("\n");
  const lines = text.split("\n"), at = (line, target) => lines[line - 1].indexOf(target);
  assert.deepEqual(extractLinks(text), [
    { line: 2, column: at(2, "docs/plan.md"), target: "docs/plan.md#etap-2", kind: "file" },
    { line: 2, column: at(2, "img/a.png"), target: "img/a.png", kind: "file" },
    { line: 3, column: at(3, "#note"), target: "#note", kind: "anchor" },
    { line: 4, column: at(4, "Section"), target: "Section|alias", kind: "wiki" },
    { line: 4, column: at(4, "Embed"), target: "Embed", kind: "wiki" },
    { line: 9, column: at(9, "my file"), target: "my file.md", kind: "file" },
  ]);
});

test("paths of links are joined and written back relative", async () => {
  const { joinLinkPath, relativeLink, folderOf, pathKey } = await model();
  assert.equal(joinLinkPath("C:\\notes\\a", "../b/./c.md"), "C:/notes/b/c.md");
  assert.equal(joinLinkPath("/home/x/notes", "img/p.png"), "/home/x/notes/img/p.png");
  assert.equal(joinLinkPath("/home/x", "/etc/hosts"), "/etc/hosts");
  assert.equal(folderOf("C:\\notes\\a\\n.md"), "C:\\notes\\a");
  assert.equal(pathKey("C:\\Notes\\A.md"), "c:/notes/a.md");
  assert.equal(relativeLink("C:\\notes\\a", "C:\\notes\\b\\Plan.md"), "../b/Plan.md");
  assert.equal(relativeLink("C:/notes", "C:/notes/docs/DIRECTION.md"), "docs/DIRECTION.md");
  assert.equal(relativeLink("C:/notes", "C:/notes/x.md"), "x.md");
});

test("the nearest name of a missing file, only when it is near", async () => {
  const { nearestFile } = await model();
  const files = ["C:/p/docs/DIRECTION.md", "C:/p/docs/README.md", "C:/p/img/photo.png"];
  assert.equal(nearestFile("docs/DIRECTON.md", files), "C:/p/docs/DIRECTION.md");
  assert.equal(nearestFile("img/photo.jpg", files), null, "another ending");
  assert.equal(nearestFile("totally-different.md", files), null);
});

test("sections and the replaced target", async () => {
  const { hasSection, withTarget } = await model();
  assert.equal(hasSection("# A\n\n## Etap 2\n", "etap-2"), true);
  assert.equal(hasSection("# A\n", "etap-2"), false);
  assert.equal(withTarget("See [x](docs/DIRECTON.md) now", 8, "docs/DIRECTON.md", "docs/DIRECTION.md"), "See [x](docs/DIRECTION.md) now");
  assert.equal(withTarget("changed line", 8, "docs/DIRECTON.md", "x"), null, "the line is not what it was");
});
