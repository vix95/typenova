// The document as slides: F5 in the document (not in the tree) shows the slide the caret is in over the whole window, the keys go between the slides, code is drawn like in the preview, and Esc ends the show with the keyboard back in the editor. F5 in the tree still refreshes it.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const DECK = ["# The plan", "", "Where we stand.", "", "---", "", "## Stage 2: data", "", "- Sources and owners", "- Checks at the door", "- The plan for January", "", "---", "", "## Code", "", "```python", "print('hello')", "```", ""].join("\n");

test("F5 shows the document as slides and the keys go between them", { skip }, async () => {
  const folder = writeFiles(workspace("slides"), { "deck.md": DECK });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "deck.md", "The plan");
    // The caret in the second slide.
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('Sources') } }); v.focus(); })()`);
    await app.key("F5", "F5", 116);
    await app.waitFor(`!!document.querySelector('dialog.slides-dialog[open] .slide-content h2')`, { what: "the slides" });
    assert.equal(await app.text(".slide-content h2"), "Stage 2: data", "the slide of the caret");
    assert.equal(await app.text(".slide-count"), "2 / 3");
    if (shots) await app.screenshot(`${shots}/slides.png`);
    await app.key("ArrowRight", "ArrowRight", 39);
    await app.waitFor(`document.querySelector('.slide-count').textContent === '3 / 3'`, { what: "the next slide" });
    assert.equal(await app.evaluate(`!!document.querySelector('.slide-content pre code')`), true, "code drawn as in the preview");
    assert.equal(await app.evaluate(`document.querySelectorAll('.slide-foot button')[1].disabled`), true, "no next slide after the last");
    await app.key("Home", "Home", 36);
    await app.waitFor(`document.querySelector('.slide-count').textContent === '1 / 3' && document.querySelector('.slide-content h1')?.textContent === 'The plan'`, { what: "the first slide" });
    await app.key("Escape", "Escape", 27);
    await app.waitFor(`!document.querySelector('dialog.slides-dialog')`, { what: "the show ended" });
    assert.equal(await app.evaluate(`document.activeElement === document.querySelector('.cm-content')`), true, "the keyboard is back in the editor");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
