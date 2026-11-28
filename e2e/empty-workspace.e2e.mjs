// The window without a document (the last tab closed), the ways out of it, and the start after it.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { clickTreeFile, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const state = `(() => { const shown = id => { const e = document.getElementById(id) ?? document.querySelector(id); return !!e && e.getClientRects().length > 0; }; return {
  empty: shown('emptyWorkspace'), editor: shown('editorGroups'), preview: shown('previewPane'), tools: shown('.formatbar'), tabs: document.querySelectorAll('#editorTabList .editor-tab').length,
  save: document.getElementById('saveButton').disabled, toggle: document.getElementById('togglePreview').disabled, count: document.querySelectorAll('.status-items').length && shown('.status-items') }; })()`;
const EMPTY = { empty: true, editor: false, preview: false, tools: false, tabs: 0, save: true, toggle: true, count: false };
const DOCUMENT = { empty: false, editor: true, preview: true, tools: true, tabs: 1, save: false, toggle: false, count: true };
const closeLast = app => app.click("#editorTabList .tab-close-button");

test("closing the last document shows the sign of the program, and a document brings the editor and the preview back", { skip }, async () => {
  const folder = writeFiles(workspace("empty"), { "note.md": "# Note\n\nText.\n" });
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.waitFor(`document.querySelectorAll('#editorTabList .editor-tab').length === 1`, { what: "the first tab" });
    await app.sleep(800);
    assert.deepEqual(await app.evaluate(state), DOCUMENT, "Untitled.md at the start");
    await closeLast(app); await app.sleep(400);
    assert.deepEqual(await app.evaluate(state), EMPTY);
    assert.equal(await app.evaluate(`(() => { const a = document.getElementById('emptyWorkspace').getBoundingClientRect(), p = document.getElementById('layout').getBoundingClientRect(); return Math.round(a.right) === Math.round(p.right); })()`), true, "the page takes the place of the preview too");
    if (process.env.SHOT) await app.screenshot(process.env.SHOT);
    // Nothing happens to a document that is not there.
    await app.key("s", "KeyS", 83, 2); await app.key("w", "KeyW", 87, 2); await app.type("stray"); await app.sleep(400);
    assert.deepEqual(await app.evaluate(state), EMPTY);

    await app.key("n", "KeyN", 78, 2); await app.sleep(600);
    assert.deepEqual(await app.evaluate(state), DOCUMENT, "Ctrl+N");
    await closeLast(app); await app.sleep(300);
    await app.click("#emptyNew"); await app.sleep(500);
    assert.deepEqual(await app.evaluate(state), DOCUMENT, "the button");
    await closeLast(app); await app.sleep(300);
    await openNote(app, "note.md", "Text."); await app.sleep(800);
    assert.deepEqual(await app.evaluate(state), DOCUMENT, "a file of the tree");
    await app.waitFor(`document.getElementById('preview').innerText.includes('Text.')`, { what: "the preview of the file" });
    await closeLast(app); await app.sleep(300);
    assert.equal(await app.evaluate(`document.querySelectorAll('#projectFiles .tree-entry.active').length`), 0, "no file is marked in the tree");
    // A command that writes into the document makes it one.
    await app.evaluate(`document.querySelector('.formatbar [data-prefix="# "]').click()`); await app.sleep(600);
    assert.deepEqual(await app.evaluate(state), DOCUMENT, "text put in by a command");
    assert.equal(await app.evaluate(`document.querySelector('.editor-tab').classList.contains('dirty')`), true);
    await closeLast(app);
    await app.waitFor(`!!document.querySelector('dialog[open]')`, { what: "the question about the unsaved text" });
    await app.evaluate(`[...document.querySelectorAll('dialog[open] button')].find(b => /Discard|Odrzuć/.test(b.textContent)).click()`); await app.sleep(400);
    assert.deepEqual(await app.evaluate(state), EMPTY);
    assert.deepEqual(app.problems, []);
  } finally { await app.stop(); }
  app = await startApp({ reset: false });
  try {
    await app.ready(); await app.sleep(800);
    assert.deepEqual(await app.evaluate(state), EMPTY, "the next start is without a document too");
    await app.evaluate(`document.getElementById('languageSelect').value = 'pl'; document.getElementById('languageSelect').dispatchEvent(new Event('change'))`); await app.sleep(300);
    assert.match(await app.text("#emptyWorkspace"), /Nowy dokument/);
    assert.equal(await app.text("#documentName"), "Brak dokumentu");
    await clickTreeFile(app, "note.md"); await app.sleep(800);
    assert.deepEqual(await app.evaluate(state), DOCUMENT);
  } finally { await app.stop(); }
  app = await startApp({ reset: false });
  try { await app.ready(); await app.sleep(800); assert.deepEqual(await app.evaluate(state), DOCUMENT, "with a document again"); } finally { await app.stop({ force: true }); }
});
