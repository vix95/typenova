// The project tree follows the disk without being drawn again: rows that stay are the same elements, a new file appears in its place, a removed one goes,
// the scroll position, the open folders, the selection and the focus stay, and at no moment is the tree empty.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote, waitForTreeFile } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`notes/n${String(i).padStart(2, "0")}.md`, `# Note ${i}\n`]));
const names = `[...document.querySelectorAll('#projectFiles [data-file-path]')].map(r => r.dataset.filePath.split(/[\\\\/]/).pop())`;

test("changes on disk update the tree in place, without drawing it again", { skip }, async () => {
  const folder = writeFiles(workspace("stable"), { "a.md": "# A\n", "z.md": "# Z\n", ...files });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await waitForTreeFile(app, "notes");
    await app.evaluate(`[...document.querySelectorAll('#projectFiles [data-file-path]')].find(r => r.dataset.filePath.endsWith('notes')).click()`);
    await waitForTreeFile(app, "n59.md");
    await openNote(app, "notes/n30.md", "Note 30");
    await app.sleep(1000); // the editor takes the focus when the note opens
    await app.evaluate(`(() => { const list = document.getElementById('projectFiles'); list.scrollTop = 600; for (const row of list.querySelectorAll('[data-file-path]')) row.__kept = true;
      window.__fewest = Infinity; window.__redraws = 0; new MutationObserver(() => { const n = list.querySelectorAll('[data-file-path]').length; window.__fewest = Math.min(window.__fewest, n); if (n < 10) window.__redraws++; }).observe(list, { childList: true, subtree: true });
      document.querySelector('#projectFiles [data-file-path$="n31.md"]').focus(); })()`);
    const before = await app.evaluate(`({ top: document.getElementById('projectFiles').scrollTop, count: ${names}.length })`);
    assert.equal(await app.evaluate(`document.activeElement.dataset.filePath?.endsWith('n31.md')`), true, "the row has the focus before the changes");

    fs.writeFileSync(path.join(folder, "notes", "n30b.md"), "# New\n");
    fs.rmSync(path.join(folder, "notes", "n05.md"));
    fs.writeFileSync(path.join(folder, "notes", "n40.md"), "# Note 40 changed\n");
    fs.writeFileSync(path.join(folder, "b.md"), "# B\n");
    await app.waitFor(`${names}.includes('n30b.md') && !${names}.includes('n05.md') && ${names}.includes('b.md')`, { what: "the changes in the tree", timeout: 15000 });
    await app.sleep(800);
    const after = await app.evaluate(`(() => { const list = document.getElementById('projectFiles'), rows = [...list.querySelectorAll('[data-file-path]')], all = ${names};
      return { top: list.scrollTop, count: all.length, kept: rows.filter(r => r.__kept).length, fresh: rows.filter(r => !r.__kept).map(r => r.dataset.filePath.split(/[\\\\/]/).pop()),
        order: [all.indexOf('a.md') < all.indexOf('b.md'), all.indexOf('b.md') < all.indexOf('z.md'), all.indexOf('n30.md') + 1 === all.indexOf('n30b.md')],
        active: document.querySelector('#projectFiles .tree-entry.active')?.dataset.filePath.endsWith('n30.md'), focus: document.activeElement?.dataset.filePath?.endsWith('n31.md'),
        open: !document.querySelector('#projectFiles div[data-path$="notes"]').hidden, fewest: window.__fewest, redraws: window.__redraws }; })()`);
    assert.deepEqual(after.fresh.sort(), ["b.md", "n30b.md"], "only the new files are new rows");
    assert.equal(after.kept, before.count - 1, "every other row is the same element");
    assert.equal(after.count, before.count + 1);
    assert.deepEqual(after.order, [true, true, true], "new files are in their place");
    assert.ok(Math.abs(after.top - before.top) <= 30, `the tree does not jump: ${before.top} → ${after.top}`);
    assert.deepEqual([after.active, after.focus, after.open], [true, true, true], "the selection, the focus and the open folder stay");
    assert.ok(after.fewest >= before.count - 1 && after.redraws === 0, `the tree was never emptied (fewest rows: ${after.fewest})`);

    // Collapse all and expand all, and the folder of the document opening by itself, work on the same rows too.
    await app.click("#collapseAllFolders");
    await app.waitFor(`document.querySelector('#projectFiles div[data-path$="notes"]').hidden`, { what: "collapse all" });
    await app.click("#expandAllFolders");
    await app.waitFor(`!document.querySelector('#projectFiles div[data-path$="notes"]').hidden`, { what: "expand all" });
    assert.equal(await app.evaluate(`[...document.querySelectorAll('#projectFiles [data-file-path]')].filter(r => r.__kept).length`), before.count - 1, "still the same rows");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
