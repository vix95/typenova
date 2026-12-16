import test from "node:test";
import assert from "node:assert/strict";
import { assembleSectionGraphModel, buildSectionGraphModel, buildSectionNodes, packRelations, unpackRelations } from "../.test-build/graph/section-model.js";
import { mapInsights } from "../.test-build/graph/map-insights.js";

const files = [
  { path: "n/a.md", name: "a.md", text: "# Alpha\n\nSee [[Beta]] and [[Gamma]].\n\n## Alpha part\n\n[[Nowhere]] and [[picture.png]] and [[plain]]\n" },
  { path: "n/b.md", name: "b.md", text: "# Beta\n\nBack to [[Alpha]].\n" },
  { path: "n/c.md", name: "c.md", text: "# Gamma\n\nText.\n" },
  { path: "n/d.md", name: "d.md", text: "# Delta\n\n[[Epsilon]]\n" },
  { path: "n/e.md", name: "e.md", text: "# Epsilon\n" },
  { path: "n/lonely.md", name: "lonely.md", text: "# Alone\n\nNo links.\n" },
  { path: "n/plain.md", name: "plain.md", text: "No headings here.\n" },
];

test("the map says which sections are linked most, which notes stand alone and which links lead nowhere", async () => {
  const sections = await buildSectionNodes(files.map(file => ({ ...file })));
  const insights = mapInsights(sections, 3);
  assert.equal(insights.files, 6);
  assert.equal(insights.sections, 7);
  assert.equal(insights.links, 4);
  assert.deepEqual(insights.hubs.map(hub => [hub.section.title, hub.incoming]), [["Alpha", 1], ["Beta", 1], ["Epsilon", 1]]);
  assert.deepEqual(insights.lonely.map(section => section.title), ["Alone"]);
  assert.deepEqual(insights.broken.map(item => [item.section.title, item.link]), [["Alpha part", "[[Nowhere]]"]]);
  assert.deepEqual(insights.groups, [3, 2]);
});

test("a model assembled from its sections and relations is the model built at once", async () => {
  const sections = await buildSectionNodes(files.map(file => ({ ...file })));
  const built = buildSectionGraphModel(sections);
  const packed = packRelations(sections, built.relations);
  assert.deepEqual(unpackRelations(sections, packed), built.relations, "the relations come back from their numbers");
  const assembled = assembleSectionGraphModel(sections, unpackRelations(sections, packed));
  assert.deepEqual([...assembled.degreeById], [...built.degreeById]);
  assert.deepEqual([...assembled.childrenByParentId], [...built.childrenByParentId]);
  assert.deepEqual([...assembled.sectionsByFile.keys()], [...built.sectionsByFile.keys()]);
  assert.deepEqual([...assembled.adjacencyById].map(([id, set]) => [id, [...set].sort()]), [...built.adjacencyById].map(([id, set]) => [id, [...set].sort()]));
});

test("the packed scan of a folder gives back its files and issues", async () => {
  const { unpackScan } = await import("../.test-build/filesystem/markdown-scan-format.js");
  const parts = [];
  const put = bytes => { const length = new Uint8Array(4); new DataView(length.buffer).setUint32(0, bytes.length, true); parts.push(length, bytes); };
  const utf8 = text => new TextEncoder().encode(text);
  put(utf8(JSON.stringify([{ path: "x", operation: "read-file", message: "no" }])));
  put(utf8("D:\\notes\\łąka.md")); put(utf8("łąka.md")); parts.push(new Uint8Array([0])); put(utf8("# Łąka\r\n"));
  put(utf8("D:\\notes\\old.md")); put(utf8("old.md")); parts.push(new Uint8Array([1])); put(new Uint8Array([0x23, 0x20, 0xb9]));
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0; for (const part of parts) { all.set(part, at); at += part.length; }
  const scan = unpackScan(all.buffer);
  assert.deepEqual(scan.issues, [{ path: "x", operation: "read-file", message: "no" }]);
  assert.deepEqual(scan.files.map(file => [file.path, file.name, file.text, file.raw && [...file.raw]]),
    [["D:\\notes\\łąka.md", "łąka.md", "# Łąka\r\n", undefined], ["D:\\notes\\old.md", "old.md", undefined, [0x23, 0x20, 0xb9]]]);
});
