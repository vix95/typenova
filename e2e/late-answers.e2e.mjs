// What a busy computer does: a frame that is drawn late, a file that is read slowly. The program must not take the keyboard back, nor lose an answer.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote, waitForTreeFile } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";

test("a late frame after a change of the mode leaves the keyboard where the person has gone", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("late-frame"), { "note.md": "# Note\n\ntext\n" })] });
  try {
    await app.ready();
    await openNote(app, "note.md", "text");
    await app.evaluate(`(() => { window.__frame = window.requestAnimationFrame; window.requestAnimationFrame = run => window.setTimeout(() => run(performance.now()), 700); })()`);
    await app.evaluate(`(() => { const button = document.getElementById('modeSource'); button.focus(); button.click(); document.getElementById('sidebarFilesTab').focus(); })()`);
    await app.key("ArrowRight", "ArrowRight", 39);
    await app.sleep(1200);
    assert.equal(await app.evaluate(`document.activeElement.id`), "sidebarDocumentTab", "the person has moved on");
    await app.evaluate(`(() => { const button = document.getElementById('modeWrite'); button.focus(); button.click(); })()`);
    await app.sleep(1200);
    assert.equal(await app.evaluate(`!!document.activeElement.closest('.cm-editor')`), true, "who stays gets the document");
    await app.evaluate(`window.requestAnimationFrame = window.__frame`);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); }
});

test("the links to a note are shown also when the note is edited while they are being looked for", { skip }, async () => {
  const folder = writeFiles(workspace("late-links"), { "target.md": "# Target\n\ntext\n", "a.md": "# A\n\nSee [[Target]].\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await waitForTreeFile(app, "target.md");
    // Every answer of the computer takes a while from now on (the program asks it with `fetch`).
    await app.evaluate(`(() => { const ask = window.fetch; window.__slow = 0; window.fetch = async (...args) => { window.__slow++; await new Promise(done => setTimeout(done, 1000)); return ask(...args); }; })()`);
    await openNote(app, "target.md", "Target");
    await app.click("#sidebarDocumentTab");
    // The text changes, the titles do not: the same question, asked again while the answer is on its way. Then nothing more happens.
    for (let i = 0; i < 12; i++) {
      await app.sleep(400);
      await app.evaluate(`document.querySelector('.cm-content').focus()`);
      await app.key("End", "End", 35, 2);
      await app.type("x");
    }
    assert.ok(await app.evaluate(`window.__slow`) > 0, "the answers were slow");
    await app.waitFor(`document.querySelectorAll('#backlinks .backlink-hit').length === 1`, { timeout: 20000, what: "the link from a.md" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); }
});
