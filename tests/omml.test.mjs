import test from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { ommlOf } from "../.test-build/preview/omml.js";

/** A tree like a DOM from the MathML of KaTeX. */
function tree(xml) {
  const root = { nodeType: 1, localName: "#root", childNodes: [], attributes: {} }, open = [root];
  const node = (name, attributes) => ({ nodeType: 1, localName: name, childNodes: [], getAttribute: key => attributes[key] ?? null, get textContent() { return this.childNodes.map(child => child.textContent).join(""); } });
  const plain = text => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&#x27;/g, "'");
  for (const [, end, name, attributes, closed, text] of xml.matchAll(/<(\/?)([\w-]+)((?:\s[\w-:]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    if (text !== undefined) { open.at(-1).childNodes.push({ nodeType: 3, textContent: plain(text), childNodes: [] }); continue; }
    if (end) { open.pop(); continue; }
    const made = node(name, Object.fromEntries([...attributes.matchAll(/([\w-:]+)="([^"]*)"/g)].map(item => [item[1], plain(item[2])])));
    open.at(-1).childNodes.push(made);
    if (!closed) open.push(made);
  }
  const find = item => (item.localName === "math" ? item : item.childNodes.filter(child => child.nodeType === 1).map(find).find(Boolean));
  return find(root);
}
const omml = tex => ommlOf(tree(katex.renderToString(tex, { output: "mathml", displayMode: true })));
const balanced = xml => { const open = []; for (const [, end, name, closed] of xml.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) { if (closed) continue; if (end) { if (open.pop() !== name) return false; } else open.push(name); } return !open.length; };

test("fractions, powers, roots and sums become parts of a formula that can be edited", () => {
  const formula = omml("\\frac{a}{b} = \\sum_{i=1}^{n} x_i^2 + \\sqrt[3]{y}");
  assert.match(formula, /<m:f><m:num>.*?a.*?<\/m:num><m:den>.*?b.*?<\/m:den><\/m:f>/);
  assert.match(formula, /<m:nary><m:naryPr><m:chr m:val="∑"\/><m:limLoc m:val="undOvr"\/><\/m:naryPr><m:sub>.*?<\/m:sub><m:sup>.*?n.*?<\/m:sup><m:e><m:sSubSup>/);
  assert.match(formula, /<m:rad><m:deg>.*?3.*?<\/m:deg><m:e>.*?y/);
  assert.doesNotMatch(formula, /\\frac/, "the source of the formula is not in it");
  assert.ok(balanced(formula));
});

test("brackets, matrices, accents and words", () => {
  const matrix = omml("\\left( \\begin{matrix} 1 & 2 \\\\ 3 & 4 \\end{matrix} \\right) \\hat{x} \\text{ if } a < b");
  assert.match(matrix, /<m:d><m:dPr><m:begChr m:val="\("\/><m:endChr m:val="\)"\/><\/m:dPr><m:e><m:m>/);
  assert.equal((matrix.match(/<m:mr>/g) ?? []).length, 2);
  assert.match(matrix, /<m:acc><m:accPr><m:chr m:val="\u0302"\/>/);
  assert.match(matrix, /&lt;/);
  assert.ok(balanced(matrix));
  for (const tex of ["\\int_0^1 f(x)\\,dx", "\\lim_{x\\to 0} \\frac{\\sin x}{x}", "\\binom{n}{k}", "\\overbrace{a+b}^{n}", "\\mathbb{R}^n", "\\begin{cases} x & a \\\\ y & b \\end{cases}"]) assert.ok(balanced(omml(tex)), tex);
  assert.match(omml("\\begin{cases} x & a \\end{cases}"), /<m:endChr m:val=""\/>|<m:begChr m:val="\{"\/>|\{/);
});
