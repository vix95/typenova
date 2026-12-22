// Comparing two files: "Choose for comparing" and "Compare with …" in the menu of the tree open a window with the two side by side, the changes counted, deleted and added lines marked, and Next going from change to change.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;

async function treeMenu(app, name, action) {
  await app.waitFor(`!!document.querySelector('#projectFiles [data-file-path$="${name}"]')`, { what: `${name} in the tree` });
  await app.evaluate(`(() => { const e = document.querySelector('#projectFiles [data-file-path$="${name}"]'); const b = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); })()`);
  await app.waitFor(`!!document.querySelector('[data-tree-context="${action}"]')`, { what: `${action} in the menu of ${name}` });
  await app.click(`[data-tree-context="${action}"]`);
}

test("two files are compared side by side from the menu of the tree", { skip }, async () => {
  const folder = writeFiles(workspace("compare"), { "plan.md": "# Plan\nStage 1 by Friday\nStage 2\nStage 3\n", "plan-old.md": "# Plan\nStage 1\nStage 2\nAsk Ola\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await treeMenu(app, "plan-old.md", "compare-choose");
    await treeMenu(app, "plan.md", "compare-with");
    await app.waitFor(`!!document.querySelector('dialog.compare-dialog[open]')`, { what: "the comparison" });
    assert.match(await app.text("dialog.compare-dialog .dialog-title"), /^plan-old\.md ↔ plan\.md · 2 (zmiany|changes)$/);
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.compare-text.del')].map(e => e.textContent)`), ["Stage 1", "Ask Ola"]);
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.compare-text.add')].map(e => e.textContent)`), ["Stage 1 by Friday", "Stage 3"]);
    await app.waitFor(`document.querySelectorAll('.compare-text.is-current').length === 2`, { what: "the first change marked" });
    assert.equal(await app.evaluate(`document.querySelector('.compare-text.is-current').textContent`), "Stage 1");
    await app.evaluate(`[...document.querySelectorAll('.compare-actions button')][1].click()`);
    assert.equal(await app.evaluate(`document.querySelector('.compare-text.is-current').textContent`), "Ask Ola", "Next goes to the second change");
    if (shots) await app.screenshot(`${shots}/compare.png`);
    await app.key("Escape", "Escape", 27);
    await app.waitFor(`!document.querySelector('dialog.compare-dialog')`, { what: "the window closed" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
