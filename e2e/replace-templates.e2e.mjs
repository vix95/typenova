// Three tools for a folder of notes: find and replace in the project (a preview first, files left out, one Undo), templates of new notes, and footnotes.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const fill = (app, selector, value) => app.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const tick = (app, selector) => app.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const docText = app => app.evaluate(`document.querySelector('.cm-content').cmTile.view.state.doc.toString()`);

test("find and replace in the project shows every place first, leaves files out and can be undone", { skip }, async () => {
  const folder = writeFiles(workspace("replace"), { "open.md": "# Open\n\nA cat and a Cat.\n", "closed.md": "\ufeffThe cat\r\nsat, concat\r\n", "left.md": "cat\n", "code.ts": "const cat = 1;\n" });
  const read = name => fs.readFileSync(path.join(folder, name), "utf8");
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "open.md", "Open");
    await app.click("#replaceInProject");
    await app.waitFor(`document.querySelector('.replace-dialog')?.open`, { what: "the window" });
    await fill(app, ".replace-dialog [name=find]", "cat");
    await fill(app, ".replace-dialog [name=replace]", "dog");
    await app.waitFor(`document.querySelectorAll('.replace-place').length === 5`, { what: "the places of the notes" });
    await tick(app, ".replace-dialog [name=wholeWord]");
    await app.waitFor(`document.querySelectorAll('.replace-place').length === 4`, { what: "whole words only" });
    await tick(app, ".replace-dialog [name=others]");
    await app.waitFor(`document.querySelectorAll('.replace-place').length === 5`, { what: "the other text files too" });
    assert.equal(read("closed.md"), "\ufeffThe cat\r\nsat, concat\r\n", "nothing changes before the button");
    await app.evaluate(`[...document.querySelectorAll('.replace-file')].find(f => f.textContent.includes('left.md')).querySelector('input').click()`);
    if (shots) await app.screenshot(path.join(shots, "replace.png"));
    await tick(app, ".replace-dialog button.primary");
    await app.waitFor(`!document.querySelector('.replace-dialog')`, { what: "the end" });
    assert.equal(read("closed.md"), "\ufeffThe dog\r\nsat, concat\r\n", "the kind of the file stays");
    assert.equal(read("code.ts"), "const dog = 1;\n");
    assert.equal(read("left.md"), "cat\n");
    assert.equal(await docText(app), "# Open\n\nA dog and a dog.\n");
    assert.match(read("open.md"), /A cat/, "an open document is saved by the person");
    await app.click(".app-toast-action");
    await app.waitFor(`document.querySelector('.cm-content').cmTile.view.state.doc.toString().includes('A cat and a Cat.')`, { what: "the open document back" });
    for (let i = 0; i < 40 && !read("code.ts").includes("cat"); i++) await app.sleep(100);
    assert.equal(read("closed.md"), "\ufeffThe cat\r\nsat, concat\r\n");
    assert.equal(read("code.ts"), "const cat = 1;\n");

    // A pattern with a mistake is told, and nothing can be replaced.
    await app.click("#replaceInProject");
    await fill(app, ".replace-dialog [name=find]", "(");
    await tick(app, ".replace-dialog [name=regex]");
    await app.waitFor(`document.querySelector('.replace-summary.is-problem')?.textContent.length > 5`, { what: "the mistake" });
    assert.equal(await app.evaluate(`document.querySelector('.replace-dialog button.primary').disabled`), true);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop({ force: true }); }
});

