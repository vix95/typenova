// The menu of the side panel: it holds the commands of the view that is shown, works with the keyboard, and its button looks like the other "more" buttons.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, waitForTreeFile } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const menu = app => app.evaluate(`(() => { const m = document.getElementById('viewMoreMenu'); return { hidden: m.hidden, expanded: document.getElementById('viewMore').getAttribute('aria-expanded'), items: [...m.querySelectorAll('button:not([hidden])')].map(b => b.id) }; })()`);

test("the menu of the side panel offers the commands of the view that is shown", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("actions"), { "a.md": "# A\n", "folder/in.md": "# In\n" })] });
  try {
    await app.ready();
    await waitForTreeFile(app, "a.md");
    assert.equal((await menu(app)).hidden, true);
    await app.click("#viewMore");
    let now = await menu(app);
    assert.deepEqual([now.hidden, now.expanded], [false, "true"]);
    if (process.env.E2E_SHOTS) await app.screenshot(`${process.env.E2E_SHOTS}/menu-files.png`);
    assert.deepEqual(now.items, ["addFolderFromMenu", "openProject", "refreshProject", "expandAllFolders", "collapseAllFolders", "replaceInProject", "projectTags", "checkLinks", "closeProject"]);
    const box = await app.evaluate(`(() => { const r = document.getElementById('viewMoreMenu').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: innerWidth, h: innerHeight }; })()`);
    assert.ok(box.left >= 0 && box.right <= box.w && box.top >= 0 && box.bottom <= box.h, "the menu is inside the window");
    await app.key("Escape", "Escape", 27);
    now = await menu(app);
    assert.deepEqual([now.hidden, now.expanded], [true, "false"], "Escape closes the menu");
    assert.equal(await app.evaluate(`document.activeElement.id`), "viewMore", "the focus returns to the button");

    await app.click("#viewMore");
    await app.click("#expandAllFolders");
    await waitForTreeFile(app, "in.md");
    assert.equal((await menu(app)).hidden, true, "choosing an item closes the menu");
    await app.click("#viewMore");
    await app.click("#collapseAllFolders");
    await app.waitFor(`![...document.querySelectorAll('[data-file-path]')].some(row => row.dataset.filePath.endsWith('in.md') && row.getBoundingClientRect().height > 0)`, { what: "the folders to close" });

    for (const [tab, first] of [["#sidebarDocumentTab", "expandAll"], ["#sidebarChangesTab", "gitViewRefresh"]]) {
      await app.click(tab);
      await app.click("#viewMore");
      assert.equal((await menu(app)).items[0], first, tab);
      await app.key("Escape", "Escape", 27);
    }
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});

test("every button with more options shows three vertical dots in the middle of the button", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("dots"), { "a.md": "# A\n" })] });
  try {
    await app.ready();
    await app.click("#terminalToggle");
    const dots = `['#viewMore', '#terminalMore'].map(selector => {
      const button = document.querySelector(selector), box = button.getBoundingClientRect();
      const at = [...button.querySelectorAll('circle')].map(c => { const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2 - box.left - box.width / 2, y: r.top + r.height / 2 - box.top - box.height / 2 }; });
      return { selector, shown: box.width > 0, count: at.length, centred: at.every(d => Math.abs(d.x) < 1.5) && Math.abs(at[1].y) < 1.5, spread: at[2].y - at[0].y };
    })`;
    await app.waitFor(`${dots}.every(d => d.shown)`, { what: "the buttons on screen" });
    for (const button of await app.evaluate(dots)) {
      assert.equal(button.count, 3, button.selector);
      assert.ok(button.centred, `${button.selector}: one dot above another, in the middle`);
      assert.ok(button.spread > 6, `${button.selector}: the dots are apart (${button.spread}px)`);
    }
    if (process.env.SHOT) await app.screenshot(process.env.SHOT);
  } finally { await app.stop({ force: true }); }
});
