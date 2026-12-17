// The alias of a project folder: set, changed and removed from the context menu, shown in italics after the name, kept in TypeNova's own data
// (never written into the folder); an alias an earlier version left in the folder's typenova.config.json is taken over once; nothing is renamed on disk.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { appData, exeExists, readText, startApp, workspace, writeFiles } from "./harness.mjs";
import { waitForTreeFile, waitUntil } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const configOf = root => path.join(root, "typenova.config.json");
const kept = () => { const file = path.join(appData(), "workspace", "projects.json"); return fs.existsSync(file) ? JSON.parse(readText(file)).projects : {}; };
const keyOf = root => root.replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();
const aliasIn = root => kept()[keyOf(root)]?.alias;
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

test("a project folder gets an alias that is shown in italics, kept by TypeNova (not in the folder) and removed again", { skip }, async () => {
  const base = workspace("root-alias");
  const roots = ["one", "two"].map(name => writeFiles(path.join(base, name), { [`${name}.md`]: `# ${name}\n`, "sub/inner.md": "# inner\n" }));
  const legacy = JSON.stringify({ version: 1, custom: { keep: "me" }, alias: "old" });
  fs.writeFileSync(configOf(roots[1]), legacy);
  const first = '#projectFiles [data-project-root="true"]';
  const second = `${first} ~ [data-project-root="true"]`;
  let app = await startApp({ projects: roots });
  try {
    await app.ready();
    await waitForTreeFile(app, "one.md");
    // The alias an earlier version kept in the folder is taken over.
    await waitNames(app, "one | two (old)");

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
    await waitNames(app, "one (my notes) | two (old)");
    await giveAlias(app, second, "<b>work</b> żółć");
    await waitNames(app, "one (my notes) | two (<b>work</b> żółć)");
    await waitUntil(() => aliasIn(roots[0]) === "my notes" && aliasIn(roots[1]) === "<b>work</b> żółć", { what: "the aliases kept by TypeNova" });
    assert.deepEqual(kept()[keyOf(roots[1])].custom, { keep: "me" }, "the rest of the taken-over config is kept");
    assert.equal(fs.existsSync(configOf(roots[0])), false, "nothing is written into the folder");
    assert.equal(readText(configOf(roots[1])), legacy, "the old file in the folder is not changed");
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
    await waitUntil(() => aliasIn(roots[0]) === "diary", { what: "the changed alias kept" });

    await openMenu(app, first);
    await app.click('[data-tree-context="root-alias-remove"]');
    await app.waitFor(`document.querySelector('${first} .tree-entry-label').textContent === 'one'`, { what: "the name without the alias" });
    await waitUntil(() => !(keyOf(roots[0]) in kept()), { what: "nothing kept about the folder any more" });
    assert.equal(fs.existsSync(configOf(roots[0])), false);

    // A single folder is a row like the others, with its alias and its menu.
    await app.evaluate(`document.querySelector('${second} .tree-root-remove').click()`);
    await waitNames(app, "one");
    await giveAlias(app, first, "alone");
    await waitNames(app, "one (alone)");
    await waitUntil(() => aliasIn(roots[0]) === "alone", { what: "the alias of a single folder kept" });
    await shot(app, "single");
  } finally { await app.stop(); }
});
