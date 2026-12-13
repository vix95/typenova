// What stands beside the text and never on it, in the real program: the scroll arrows, the header of a block of code, the map of the document; and the columns of the start page with a long folder name.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const LONG_LINE = `model = load("${"x".repeat(300)}")`;
const NOTE = `# Plan\n\n\`\`\`python\n${LONG_LINE}\nprint(model)\n\`\`\`\n\n\`\`\`\nplain\n\`\`\`\n\n${Array.from({ length: 12 }, (_, i) => `## Part ${i + 1}\n\n${"A longer paragraph of this part. ".repeat(12)}`).join("\n\n")}\n`;

const code = (app, root) => app.evaluate(`[...document.querySelectorAll(${JSON.stringify(`${root} pre.has-code-copy`)})].map(pre => {
  pre.scrollLeft = 120;
  const box = pre.getBoundingClientRect(), bar = pre.querySelector('.code-block-toolbar').getBoundingClientRect(), text = pre.querySelector('code').getBoundingClientRect(), copy = [...pre.querySelectorAll('.code-copy-button')].at(-1).getBoundingClientRect();
  return { language: pre.querySelector('.code-language-pill').textContent, above: bar.bottom <= text.top, whole: copy.left > box.left && copy.right <= box.right, stays: Math.abs(bar.left - box.left - pre.clientLeft) < 1 };
})`);

test("the arrows, the header of code and the map of the document stand beside the text", { skip }, async () => {
  const folder = writeFiles(workspace("clear-text"), { "plan.md": NOTE, "script.py": "print(1)\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 800, deviceScaleFactor: 1, mobile: false });
    await openNote(app, "plan.md", "Plan");
    await app.evaluate(`document.getElementById('modeWrite').click()`);
    await app.waitFor(`document.querySelectorAll('.cm-writer-code-widget .code-block-toolbar').length === 2`, { what: "the blocks of code" });
    const expected = ["Python", "Code"].map(language => ({ language, above: true, whole: true, stays: true }));
    assert.deepEqual(await code(app, ".cm-writer-code-widget"), expected);

    await app.waitFor(`document.querySelectorAll('#documentMargin .is-written').length > 8`, { what: "the names on the map" });
    const beside = await app.evaluate(`(() => { const r = s => document.querySelector(s).getBoundingClientRect(), text = r('.cm-scroller'), map = r('#documentMargin'), arrows = r('.cm-editor > .scroll-arrows'); return [arrows.left >= text.right, arrows.top >= map.bottom, map.left >= text.right]; })()`);
    assert.deepEqual(beside, [true, true, true]);
    const name = await app.evaluate(`(() => { const r = [...document.querySelectorAll('#documentMargin .is-written')].find(n => n.textContent === 'Part 9').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 7 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await app.send("Input.dispatchMouseEvent", { type, ...name, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
    await app.waitFor(`document.querySelector('#documentMargin .is-here')?.textContent === 'Part 9' && document.querySelector('.cm-scroller').scrollTop > 200`, { what: "the place that was pressed on the map" });

    await app.evaluate(`document.getElementById('modeSplit').click()`);
    await app.waitFor(`document.querySelectorAll('#preview pre .code-block-toolbar').length === 2`, { what: "the preview" });
    assert.deepEqual(await code(app, "#preview"), expected);
    await app.waitFor(`!document.querySelector('#documentMargin').classList.contains('is-wide')`, { what: "the thin strip in a narrow pane" });

    const rows = await app.evaluate(`[...document.querySelectorAll('#projectFiles .tree-entry')].map(r => [r.innerText.trim(), [...r.querySelector('.tree-entry-icon').classList].at(-1)])`);
    assert.deepEqual(rows.slice(1), [["plan.md", "kind-note"], ["script.py", "kind-code"]]);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});

test("a long folder name does not widen its column of the start page", { skip }, async () => {
  const deep = `${"a very long name of a folder ".repeat(3).trim()}/${"and one more in it ".repeat(3).trim()}`;
  const folder = writeFiles(workspace("long-folder"), { [`${deep}/note.md`]: "# Note\n" });
  const app = await startApp({ projects: [folder], args: [`${folder}/${deep}/note.md`] });
  try {
    await app.ready();
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('Note')`, { what: "the note" });
    // A note counts as used after three seconds in front.
    await app.sleep(3800);
    await app.evaluate(`document.getElementById('sidebarStartTab').click()`);
    await app.waitFor(`document.querySelector('.start-notes .start-row') && !document.querySelector('#startPage .skeleton')`, { what: "the notes used most" });
    const [left, right, row] = await app.evaluate(`[...document.querySelectorAll('.start-column'), document.querySelector('.start-notes .start-row')].map(n => { const r = n.getBoundingClientRect(); return [r.left, r.right]; })`);
    assert.ok(row[1] <= right[0] && left[1] <= right[0], `the left column ends (${row[1]}) before the right one starts (${right[0]})`);
  } finally { await app.stop({ force: true }); }
});