test("a new note begins with a template, and a folder remembers its own", { skip }, async () => {
  const folder = writeFiles(workspace("templates"), { "a.md": "# A\n", "work/b.md": "b\n", "Templates/Meeting.md": "# {title}\n\n{date}, {folder}\n\n- {cursor}\n\n## End\n", "Szablony/Meeting.md": "# {title}\n\n{date}, {folder}\n\n- {cursor}\n\n## End\n" });
  const app = await startApp({ projects: [folder] });
  const openDialog = async () => {
    await app.evaluate(`(() => { const row = [...document.querySelectorAll('[data-file-path]')].find(x => /[\\\\/]work$/.test(x.dataset.filePath)); row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 200 })); return true; })()`);
    await app.evaluate(`[...document.querySelectorAll('#treeContextMenu button')].find(b => /Nowy plik|New file/.test(b.textContent)).click()`);
    await app.waitFor(`document.getElementById('newProjectFileDialog').open && !document.getElementById('newProjectFileTemplates').hidden`, { what: "the choice of a template" });
  };
  try {
    await app.ready();
    await app.waitFor(`[...document.querySelectorAll('[data-file-path]')].some(x => /[\\\\/]work$/.test(x.dataset.filePath))`, { what: "the tree" });
    await openDialog();
    await fill(app, "#newProjectFileName", "data.txt");
    assert.equal(await app.evaluate(`document.getElementById('newProjectFileTemplates').hidden`), true, "only for notes");
    await fill(app, "#newProjectFileName", "Budget.md");
    await app.evaluate(`(() => { const s = document.getElementById('newProjectFileTemplate'); s.value = 'Meeting.md'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await tick(app, "#newProjectFileTemplateAlways");
    await app.sleep(200);
    if (shots) await app.screenshot(path.join(shots, "template.png"));
    await tick(app, "#newProjectFileCreate");
    await app.waitFor(`document.querySelector('.cm-content').cmTile.view.state.doc.toString().startsWith('# Budget')`, { what: "the note" });
    const text = await docText(app);
    assert.match(text, /^# Budget\n\n\d{4}-\d\d-\d\d, work\n\n- \n\n## End\n$/);
    assert.equal(await app.evaluate(`document.querySelector('.cm-content').cmTile.view.state.selection.main.head`), text.indexOf("- ") + 2, "the caret is where the template says");
    assert.equal(fs.readFileSync(path.join(folder, "work", "Budget.md"), "utf8"), text);
    await openDialog();
    assert.deepEqual(await app.evaluate(`[document.getElementById('newProjectFileTemplate').value, document.getElementById('newProjectFileTemplateAlways').checked]`), ["Meeting.md", true]);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop({ force: true }); }
});

test("footnotes are numbered through the whole note, and lead there and back", { skip }, async () => {
  const long = Array.from({ length: 120 }, (_, i) => `Paragraph ${i}.`).join("\n\n");
  const folder = writeFiles(workspace("footnotes"), { "notes.md": `# Notes\n\nFirst[^b] and second[^a].\n\n${long}\n\n[^a]: Note of *a*\n[^b]: Note of b\n` });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "notes.md", "Notes");
    await app.waitFor(`[...document.querySelectorAll('#preview .footnote-ref a')].map(a => a.textContent + a.dataset.tooltip).join() === '1Note of b,2Note of a'`, { what: "the numbers" });
    if (shots) await app.screenshot(path.join(shots, "footnote.png"));
    await tick(app, "#preview .footnote-ref a[data-footnote=a]");
    await app.waitFor(`(() => { const s = document.querySelector('#preview .footnotes')?.getBoundingClientRect(); return s && s.top < innerHeight && s.bottom > 0; })()`, { what: "the notes in view" });
    if (shots) await app.screenshot(path.join(shots, "footnotes.png"));
    await tick(app, "#preview .footnote-back[data-footnote-back=a]");
    await app.waitFor(`(() => { const s = document.querySelector('#preview .footnote-ref')?.getBoundingClientRect(); return s && s.top < innerHeight && s.bottom > 0; })()`, { what: "the text again" });
    // A new footnote before the others moves their numbers, also in blocks that did not change.
    await app.evaluate(`document.querySelector('.cm-content').cmTile.view.dispatch({ changes: { from: 9, insert: 'New[^c].\\n\\n[^c]: Third\\n\\n' } })`);
    await app.waitFor(`[...document.querySelectorAll('#preview .footnote-ref a')].map(a => a.textContent).join() === '1,2,3'`, { what: "new numbers" });
    await app.click("#modeWrite");
    await app.waitFor(`document.querySelectorAll('.cm-writer-footnote').length >= 2`, { what: "raised names in the Write mode" });
    if (shots) await app.screenshot(path.join(shots, "footnote-write.png"));
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop({ force: true }); }
});

test("the tags of the notes are listed, narrowed by properties, and renamed everywhere", { skip }, async () => {
  const folder = writeFiles(workspace("tags"), { "open.md": "---\ntags: [work, plan]\nstatus: open\n---\n\n# Open\n\n#work today\n", "closed.md": "---\ntags: work\nstatus: done\n---\n\n#work/urgent\n", "other.md": "# Other\n\n#home\n" });
  const read = name => fs.readFileSync(path.join(folder, name), "utf8");
  const app = await startApp({ projects: [folder] });
  const press = (selector, text) => app.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(b => b.querySelector('span').textContent === ${JSON.stringify(text)}).click()`);
  try {
    await app.ready();
    await openNote(app, "open.md", "Open");
    await app.waitFor(`!!document.querySelector('#preview .front-matter button[data-tag=work]')`, { what: "the tag in the preview" });
    await tick(app, "#preview .front-matter button[data-tag=work]");
    await app.waitFor(`document.querySelectorAll('.tags-note').length === 2`, { what: "the notes with the tag" });
    await press(".tags-fact", "done");
    await app.waitFor(`document.querySelectorAll('.tags-note').length === 1`, { what: "one note with both" });
    await press(".tags-fact", "done");
    if (shots) await app.screenshot(path.join(shots, "tags.png"));
    await app.click(".tags-main-head .plain-button");
    await app.waitFor(`!!document.querySelector('.name-dialog input')`, { what: "the new name" });
    await fill(app, ".name-dialog input", "job");
    await app.evaluate(`document.querySelector('.name-dialog form')?.requestSubmit ? document.querySelector('.name-dialog form').requestSubmit() : document.querySelector('.name-dialog button.primary').click()`);
    await app.waitFor(`document.getElementById('appPromptConfirm')?.offsetParent`, { what: "the question" });
    await app.click("#appPromptConfirm");
    await app.waitFor(`!document.querySelector('.tags-dialog')`, { what: "the end" });
    assert.equal(read("closed.md"), "---\ntags: job\nstatus: done\n---\n\n#job/urgent\n");
    assert.match(await docText(app), /tags: \[job, plan\][\s\S]*#job today/);
    await app.click(".app-toast-action");
    for (let i = 0; i < 40 && !read("closed.md").includes("tags: work"); i++) await app.sleep(100);
    assert.match(read("closed.md"), /tags: work[\s\S]*#work\/urgent/);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop({ force: true }); }
});
