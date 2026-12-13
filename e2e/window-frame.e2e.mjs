// The frame the program draws itself: the title bar with the tabs, the view modes and the buttons of the window, the side panel with its three views, the branch in the status bar.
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
const pressed = app => app.evaluate(`[...document.querySelectorAll('#views [aria-pressed=true], #sidebarMapTab[aria-pressed=true]')].map(b => b.id)`);

test("the side panel has three views, one of them shown, hides and works with the keyboard; the map covers the page", { skip }, async () => {
  const app = await startApp({ projects: [repository("frame-views")] });
  try {
    await app.ready();
    for (const [id, view] of [["sidebarDocumentTab", "documentView"], ["sidebarChangesTab", "gitView"], ["sidebarFilesTab", "filesView"]]) {
      await press(app, `#${id}`);
      assert.equal(await app.evaluate(`[...document.querySelectorAll('.sidebar-view')].filter(v => v.getBoundingClientRect().height > 0).map(v => v.id).join()`), view);
      assert.deepEqual(await pressed(app), [id]);
    }
    await press(app, "#sidebarDocumentTab");
    await press(app, "#sidebarToggle");
    assert.equal(await panelShown(app), false);
    assert.equal(await app.evaluate(`document.getElementById('sidebarToggle').getAttribute('aria-expanded')`), "false");
    await press(app, "#sidebarToggle");
    assert.deepEqual([await panelShown(app), await pressed(app)], [true, ["sidebarDocumentTab"]], "the same view is back");

    await press(app, "#sidebarFilesTab");
    await press(app, "#sidebarMapTab");
    await app.waitFor(`document.body.classList.contains('graph-mode')`, { what: "the map" });
    assert.equal(await app.evaluate(`document.getElementById('brainView').getBoundingClientRect().left >= document.getElementById('outlinePane').getBoundingClientRect().right - 1`), true, "the map leaves the panel in view");
    assert.equal(await app.evaluate(`document.querySelectorAll('#modeSwitch [aria-pressed=true]').length`), 0, "no mode of the document while the map is shown");
    await press(app, "#modeSource");
    assert.deepEqual(await app.evaluate(`[document.body.classList.contains('graph-mode'), document.querySelector('#modeSwitch [aria-pressed=true]').id]`), [false, "modeSource"], "a mode shows the document again");

    await app.evaluate(`document.getElementById('sidebarFilesTab').focus()`);
    await app.key("ArrowRight", "ArrowRight", 39);
    assert.equal(await app.evaluate(`document.activeElement.id`), "sidebarDocumentTab");
    for (const language of ["pl", "en"]) {
      await app.evaluate(`(() => { const s = document.getElementById('languageSelect'); s.value = '${language}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      const names = await app.evaluate(`[...document.querySelectorAll('#views button, #windowControls button, #modeSwitch button, #sidebarToggle, #commandButton, #toggleAi')].map(b => [b.id, b.dataset.tooltip, b.getAttribute('aria-label')])`);
      for (const [id, tooltip, label] of names) assert.ok(tooltip && label, `${id} has a name in ${language}`);
      assert.equal(names.find(([id]) => id === "sidebarToggle")[1], language === "pl" ? "Ukryj panel boczny" : "Hide the side panel");
    }
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});

test("the status bar shows the branch in use, with the number of changes", { skip }, async () => {
  const folder = repository("frame-branch");
  const app = await startApp({ projects: [folder] });
  const branch = name => app.waitFor(`!document.getElementById('branchStatus').hidden && document.getElementById('branchStatusName').textContent === ${JSON.stringify(name)}`, { what: `the branch ${name}` });
  try {
    await app.ready();
    await branch("main");
    git(folder, "switch", "-q", "-c", "feature/frame");
    await app.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await branch("feature/frame");
    git(folder, "switch", "-q", "--detach");
    await app.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await app.waitFor(`/^(older version|starsza wersja)$/.test(document.getElementById('branchStatusName').textContent)`, { what: "a version that is on no branch" });
    await press(app, "#branchStatus");
    assert.deepEqual(await pressed(app), ["sidebarChangesTab"], "a click shows the changes");
  } finally { await app.stop({ force: true }); }
});

test("one mode of the document is always on, and everything fits the smallest window", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("frame-modes"), { ...NOTES, "data.json": "{}\n" })] });
  const modes = () => app.evaluate(`[...document.querySelectorAll('#modeSwitch [aria-pressed=true]')].map(b => b.id).join()`);
  const shown = id => app.evaluate(`document.getElementById('${id}').getBoundingClientRect().width > 0`);
  try {
    await app.ready();
    await clickTreeFile(app, "note.md");
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('Second')`, { what: "the note" });
    for (const [id, preview, writer] of [["modeWrite", false, true], ["modeSource", false, false], ["modeSplit", true, false]]) {
      await press(app, `#${id}`);
      assert.deepEqual([await modes(), await shown("previewPane"), await app.evaluate(`document.body.classList.contains('writer-mode')`)], [id, preview, writer], id);
    }
    // A file that cannot be written in is shown another way, and the choice stays for the notes.
    await press(app, "#modeWrite");
    await clickTreeFile(app, "data.json");
    await app.waitFor(`document.getElementById('modeWrite').getAttribute('aria-disabled') === 'true'`, { what: "the JSON file" });
    assert.notEqual(await modes(), "modeWrite");
    await clickTreeFile(app, "note.md");
    await app.waitFor(`document.getElementById('modeWrite').getAttribute('aria-pressed') === 'true'`, { what: "the note in the chosen mode" });

    await app.send("Emulation.setDeviceMetricsOverride", { width: 900, height: 500, deviceScaleFactor: 1, mobile: false });
    await app.waitFor(`innerWidth === 900 && ['modeSplit', 'commandButton', 'toggleAi', 'windowClose', 'wordCount'].every(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.width > 0 && r.right <= 900; }) && document.documentElement.scrollWidth <= 900`, { what: "everything to fit 900 pixels" });
    if (process.env.SHOT) await app.screenshot(process.env.SHOT);
    await app.send("Emulation.clearDeviceMetricsOverride");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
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
    await app.evaluate(`document.getElementById('menuFocus').click()`);
    assert.deepEqual(await app.evaluate(`['windowClose', 'outlinePane', 'modeSwitch'].map(id => document.getElementById(id).getBoundingClientRect().height > 0)`), [true, false, false]);
    await app.evaluate(`document.getElementById('windowClose').click()`).catch(() => { /* the window is gone before it answers */ });
    await app.sleep(2500);
    await assert.rejects(fetch(`http://127.0.0.1:${app.port}/json`), "the program has ended");
  } finally { await app.stop({ force: true }); }
});
