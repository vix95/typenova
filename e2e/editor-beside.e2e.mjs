// Two documents side by side: a program in one editor group and a note shown as a preview in the other, by the menu of the tree
// or by dragging a tab onto the preview; each group has its own preview button, and the groups come back after a restart.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { clickTreeFile, waitForTreeFile } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const files = { "app.py": "import os\n# a comment\nprint('hi')\n", "notes.md": "# Notes\n\nSome **bold** text.\n\n- one\n- two\n" };
const state = `(() => { const groups = [...document.querySelectorAll('#editorGroups .editor-group')]; return {
  groups: groups.map(g => ({ tabs: [...g.querySelectorAll('.editor-tab')].map(t => t.querySelector('.editor-tab-label').textContent), page: g.classList.contains('shows-page'),
    heading: g.querySelector('.group-page h1')?.textContent ?? null, toggle: (b => b && !b.hidden ? b.getAttribute('aria-pressed') : null)(g.querySelector('.group-page-toggle')) })),
  previewPane: !document.getElementById('previewPane').classList.contains('hidden'), split: document.getElementById('modeSplit').getAttribute('aria-disabled') }; })()`;
const treeMenu = async (app, name, action) => {
  await app.evaluate(`(() => { const row = [...document.querySelectorAll('[data-file-path]')].find(r => r.dataset.filePath.replace(/\\\\/g, '/').endsWith('/${name}')); const b = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: b.left + 20, clientY: b.top + 5 })); })()`);
  await app.waitFor(`!!document.querySelector('[data-tree-context="${action}"]')`, { what: `the item ${action}` });
  await app.evaluate(`document.querySelector('[data-tree-context="${action}"]').click()`);
};

test("a program and the preview of a note side by side, by the menu of the tree, and back after a restart", { skip }, async () => {
  const folder = writeFiles(workspace("beside"), files);
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await clickTreeFile(app, "app.py");
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('import os')`, { what: "app.py" });
    await treeMenu(app, "notes.md", "preview-beside");
    await app.waitFor(`document.querySelectorAll('#editorGroups .editor-group').length === 2 && !!document.querySelector('.group-page h1')`, { what: "the preview beside" });
    let now = await app.evaluate(state);
    assert.deepEqual(now.groups.map(g => [g.tabs.includes("app.py"), g.page, g.heading, g.toggle]), [[true, false, null, null], [false, true, "Notes", "true"]], JSON.stringify(now));
    assert.equal(now.previewPane, false, "no third column of preview");
    assert.equal(now.split, "true", "the split mode says each group has its own preview");
    if (shots) await app.screenshot(path.join(shots, "beside-preview.png"));

    await app.evaluate(`document.querySelectorAll('.group-page-toggle')[1].click()`);
    now = await app.evaluate(state);
    assert.deepEqual([now.groups[1].page, now.groups[1].toggle], [false, "false"], "the button shows the source again");
    await app.evaluate(`document.querySelectorAll('.group-page-toggle')[1].click()`);
    await app.waitFor(`document.querySelectorAll('#editorGroups .editor-group')[1].classList.contains('shows-page')`, { what: "the preview again" });
    await app.sleep(400);
  } finally { await app.stop(); }

  app = await startApp({ projects: [folder], reset: false });
  try {
    await app.ready();
    await app.waitFor(`document.querySelectorAll('#editorGroups .editor-group').length === 2 && !!document.querySelector('.group-page h1')`, { what: "the groups after a restart", timeout: 30000 });
    // One group again: the preview beside the editor is back.
    await app.evaluate(`document.getElementById('splitToggle').click()`);
    await app.waitFor(`document.querySelectorAll('#editorGroups .editor-group').length === 1`, { what: "one group" });
    const merged = await app.evaluate(state);
    assert.equal(merged.groups[0].page, false, "a single group follows the view mode");
  } finally { await app.stop(); }
});

test("a tab dragged onto the preview opens beside, as a preview", { skip }, async () => {
  const folder = writeFiles(workspace("beside-drag"), files);
  const app = await startApp({ projects: [folder] });
  const mouse = (type, x, y, extra = {}) => app.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1, ...extra });
  try {
    await app.ready();
    await waitForTreeFile(app, "app.py");
    await treeMenu(app, "app.py", "open");
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('import os')`, { what: "app.py" });
    await treeMenu(app, "notes.md", "open");
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('# Notes')`, { what: "notes.md" });
    await app.evaluate(`document.getElementById('modeSplit').click()`);
    await app.waitFor(`!document.getElementById('previewPane').classList.contains('hidden')`, { what: "the preview beside the editor" });
    const tab = await app.evaluate(`(() => { const t = [...document.querySelectorAll('.editor-tab')].find(t => t.textContent.includes('notes')); const b = t.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    const pane = await app.evaluate(`(() => { const b = document.getElementById('previewPane').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await mouse("mouseMoved", tab.x, tab.y); await mouse("mousePressed", tab.x, tab.y, { buttons: 1 });
    for (const step of [0.1, 0.3, 0.6, 0.9, 1]) { await mouse("mouseMoved", tab.x + (pane.x - tab.x) * step, tab.y + (pane.y - tab.y) * step, { buttons: 1 }); }
    await app.sleep(200);
    assert.match(await app.evaluate(`document.querySelector('.group-drop-overlay')?.textContent ?? ''`), /preview/, "the place says the tab opens beside as a preview");
    await mouse("mouseReleased", pane.x, pane.y);
    await app.waitFor(`document.querySelectorAll('#editorGroups .editor-group').length === 2 && !!document.querySelector('.group-page h1')`, { what: "the preview beside" });
    const now = await app.evaluate(state);
    assert.deepEqual(now.groups.map(g => [g.tabs.includes("app.py"), g.page]), [[true, false], [false, true]]);
    assert.equal(now.previewPane, false);
  } finally { await app.stop(); }
});
