// What a note looks like and leads to: the front matter as properties, the address of a link on hover, the exported page with its diagrams, charts and formulas, and the links of closed notes that follow a renamed file.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { answerFileDialog, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const NOTE = ["---", "title: The plan", "tags: [work, home]", "# only a comment", "date: 2026-12-22", "---", "", "# The plan", "", "See [the site](https://example.com/a%20b) and [other](docs/other%20one.md#part), [[other one#Part]].", "", "$$\\frac{a}{b} = \\sum_i x_i$$", "", "```mermaid", "flowchart LR", "  A[Start] --> B[End]", "```", "", "```chart", "file: data.csv", "type: bar", "x: month", "y: sales", "```", "", "```python", "print('hi')", "```", "", "> [!tip] Callout", "> Text", "", ...Array.from({ length: 90 }, (_, i) => `Paragraph ${i} of the long part.\n`), "The very end.", ""].join("\n");

async function hover(app, selector) {
  await app.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 700, y: 5 });
  await app.sleep(200);
  const at = await app.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + Math.min(12, r.width / 2), y: r.top + r.height / 2 }; })()`);
  await app.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
  await app.waitFor(`!!document.querySelector('.typenova-tooltip.visible')`, { what: `the tooltip of ${selector}` });
  return app.evaluate(`document.querySelector('.typenova-tooltip-label').textContent`);
}

test("front matter, addresses of links and a whole export", { skip }, async () => {
  const folder = writeFiles(workspace("note-look"), { "plan.md": NOTE, "data.csv": "month,sales\nJan,5\nFeb,9\n", "docs/other one.md": "# Other\n\n## Part\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "plan.md", "The plan");
    await app.waitFor(`document.querySelectorAll('#preview dl.front-matter dt').length === 3`, { what: "the properties" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('#preview .front-matter-item')].map(i => i.textContent)`), ["work", "home"]);
    assert.equal(await app.evaluate(`document.querySelectorAll('#preview h1, #preview h2').length`), 1, "no heading made of the YAML");
    assert.equal(await hover(app, "#preview a[href^='https']"), "https://example.com/a%20b");
    if (shots) await app.screenshot(path.join(shots, "link-hover.png"));
    assert.equal(await hover(app, "#preview a[href^='docs']"), "docs/other one.md#part");

    const target = path.join(folder, "plan.html");
    answerFileDialog("save", target);
    await app.click("#menuExportHtml");
    for (let i = 0; i < 100 && !fs.existsSync(target); i++) await app.sleep(200);
    await app.sleep(500);
    const html = fs.readFileSync(target, "utf8");
    assert.match(html, /<svg[^>]*aria-roledescription="flowchart/, "the diagram is drawn");
    assert.match(html, /class="chart-container"[\s\S]*<svg/, "the chart is drawn");
    assert.doesNotMatch(html, /language-mermaid|language-chart/);
    assert.match(html, /@font-face \{ font-family: KaTeX_M[^}]*data:font\/woff2;base64/, "with the fonts of the formula");
    assert.match(html, /\.katex/);
    assert.doesNotMatch(html, /data-theme="dark"\]|<script|https?:\/\/(?!example\.com|www\.w3\.org)/, "nothing of the dark look, no script, nothing to fetch");
    assert.equal(await app.evaluate(`document.querySelectorAll('.paper').length`), 0, "the place for drawing is cleared");

    // The print: the same page, light although the program is dark, which has its own look back afterwards.
    await app.evaluate(`window.print = () => { window.__printed = document.documentElement.dataset.theme; }`);
    await app.click("#menuPrint");
    await app.waitFor(`window.__printed === 'light'`, { what: "the print" });
    assert.equal(await app.evaluate(`!!document.querySelector('#printArea .mermaid-container svg') && !!document.querySelector('#printArea .chart-container svg') && !!document.querySelector('#printArea .katex')`), true);
    const { data } = await app.send("Page.printToPDF", { printBackground: true });
    const pdf = Buffer.from(data, "base64");
    if (shots) fs.writeFileSync(path.join(shots, "print.pdf"), pdf);
    assert.ok((pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length >= 3, "every page is printed, not only the first");
    await app.waitFor(`document.documentElement.dataset.theme === 'dark' && !document.getElementById('printArea').childNodes.length`, { what: "the look of the program back" });

    await app.click("#modeWrite");
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); })()`);
    await app.waitFor(`document.querySelectorAll('.cm-writer-front').length === 6`, { what: "the front matter as it is written" });
    await app.evaluate(`document.querySelector('.cm-scroller').scrollTop = 0`);
    await app.sleep(800);
    assert.equal(await app.evaluate(`[...document.querySelectorAll('.cm-writer-front')].some(l => l.querySelector('hr') || /cm-writer-h[12]/.test(l.className + l.innerHTML))`), false);
    assert.equal(await hover(app, ".cm-writer-link"), "https://example.com/a%20b");
    if (shots) await app.screenshot(path.join(shots, "write-front.png"));
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
    if (shots) fs.copyFileSync(target, path.join(shots, "export.html"));
  } finally { await app.stop({ force: true }); }
});

test("the links of closed notes follow a renamed file, and it can be undone", { skip }, async () => {
  const folder = writeFiles(workspace("closed-links"), { "open.md": "# Open\n\n[t](docs/target.md)\n", "closed.md": "# Closed\n\n[t](docs/target.md#x) `[t](docs/target.md)`\n", "docs/near.md": "[t](target.md)\r\n", "docs/target.md": "# Target\n\n[up](../closed.md)\n" });
  const read = name => fs.readFileSync(path.join(folder, name), "utf8");
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "open.md", "Open");
    await app.waitFor(`!!document.querySelector('#projectFiles [data-file-path$="docs"]')`, { what: "the tree" });
    await app.evaluate(`document.querySelector('#projectFiles [data-file-path$="docs"]').click()`);
    await app.waitFor(`!!document.querySelector('#projectFiles [data-file-path$="target.md"]')`, { what: "target.md" });
    await app.evaluate(`(() => { const e = document.querySelector('#projectFiles [data-file-path$="target.md"]'); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 150 })); })()`);
    await app.waitFor(`!!document.querySelector('[data-tree-context="rename"]')`, { what: "the menu" });
    await app.click(`[data-tree-context="rename"]`);
    await app.waitFor(`!!document.querySelector('dialog[open] input')`, { what: "the name" });
    await app.evaluate(`(() => { const i = document.querySelector('dialog[open] input'); i.value = 'moved.md'; i.dispatchEvent(new Event('input', { bubbles: true })); i.form ? i.form.requestSubmit() : document.querySelector('dialog[open] .primary').click(); })()`);
    for (let i = 0; i < 60 && !(read("closed.md").includes("moved.md") && read("docs/near.md").includes("moved.md")); i++) await app.sleep(150);
    assert.equal(read("closed.md"), "# Closed\n\n[t](docs/moved.md#x) `[t](docs/target.md)`\n", "code is left alone");
    assert.equal(read("docs/near.md"), "[t](moved.md)\r\n", "the line ends stay");
    assert.equal(read("docs/moved.md"), "# Target\n\n[up](../closed.md)\n");
    await app.waitFor(`/3/.test(document.getElementById('appToast')?.textContent ?? '') && !!document.querySelector('#appToast .app-toast-action')`, { what: "what was done, with Undo" });
    await app.evaluate(`document.querySelector('#appToast .app-toast-action').click()`);
    for (let i = 0; i < 60 && read("closed.md").includes("moved.md"); i++) await app.sleep(150);
    assert.match(read("closed.md"), /docs\/target\.md#x/, "undone on disk too");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
