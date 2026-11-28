// The order of the project folders: dragging a folder's row with the real mouse, the keyboard, the context menu; nothing moves on disk and the order survives a restart.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { waitForTreeFile } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const order = `[...document.querySelectorAll('#projectFiles [data-project-root="true"]')].map(row => row.dataset.filePath.replace(/\\\\/g, '/').split('/').pop()).join(' ')`;
const rowBox = name => `(() => { const row = [...document.querySelectorAll('#projectFiles [data-project-root="true"]')].find(r => r.dataset.filePath.replace(/\\\\/g, '/').endsWith('/${name}')); const b = row.getBoundingClientRect(); return { x: b.left + 60, y: b.top + b.height / 2, top: b.top, bottom: b.bottom }; })()`;
const waitOrder = (app, wanted) => app.waitFor(`${order} === ${JSON.stringify(wanted)}`, { what: `the order ${wanted}` });

async function drag(app, name, target, { escape = false, shot = null } = {}) {
  const mouse = (type, x, y, buttons) => app.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons, clickCount: 1 });
  const from = await app.evaluate(rowBox(name));
  await mouse("mouseMoved", from.x, from.y, 0); await mouse("mousePressed", from.x, from.y, 1);
  await mouse("mouseMoved", from.x, from.y - 10, 1);
  const to = await target();
  await mouse("mouseMoved", to.x, to.y, 1); await app.sleep(150);
  if (shot) await app.screenshot(shot);
  const during = await app.evaluate(`({ lines: document.querySelectorAll('.tree-root-insert-before, .tree-root-insert-after').length, files: [...document.querySelectorAll('#projectFiles .tree-file')].filter(r => r.offsetParent).length })`);
  if (escape) await app.key("Escape", "Escape", 27);
  await mouse("mouseReleased", to.x, to.y, 0); await app.sleep(300);
  return during;
}

test("the folders of the tree change their order by the mouse, the keyboard and the menu, and keep it", { skip }, async () => {
  const base = workspace("root-order");
  const roots = ["one", "two", "three"].map(name => writeFiles(path.join(base, name), { [`${name}.md`]: `# ${name}\n` }));
  let app = await startApp({ projects: roots });
  try {
    await app.ready();
    await waitOrder(app, "one two three");
    await waitForTreeFile(app, "one.md");

    const during = await drag(app, "three", async () => { const box = await app.evaluate(rowBox("one")); return { x: box.x, y: box.top + 3 }; }, { shot: process.env.SHOT });
    assert.deepEqual(during, { lines: 1, files: 0 }, "one line marks the place and the contents are out of the way");
    await waitOrder(app, "three one two");
    assert.equal(await app.evaluate(`document.activeElement.dataset.filePath?.endsWith('three')`), true, "the moved folder has the focus");
    await waitForTreeFile(app, "one.md");
    assert.equal(await app.evaluate(`[...document.querySelectorAll('#projectFiles .tree-file')].some(r => r.offsetParent)`), true, "an open folder is open again after the drag");
    assert.equal(await app.evaluate(`document.querySelector('.tree-root-dragging, .tree-root-insert-before, .tree-root-insert-after, .tree-dragging') === null && !document.body.classList.contains('tree-pointer-dragging')`), true, "nothing of the drag is left");

    const belowTwo = async (dx = 0) => { const box = await app.evaluate(rowBox("two")); return { x: box.x + dx, y: box.bottom + 3 }; };
    await drag(app, "three", () => belowTwo(), { escape: true });
    assert.equal(await app.evaluate(order), "three one two", "Escape gives up");
    await drag(app, "three", () => belowTwo(900));
    assert.equal(await app.evaluate(order), "three one two", "a drop outside the tree changes nothing");
    await drag(app, "three", () => belowTwo());
    await waitOrder(app, "one two three");

    const focusRoot = index => app.evaluate(`[...document.querySelectorAll('#projectFiles [data-project-root="true"]')][${index}].focus()`);
    await focusRoot(2);
    await app.key("ArrowUp", "ArrowUp", 38, 1);
    await waitOrder(app, "one three two");
    await app.waitFor(`document.activeElement.dataset.filePath?.endsWith('three')`, { what: "the focus on the moved folder" });
    await app.key("ArrowUp", "ArrowUp", 38, 1 + 8);
    await waitOrder(app, "three one two");

    await app.evaluate(`(() => { const row = document.querySelector('#projectFiles [data-project-root="true"]'); const b = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); })()`);
    await app.waitFor(`!!document.querySelector('[data-tree-context="root-bottom"]')`, { what: "the entries of the menu" });
    assert.deepEqual(await app.evaluate(`['up','top','down','bottom'].map(m => document.querySelector('[data-tree-context="root-' + m + '"]').disabled)`), [true, true, false, false], "the first folder cannot go higher");
    if (process.env.SHOT) await app.screenshot(process.env.SHOT.replace(".png", "-menu.png"));
    await app.click('[data-tree-context="root-bottom"]');
    await waitOrder(app, "one two three");
    await focusRoot(0);
    await app.key("ArrowDown", "ArrowDown", 40, 1);
    await waitOrder(app, "two one three");
    for (const root of roots) assert.ok(fs.existsSync(path.join(root, `${path.basename(root)}.md`)), "nothing moved on disk");
  } finally { await app.stop(); }
  app = await startApp({ reset: false });
  try { await app.ready(); await waitOrder(app, "two one three"); } finally { await app.stop(); }
});
