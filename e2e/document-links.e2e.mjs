// A link to another file in the preview opens that file in a tab; the window never follows it itself (that would load the whole program again). An anchor scrolls the preview.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const filler = Array.from({ length: 80 }, (_, i) => `Line ${i} of the filler.`).join("\n\n");
const README = `# Readme\n\nThe direction is in [docs/DIRECTION.md](docs/DIRECTION.md) and the end is [below](#the-end).\n\n${filler}\n\n## The end\n\nLast words.\n`;

test("a link to a file in the preview opens it in a tab, and an anchor scrolls", { skip }, async () => {
  const folder = writeFiles(workspace("doc-links"), { "README.md": README, "docs/DIRECTION.md": "# Direction\n\nwhere the project goes\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "README.md", "The direction is in");
    await app.waitFor(`!!document.querySelector('#preview a[href="docs/DIRECTION.md"]')`, { what: "the link in the preview" });
    await app.evaluate(`window.__sameLoad = true`);
    const press = async selector => {
      const at = await app.evaluate(`(() => { const a = document.querySelector('${selector}'); a.scrollIntoView({ block: 'center' }); const r = a.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await app.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    };

    await press('#preview a[href="#the-end"]');
    await app.waitFor(`(() => { const h = [...document.querySelectorAll('#preview h2')].find(x => x.textContent.includes('The end')); if (!h) return false; const p = document.getElementById('preview').getBoundingClientRect(); const r = h.getBoundingClientRect(); return r.top >= p.top && r.bottom <= p.bottom; })()`, { what: "the heading the anchor names in sight in the preview" });

    // The preview draws only what is on screen: back to the top, where the other link is.
    await app.evaluate(`document.getElementById('preview').scrollTop = 0`);
    await app.waitFor(`!!document.querySelector('#preview a[href="docs/DIRECTION.md"]')`, { what: "the link drawn again at the top" });
    await press('#preview a[href="docs/DIRECTION.md"]');
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('where the project goes')`, { what: "DIRECTION.md in the editor" });
    assert.equal(await app.evaluate(`window.__sameLoad === true`), true, "the program was not loaded again");
    assert.equal(await app.evaluate(`location.pathname.endsWith('.md')`), false, "the window did not go to the file");
    assert.ok((await app.evaluate(`[...document.querySelectorAll('.editor-tab-label')].map(l => l.textContent)`)).includes("DIRECTION.md"));
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
