// A project folder closed in the tree stays closed after a restart; the others come back open, with their open sub-folders.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { waitForTreeFile } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const row = name => `[...document.querySelectorAll('#projectFiles .tree-entry')].find(r => r.dataset.entryType === 'directory' && r.dataset.filePath.replace(/\\\\/g, '/').endsWith('/${name}'))`;
const isOpen = name => `!${row(name)}.nextElementSibling.hidden`;
const state = `({ one: ${isOpen("one")}, two: ${isOpen("two")}, three: ${isOpen("three")} })`;

test("a closed project folder stays closed after a restart", { skip }, async () => {
  const base = workspace("root-closed");
  const roots = ["one", "two", "three"].map(name => writeFiles(path.join(base, name), { [`${name}.md`]: `# ${name}\n`, "inner/deep.md": "# deep\n" }));
  let app = await startApp({ projects: roots });
  try {
    await app.ready();
    await waitForTreeFile(app, "one.md");
    assert.deepEqual(await app.evaluate(state), { one: true, two: true, three: true }, "the project folders start open");
    await app.evaluate(`${row("two")}.click()`);
    await app.evaluate(`${row("three")}.click()`);
    await app.evaluate(`[...document.querySelectorAll('#projectFiles .tree-entry')].find(r => r.dataset.filePath.replace(/\\\\/g, '/').endsWith('/one/inner')).click()`);
    await waitForTreeFile(app, "deep.md");
    await app.evaluate(`${row("three")}.click()`);
    assert.deepEqual(await app.evaluate(state), { one: true, two: false, three: true });
    await app.sleep(300);
  } finally { await app.stop(); }
  app = await startApp({ projects: roots, reset: false });
  try {
    await app.ready();
    await waitForTreeFile(app, "deep.md");
    assert.deepEqual(await app.evaluate(state), { one: true, two: false, three: true }, "two stays closed, one and three are open as they were left");
    assert.equal(await app.evaluate(`${isOpen("inner")}`), true, "an open folder inside comes back open");
  } finally { await app.stop(); }
});
