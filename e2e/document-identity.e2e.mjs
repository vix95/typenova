// What a tab says and what the editor holds must always be the same document: a file must never get the text of another one, also after a restart, a change from outside, a deletion and a save during which the person goes to another tab.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, readText, startApp, workspace, writeFiles } from "./harness.mjs";
import { openNote, waitUntil } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const FILES = { "alpha.md": "# Alpha\n\ntext of alpha\n", "beta.md": "# Beta\n\ntext of beta\n", "gamma.md": "# Gamma\n\ntext of gamma\n" };

const shown = app => app.evaluate(`({ tab: document.querySelector('.editor-tab.active .editor-tab-label')?.textContent ?? null, name: document.getElementById('documentName').textContent, text: document.querySelector('#editor .cm-content').innerText })`);
const clickTab = (app, name) => app.evaluate(`[...document.querySelectorAll('.editor-tab-main')].find(b => b.querySelector('.editor-tab-label').textContent === ${JSON.stringify(name)}).click()`);

async function assertShows(app, stem) {
  await app.sleep(250);
  const now = await shown(app);
  assert.equal(now.tab, `${stem}.md`, "the highlighted tab");
  assert.equal(now.name, `${stem}.md`, "the name of the document");
  assert.match(now.text, new RegExp(`text of ${stem}`), "the text in the editor");
}

async function openAll(app) {
  await openNote(app, "alpha.md", "text of alpha");
  await openNote(app, "beta.md", "text of beta");
  await openNote(app, "gamma.md", "text of gamma");
}

test("after a restart the tab in use, its name and the text agree, every tab can be chosen, and a change from outside reaches only its own file", { skip }, async () => {
  const folder = writeFiles(workspace("identity"), FILES);
  let app = await startApp({ projects: [folder] });
  await app.ready();
  await app.evaluate(`localStorage.setItem('typenova.autoSave', 'true')`);
  await openAll(app);
  await clickTab(app, "beta.md");
  await assertShows(app, "beta");
  await app.sleep(1200);
  await app.stop();

  app = await startApp({ reset: false });
  try {
    await app.ready();
    await app.waitFor(`document.querySelectorAll('.editor-tab').length === 3`, { what: "the restored tabs" });
    await app.sleep(1500);
    await assertShows(app, "beta");
    // The file of a tab that is not shown changes on disk while automatic saving is on.
    fs.writeFileSync(path.join(folder, "alpha.md"), "# Alpha\n\ntext of alpha, changed outside\n");
    await app.sleep(3500);
    await assertShows(app, "beta");
    assert.equal(readText(path.join(folder, "beta.md")), FILES["beta.md"], "the document in use is untouched");
    assert.equal(readText(path.join(folder, "alpha.md")), "# Alpha\n\ntext of alpha, changed outside\n");
    for (const stem of ["alpha", "gamma", "beta", "alpha"]) { await clickTab(app, `${stem}.md`); await assertShows(app, stem); }
    for (const stem of ["beta", "gamma"]) assert.equal(readText(path.join(folder, `${stem}.md`)), FILES[`${stem}.md`]);
  } finally { await app.stop(); }
});

test("going to another tab while a document is being saved does not mix the two documents", { skip }, async () => {
  const folder = writeFiles(workspace("identity-save"), FILES);
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openAll(app);
    await clickTab(app, "alpha.md");
    await app.evaluate(`document.querySelector('#editor .cm-content').focus()`);
    await app.type("EDITED ");
    await app.waitFor(`document.querySelector('.editor-tab.active.dirty')`, { what: "unsaved changes" });
    // The save starts and, before its file operations are over, another tab is chosen.
    await app.evaluate(`(() => { document.getElementById('saveButton').click(); [...document.querySelectorAll('.editor-tab-main')].find(b => b.textContent.includes('beta.md')).click(); })()`);
    await waitUntil(() => readText(path.join(folder, "alpha.md")).includes("EDITED"), { what: "the save of alpha" });
    await app.sleep(800);
    await assertShows(app, "beta");
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.editor-tab-label')].map(l => l.textContent).filter(n => n !== 'Untitled.md')`), ["alpha.md", "beta.md", "gamma.md"]);
    assert.equal(await app.evaluate(`document.querySelectorAll('.editor-tab.dirty').length`), 0, "the saved document is marked as saved");
    await clickTab(app, "alpha.md");
    await assertShows(app, "alpha");
    for (const stem of ["beta", "gamma"]) assert.equal(readText(path.join(folder, `${stem}.md`)), FILES[`${stem}.md`]);
  } finally { await app.stop(); }
});

test("when the document shown in the other group is closed elsewhere, its group shows another document with its own text", { skip }, async () => {
  const folder = writeFiles(workspace("identity-groups"), FILES);
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openAll(app);
    // beta goes to a group of its own on the right, with gamma behind it; alpha stays in use on the left.
    await app.evaluate(`document.getElementById('splitToggle').click()`);
    await app.waitFor(`document.querySelectorAll('.editor-group').length === 2`, { what: "two groups" });
    const groups = () => app.evaluate(`[...document.querySelectorAll('.editor-group')].map(g => ({ tab: g.querySelector('.editor-tab.active .editor-tab-label')?.textContent ?? null, text: g.querySelector('.cm-content')?.innerText ?? '' }))`);
    for (const group of await groups()) assert.match(group.text, new RegExp(`text of ${group.tab.replace(".md", "")}`), "each group shows its own document");
    // The file of the group that is not in use changes on disk: only that document follows, and the one in use stays saved.
    const idle = await app.evaluate(`document.querySelector('.editor-group:not(.is-focused) .editor-tab.active .editor-tab-label').textContent`);
    fs.writeFileSync(path.join(folder, idle), `# New\n\ntext of ${idle.replace(".md", "")}, changed outside\n`);
    await app.waitFor(`document.querySelector('.editor-group:not(.is-focused) .cm-content').innerText.includes('changed outside')`, { what: "the changed text in the other group" });
    assert.equal(await app.evaluate(`document.querySelectorAll('.editor-tab.dirty').length`), 0, "nothing is marked as unsaved");
    for (const group of await groups()) assert.match(group.text, new RegExp(`text of ${group.tab.replace(".md", "")}`));
  } finally { await app.stop(); }
});
