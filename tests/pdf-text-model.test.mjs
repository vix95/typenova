import test from "node:test";
import assert from "node:assert/strict";
import { documentText, isPdfPath, pageOf, pageText, withoutPageHeading } from "../.test-build/search/pdf-text-model.js";
import { chunkMarkdown } from "../.test-build/ai/project-chunks.js";

test("the lines of a page are put together, with cut words made whole", () => {
  assert.equal(pageText([{ str: "The con-", hasEOL: true }, { str: "tract  is", hasEOL: true }, { str: "", hasEOL: true }, { str: "# signed" }]), "The contract is\n\u200b# signed");
});

test("a result knows the page it is on", () => {
  const long = Array.from({ length: 90 }, (_, i) => ({ str: `Sentence number ${i} of a page.`, hasEOL: true }));
  const text = documentText([pageText([{ str: "First" }]), "", pageText(long)], "Strona"), chunks = chunkMarkdown("a.pdf", "a.pdf", text, 900);
  assert.ok(chunks.length >= 3, "a long page has several passages");
  assert.deepEqual([...new Set(chunks.map(chunk => pageOf(chunk.section)))], [1, 3]);
  assert.equal(withoutPageHeading(chunks[0].text), "First");
  assert.equal(pageOf(""), 1);
  assert.ok(isPdfPath("C:\\x\\A.PDF") && !isPdfPath("a.pdf.md"));
});
