// The alias of a project folder: set, changed and removed from the context menu, shown in italics after the name, kept in the folder's config file; nothing is renamed on disk.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, readText, startApp, workspace, writeFiles } from "./harness.mjs";
import { waitForTreeFile, waitUntil } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const configOf = root => path.join(root, "typenova.config.json");
const aliasIn = root => fs.existsSync(configOf(root)) ? JSON.parse(readText(configOf(root))).alias : undefined;
const names = `[...document.querySelectorAll('#projectFiles [data-project-root="true"] .tree-entry-label')].map(label => label.textContent).join(' | ')`;
const waitNames = (app, wanted) => app.waitFor(`${names} === ${JSON.stringify(wanted)}`, { what: `the names ${wanted}` });
const shot = (app, name) => process.env.SHOT ? app.screenshot(process.env.SHOT.replace(".png", `-${name}.png`)) : undefined;

async function openMenu(app, selector) {
  await app.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); const b = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); })()`);
  await app.waitFor(`!document.getElementById('treeContextMenu').hidden && document.getElementById('treeContextMenu').style.visibility === 'visible' && !!document.querySelector('[data-tree-context="root-alias"]')`, { what: "the alias entry of the menu" });
}

/** Opens the dialog from the menu, types the alias with the keyboard and presses Enter. */
async function giveAlias(app, selector, alias) {
  await openMenu(app, selector);
  await app.click('[data-tree-context="root-alias"]');
  await app.waitFor(`document.activeElement?.matches('dialog[open] .name-dialog-input')`, { what: "the alias dialog" });
  if (alias) await app.type(alias);
  await app.key("Enter", "Enter", 13);
}

test("a project folder gets an alias that is shown in italics, kept in its config file and removed again", { skip }, async () => {
  const base = workspace("root-alias");
  const roots = ["one", "two"].map(name => writeFiles(path.join(base, name), { [`${name}.md`]: `# ${name}\n`, "sub/inner.md": "# inner\n" }));
  fs.writeFileSync(configOf(roots[1]), JSON.stringify({ version: 1, custom: { keep: "me" } }));
  const first = '#projectFiles [data-project-root="true"]';
  const second = `${first} ~ [data-project-root="true"]`;
  let app = await startApp({ projects: roots });
  try {
    await app.ready();
    await waitForTreeFile(app, "one.md");
    await waitNames(app, "one | two");

    // An ordinary folder has no alias entry.
    await app.evaluate(`(() => { const e = [...document.querySelectorAll('#projectFiles .tree-folder')].find(r => r.dataset.filePath.endsWith('sub')); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 200 })); })()`);
    assert.equal(await app.evaluate(`document.querySelector('[data-tree-context="rename"]') !== null && document.querySelector('[data-tree-context="root-alias"]') === null`), true);

    await openMenu(app, first);
    assert.match(await app.text('[data-tree-context="root-alias"]'), /^(Add|Dodaj) alias…$/);
    assert.equal(await app.evaluate(`document.querySelector('[data-tree-context="root-alias-remove"]')`), null);
    await app.sleep(200); await shot(app, "menu");

    // An empty alias is refused, Escape changes nothing.
    await giveAlias(app, first, "");
    await app.waitFor(`document.querySelector('.name-dialog-error')?.hidden === false`, { what: "the message about an empty alias" });
    await shot(app, "dialog");
    await app.key("Escape", "Escape", 27);
    await app.waitFor(`!document.querySelector('.name-dialog')`, { what: "the dialog closed" });
    assert.equal(fs.existsSync(configOf(roots[0])), false);

    await giveAlias(app, first, "my notes");
    await waitNames(app, "one (my notes) | two");
    await giveAlias(app, second, "<b>work</b> żółć");
    await waitNames(app, "one (my notes) | two (<b>work</b> żółć)");
    assert.equal(aliasIn(roots[0]), "my notes");
    assert.deepEqual(JSON.parse(readText(configOf(roots[1]))), { version: 1, custom: { keep: "me" }, alias: "<b>work</b> żółć" }, "the rest of the config is kept");
    assert.deepEqual(await app.evaluate(`(() => { const label = document.querySelector('${first} .tree-entry-label'); return [getComputedStyle(label).fontStyle, getComputedStyle(label.querySelector('.tree-root-alias')).fontStyle, label.closest('.tree-entry').dataset.tooltip.endsWith('one (my notes)')]; })()`), ["normal", "italic", true]);
    assert.deepEqual(fs.readdirSync(base).sort(), ["one", "two"], "the folders keep their names");
    assert.equal(await app.evaluate(`document.querySelector('${first}').dataset.filePath.endsWith('one')`), true);
    await shot(app, "tree");
  } finally { await app.stop(); }

  app = await startApp({ reset: false });
  try {
    await app.ready();
    await waitNames(app, "one (my notes) | two (<b>work</b> żółć)");

    // The dialog starts with the alias there is, selected, so typing replaces it.
    await giveAlias(app, first, "diary");
    await waitNames(app, "one (diary) | two (<b>work</b> żółć)");
    assert.equal(aliasIn(roots[0]), "diary");

    // Changed outside the program: shown when the window gets the focus.
    fs.writeFileSync(configOf(roots[0]), JSON.stringify({ alias: "from outside" }));
    await app.evaluate(`window.dispatchEvent(new Event('focus'))`);
    await waitNames(app, "one (from outside) | two (<b>work</b> żółć)");

    // A file that is not a config is never overwritten.
    fs.writeFileSync(configOf(roots[1]), "not a config");
    await giveAlias(app, second, "lost");
    await app.waitFor(`/typenova\\.config\\.json/.test(document.getElementById('toast')?.textContent ?? document.body.innerText)`, { what: "the message that it was not saved" });
    assert.equal(readText(configOf(roots[1])), "not a config");
    fs.rmSync(configOf(roots[1]));

    await openMenu(app, first);
    await app.click('[data-tree-context="root-alias-remove"]');
    await app.waitFor(`document.querySelector('${first} .tree-entry-label').textContent === 'one'`, { what: "the name without the alias" });
    await waitUntil(() => !fs.existsSync(configOf(roots[0])), { what: "the empty config file removed" });

    // A single folder has no row: its alias is shown in the heading, and set from the menu of the heading.
    await app.evaluate(`document.querySelector('${second} .tree-root-remove').click()`);
    await app.waitFor(`document.getElementById('projectName').textContent === 'one'`, { what: "the heading of the single folder" });
    await giveAlias(app, ".project-tree-head", "alone");
    await app.waitFor(`document.getElementById('projectName').textContent === 'one (alone)' && getComputedStyle(document.querySelector('#projectName em')).fontStyle === 'italic'`, { what: "the alias in the heading" });
    assert.equal(aliasIn(roots[0]), "alone");
    await shot(app, "single");
  } finally { await app.stop(); }
});
