// One click in the project tree only shows a file (a preview tab, its name in italics, replaced by the next one); a double click, an edit or Enter makes it stay. Uses real mouse presses: the count of clicks matters.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { waitForTreeFile } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const NAMES = ["one", "two", "three", "four"];

/** Presses the mouse on the element `expression` gives, `count` times in a row. */
async function mouse(app, expression, count = 1) {
  const at = await app.evaluate(`(() => { const r = (${expression}).getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 }; })()`);
  for (let n = 1; n <= count; n++) for (const type of ["mousePressed", "mouseReleased"]) await app.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: n });
  await app.sleep(500);
}
const treeRow = name => `[...document.querySelectorAll('#projectFiles [data-file-path]')].find(row => row.dataset.filePath.replace(/\\\\/g, '/').endsWith('/${name}.md'))`;
const tabButton = name => `[...document.querySelectorAll('.editor-tab-main')].find(b => b.querySelector('.editor-tab-label').textContent === '${name}.md')`;
const tabs = app => app.evaluate(`[...document.querySelectorAll('#editorTabList .editor-tab')].map(t => { const l = t.querySelector('.editor-tab-label'); return l.textContent.replace('.md', '') + (getComputedStyle(l).fontStyle === 'italic' ? '*' : ''); }).filter(n => !n.startsWith('Untitled'))`);
const textShown = (app, name) => app.waitFor(`document.querySelector('#editor .cm-content').innerText.includes('text of ${name}')`, { what: `the text of ${name}` });

test("one click previews a file, a double click, an edit or Enter keeps it, also after a restart", { skip }, async () => {
  const folder = writeFiles(workspace("preview-tabs"), Object.fromEntries(NAMES.map(name => [`${name}.md`, `# ${name}\n\ntext of ${name}\n`])));
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    for (const name of NAMES) await waitForTreeFile(app, `${name}.md`);

    await mouse(app, treeRow("one"));
    await textShown(app, "one");
    assert.deepEqual(await tabs(app), ["one*"], "one click: a preview, in italics");
    assert.match(await app.evaluate(`${tabButton("one")}.getAttribute('aria-label')`), /podgl|preview/i, "the state is told to screen readers");
    await mouse(app, treeRow("two"));
    await textShown(app, "two");
    assert.deepEqual(await tabs(app), ["two*"], "the next preview takes its place");

    await mouse(app, treeRow("three"), 2);
    await textShown(app, "three");
    assert.deepEqual(await tabs(app), ["three"], "a double click opens it to stay");
    await mouse(app, treeRow("one"));
    await mouse(app, tabButton("one"), 2);
    assert.deepEqual(await tabs(app), ["three", "one"], "a double click on a preview tab keeps it");

    await mouse(app, treeRow("two"));
    assert.deepEqual(await tabs(app), ["three", "one", "two*"]);
    await app.evaluate(`document.querySelector('#editor .cm-content').focus()`);
    await app.type("x");
    await app.sleep(200);
    assert.deepEqual(await tabs(app), ["three", "one", "two"], "an edit keeps it");
    await app.key("z", "KeyZ", 90, 2);

    await app.evaluate(`${treeRow("four")}.focus()`);
    for (const type of ["keyDown", "keyUp"]) await app.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
    await textShown(app, "four");
    assert.deepEqual(await tabs(app), ["three", "one", "two", "four"], "Enter opens it to stay");
    await app.stop();

    app = await startApp({ reset: false });
    await app.ready();
    await app.waitFor(`document.querySelectorAll('#editorTabList .editor-tab').length >= 3`, { what: "the restored tabs" });
    for (const name of NAMES) await waitForTreeFile(app, `${name}.md`);
    await app.evaluate(`${tabButton("four")}.parentElement.querySelector('[data-close-tab]').click()`);
    await app.sleep(300);
    await mouse(app, treeRow("four"));
    assert.ok((await tabs(app)).includes("four*"));
    await app.sleep(1000);
    await app.stop();
    app = await startApp({ reset: false });
    await app.ready();
    await app.waitFor(`document.querySelectorAll('#editorTabList .editor-tab').length >= 3`, { what: "the restored tabs" });
    assert.ok((await tabs(app)).includes("four*"), "a preview comes back as a preview");
  } finally { await app.stop(); }
});

test("of several files clicked quickly the last one is shown, in one preview tab", { skip }, async () => {
  const folder = writeFiles(workspace("preview-quick"), Object.fromEntries(NAMES.map((name, index) => [`${name}.md`, `# ${name}\n\ntext of ${name}\n${"filler line\n".repeat(index === 0 ? 60000 : 1)}`])));
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    for (const name of NAMES) await waitForTreeFile(app, `${name}.md`);
    await app.evaluate(`for (const row of [${NAMES.map(treeRow).join(", ")}]) row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))`);
    await textShown(app, "four");
    await app.sleep(1500);
    assert.deepEqual(await tabs(app), ["four*"]);
  } finally { await app.stop(); }
});
