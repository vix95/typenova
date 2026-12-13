// The frame the program draws itself: the title bar with the buttons of the window, the bar with the Git actions, the vertical bar of views, the branch in the status bar, and the button that shows the file in the file explorer.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { clickTreeFile, git, ignorableProblem } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const NOTES = { "note.md": "# First\n\n## Second\n\ntext\n" };

function repository(name) {
  const folder = writeFiles(workspace(name), NOTES);
  git(folder, "init", "-q", "-b", "main");
  for (const [key, value] of [["user.email", "t@example.com"], ["user.name", "Tester"], ["commit.gpgsign", "false"]]) git(folder, "config", key, value);
  git(folder, "add", "."); git(folder, "commit", "-q", "-m", "First");
  return folder;
}
/** A click of the real mouse in the middle of an element. */
async function press(app, selector) {
  const at = await app.evaluate(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await app.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
}
const panelShown = app => app.evaluate(`document.getElementById('outlinePane').getBoundingClientRect().width > 0`);
const pressed = app => app.evaluate(`[...document.querySelectorAll('#activityBar [aria-pressed=true]')].map(b => b.id)`);

test("the bar at the left edge switches the views, hides the panel and works with the keyboard", { skip }, async () => {
  const app = await startApp({ projects: [repository("frame-views")] });
  try {
    await app.ready();
    const place = await app.evaluate(`(() => { const bar = document.getElementById('activityBar').getBoundingClientRect(), panel = document.getElementById('outlinePane').getBoundingClientRect(); return { left: bar.left, beside: panel.left >= bar.right - 1 }; })()`);
    assert.deepEqual(place, { left: 0, beside: true });
    for (const [id, view] of [["sidebarOutlineTab", "outlineView"], ["sidebarOpenTab", "openDocumentsView"], ["openBookmarks", "bookmarksView"], ["openHighlights", "highlightsView"], ["openGitPanel", "gitView"], ["sidebarFilesTab", "filesView"]]) {
      await press(app, `#${id}`);
      assert.equal(await app.evaluate(`document.getElementById('${view}').getBoundingClientRect().height > 0`), true, view);
      assert.deepEqual(await pressed(app), [id]);
    }
    await press(app, "#sidebarFilesTab");
    assert.equal(await panelShown(app), false, "the shown view again: the panel goes away");
    assert.deepEqual(await pressed(app), []);
    await press(app, "#openBookmarks");
    assert.equal(await panelShown(app), true);
    await press(app, "#sidebarToggle");
    assert.equal(await panelShown(app), false);
    assert.equal(await app.evaluate(`document.getElementById('sidebarToggle').getAttribute('aria-expanded')`), "false");
    await press(app, "#sidebarToggle");
    assert.deepEqual([await panelShown(app), await pressed(app)], [true, ["openBookmarks"]], "the same view is back");

    await press(app, "#sidebarBrainTab");
    await app.waitFor(`document.body.classList.contains('graph-mode')`, { what: "the graph" });
    assert.equal(await app.evaluate(`document.getElementById('brainView').getBoundingClientRect().left >= document.getElementById('activityBar').getBoundingClientRect().right - 1`), true, "the graph leaves the bar in view");
    await press(app, "#sidebarFilesTab");
    assert.deepEqual([await app.evaluate(`document.body.classList.contains('graph-mode')`), await pressed(app)], [false, ["sidebarFilesTab"]]);

    await app.evaluate(`document.getElementById('sidebarFilesTab').focus()`);
    await app.key("ArrowDown", "ArrowDown", 40);
    assert.equal(await app.evaluate(`document.activeElement.id`), "sidebarOutlineTab");
    for (const language of ["pl", "en"]) {
      await app.evaluate(`(() => { const s = document.getElementById('languageSelect'); s.value = '${language}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const names = await app.evaluate(`[...document.querySelectorAll('#activityBar button, #quickBar button, #windowControls button, #previewRevealButton')].map(b => [b.id, b.dataset.tooltip, b.getAttribute('aria-label')])`);
      for (const [id, tooltip, label] of names) assert.ok(tooltip && label, `${id} has a name in ${language}`);
      assert.equal(names.find(([id]) => id === "sidebarToggle")[1], language === "pl" ? "Ukryj panel boczny" : "Hide the side panel");
    }
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});

test("the status bar shows the branch in use, and the Git actions are on the second bar", { skip }, async () => {
  const folder = repository("frame-branch");
  const app = await startApp({ projects: [folder] });
  const branch = name => app.waitFor(`!document.getElementById('branchStatus').hidden && document.getElementById('branchStatusName').textContent === ${JSON.stringify(name)}`, { what: `the branch ${name}` });
  try {
    await app.ready();
    await branch("main");
    const order = await app.evaluate(`(() => { const x = id => document.getElementById(id).getBoundingClientRect().left; return x('branchStatus') < x('branchSeparator') && x('branchSeparator') < x('statusText'); })()`);
    assert.equal(order, true, "the branch is before the separator");
    git(folder, "switch", "-q", "-c", "feature/frame");
    await app.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await branch("feature/frame");
    git(folder, "switch", "-q", "--detach");
    await app.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await branch(git(folder, "rev-parse", "--short", "HEAD").trim());
    await press(app, "#branchStatus");
    assert.deepEqual(await pressed(app), ["openGitPanel"], "a click shows the Git view");
    const bar = await app.evaluate(`(() => { const top = document.getElementById('topbar').getBoundingClientRect(), bar = document.getElementById('quickBar').getBoundingClientRect(); return { under: bar.top >= top.bottom - 1, smaller: bar.height < top.height, has: ['gitSyncButton', 'gitPullButton'].every(id => document.getElementById('quickBar').contains(document.getElementById(id))), repo: document.getElementById('quickBarRepo').textContent }; })()`);
    assert.deepEqual(bar, { under: true, smaller: true, has: true, repo: folder.split(/[\\/]/).at(-1) });
  } finally { await app.stop({ force: true }); }
});

test("the section path is plain text, and the file can be shown in the file explorer once it has a place on the disk", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("frame-path"), NOTES)] });
  try {
    await app.ready();
    assert.equal(await app.evaluate(`document.getElementById('previewRevealButton').disabled`), true, "a document that was never saved");
    await clickTreeFile(app, "note.md");
    await app.waitFor(`!document.getElementById('previewRevealButton').disabled`, { what: "the button of a saved document" });
    await app.waitFor(`document.querySelectorAll('.heading-breadcrumb-item').length > 1`, { what: "the section path" });
    // The smallest window, with the panel open: nothing is cut off at the right edge, and the title bar stays one row.
    await app.send("Emulation.setDeviceMetricsOverride", { width: 900, height: 500, deviceScaleFactor: 1, mobile: false });
    await app.waitFor(`innerWidth === 900 && ['previewMoreButton', 'windowClose'].every(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.right <= 900; }) && document.getElementById('topbar').offsetHeight === 40`, { what: "everything to fit 900 pixels" });
    if (process.env.SHOT) await app.screenshot(process.env.SHOT);
    await app.send("Emulation.clearDeviceMetricsOverride");
    for (const theme of ["midnight", "light", "newsprint", "retro", "contrast"]) {
      const framed = await app.evaluate(`(document.documentElement.dataset.theme = '${theme}', [...document.querySelectorAll('.heading-breadcrumb-item')].filter(b => { const s = getComputedStyle(b); return parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none' || s.backgroundColor !== 'rgba(0, 0, 0, 0)'; }).length)`);
      assert.equal(framed, 0, theme);
    }
  } finally { await app.stop({ force: true }); }
});

test("the buttons of the window work, also while a dialog is open, and focus mode keeps them", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("frame-window"), NOTES)] });
  const minimized = () => app.invoke("plugin:window|is_minimized", { label: "main" });
  try {
    await app.ready();
    assert.equal(await app.invoke("plugin:window|is_decorated", { label: "main" }), false);
    // Moving and maximizing would disturb the person at the computer: that the program may do it is told by the answer about a window that does not exist.
    for (const command of ["start_dragging", "toggle_maximize", "internal_toggle_maximize"]) await assert.rejects(app.invoke(`plugin:window|${command}`, { label: "none" }), error => !/not allowed/i.test(error.message), command);
    await app.evaluate(`document.getElementById('settingsDialog').showModal()`);
    await press(app, "#windowMinimize");
    const deadline = Date.now() + 5000;
    while (!await minimized() && Date.now() < deadline) await app.sleep(100);
    assert.equal(await minimized(), true, "minimized through the backdrop");
    assert.equal(await app.evaluate(`document.getElementById('settingsDialog').open`), true, "the dialog stays");
    await app.evaluate(`document.getElementById('settingsDialog').close()`);
    await app.evaluate(`document.getElementById('focusButton').click()`);
    assert.deepEqual(await app.evaluate(`['windowClose', 'activityBar', 'quickBar'].map(id => document.getElementById(id).getBoundingClientRect().height > 0)`), [true, false, false]);
    await app.evaluate(`document.getElementById('windowClose').click()`).catch(() => { /* the window is gone before it answers */ });
    await app.sleep(2500);
    await assert.rejects(fetch(`http://127.0.0.1:${app.port}/json`), "the program has ended");
  } finally { await app.stop({ force: true }); }
});
