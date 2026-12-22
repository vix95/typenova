// Nothing written is lost: after the program is killed the unsaved text of every document comes back (also of one that was never saved), a declined one goes to the version history, and the history keeps the versions of each document apart.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const docText = "document.querySelector('.cm-content').cmTile.view.state.doc.toString()";
const labels = `[...document.querySelectorAll('#editorTabList .editor-tab')].map(t => t.querySelector('.editor-tab-label').textContent + (t.classList.contains('dirty') ? '*' : ''))`;
const atEnd = app => app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); })()`);
const message = `document.getElementById('appPromptDialog').open && document.getElementById('appPromptMessage').textContent`;

test("a crash loses no document: the unsaved text of all of them is offered back", { skip }, async () => {
  const folder = writeFiles(workspace("recovery"), { "a.md": "# A\n", "b.md": "# B\n", "c.md": "# C\n" });
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    for (const name of ["a", "b"]) { await openNote(app, `${name}.md`, name.toUpperCase()); await atEnd(app); await app.type(`unsaved ${name}`); }
    await openNote(app, "c.md", "C");
    await app.click("#menuNew");
    await app.waitFor(`/Untitled|Nowy/.test(document.querySelector('.editor-tab.active .editor-tab-label').textContent)`, { what: "a new document" });
    await atEnd(app);
    await app.type("never saved");
    await app.sleep(2500);
    await app.stop({ force: true });

    app = await startApp({ reset: false });
    await app.waitFor(message, { what: "the offer", timeout: 60000 });
    const told = await app.evaluate(message);
    assert.match(told, /a\.md/); assert.match(told, /b\.md/); assert.match(told, /Untitled|Nowy/);
    assert.doesNotMatch(told, /c\.md/, "what was saved is not offered");
    if (shots) await app.screenshot(path.join(shots, "recovery.png"));
    await app.click("#appPromptConfirm");
    await app.ready();
    await app.waitFor(`${labels}.filter(l => l.endsWith('*')).length === 3`, { what: "three unsaved documents" });
    assert.match(await app.evaluate(docText), /never saved/, "the one worked on last is in view");
    await openNote(app, "a.md", "unsaved a");
    assert.equal(fs.readFileSync(path.join(folder, "a.md"), "utf8"), "# A\n", "the file itself was not written");
    await app.key("s", "KeyS", 83, 2);
    await app.waitFor(`${labels}.filter(l => l.endsWith('*')).length === 2`, { what: "a.md saved" });
    assert.equal(fs.readFileSync(path.join(folder, "a.md"), "utf8"), "# A\nunsaved a");

    // Declined: gone from the tabs, kept in the history.
    await app.sleep(2500);
    await app.stop({ force: true });
    app = await startApp({ reset: false });
    await app.waitFor(message, { what: "the second offer", timeout: 60000 });
    assert.doesNotMatch(await app.evaluate(message), /a\.md/);
    await app.click("#appPromptCancel");
    await app.ready();
    await openNote(app, "b.md", "B");
    assert.equal(await app.evaluate(docText), "# B\n");
    await app.click("#menuHistory");
    await app.waitFor(`document.querySelectorAll('#historyList .history-row').length === 1`, { what: "the declined text in the history of b.md" });
    await app.evaluate(`document.querySelector('#historyList button').click()`);
    await app.waitFor(`${docText} === '# B\\nunsaved b'`, { what: "the version back in its document" });
    await app.key("z", "KeyZ", 90, 2);
    await app.waitFor(`${docText} === '# B\\n'`, { what: "undone like any edit" });

    // The history of one document, and of all.
    await openNote(app, "a.md", "unsaved a");
    await app.click("#menuHistory");
    await app.waitFor(`document.querySelectorAll('#historyList .history-row').length === 1`, { what: "only the versions of a.md" });
    await app.click("#historyAll");
    await app.waitFor(`document.querySelectorAll('#historyList .history-row').length === 3 && /b\\.md/.test(document.getElementById('historyList').textContent)`, { what: "all the versions" });
    if (shots) await app.screenshot(path.join(shots, "history.png"));
    await app.evaluate(`document.getElementById('historyDialog').close()`);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
    await app.stop();

    app = await startApp({ reset: false });
    await app.ready();
    await app.sleep(1500);
    assert.equal(await app.evaluate(`document.getElementById('appPromptDialog').open`), false, "nothing is offered twice");
  } finally { await app.stop({ force: true }); }
});
