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

test("the map of a huge document covers all of it, and the arrows have their signs in the middle", { skip, timeout: 120000 }, async () => {
  const huge = Array.from({ length: 3600 }, (_, i) => `${i % 140 === 0 ? "#" : i % 20 === 0 ? "##" : "####"} Heading ${i}\n\n${i % 2 ? "```python\n" + "x = compute(1, 2, 3)\n".repeat(18) + "```" : "A sentence of this part of the notebook.\n\n".repeat(10)}\n`).join("\n");
  const folder = writeFiles(workspace("huge-note"), { "huge.md": huge });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 800, deviceScaleFactor: 1, mobile: false });
    await openNote(app, "huge.md", "Heading 0");
    await app.evaluate(`document.getElementById('modeWrite').click()`);
    const names = `[...document.querySelectorAll('#documentMargin .is-written')].map(n => ({ top: n.offsetTop, level: n.dataset.level }))`;
    await app.waitFor(`${names}.some(n => n.top > document.getElementById('documentMargin').clientHeight * .9)`, { what: "names down to the end of the map", timeout: 60000 });
    const tops = (await app.evaluate(names)).map(name => name.top).sort((a, b) => a - b), gaps = tops.slice(1).map((top, i) => top - tops[i]);
    assert.ok(Math.min(...gaps) >= 14 && Math.max(...gaps) < 80, `the names stand apart and evenly (${gaps})`);
    assert.equal((await app.evaluate(names)).filter(name => name.level === "1").length, 26, "every chapter has its name");
    const off = await app.evaluate(`[...document.querySelectorAll('.cm-editor .scroll-arrow')].map(b => { const r = b.getBoundingClientRect(), s = b.firstElementChild.getBoundingClientRect(); return [(s.left + s.right - r.left - r.right) / 2, (s.top + s.bottom - r.top - r.bottom) / 2]; }).flat()`);
    assert.ok(off.length === 4 && off.every(value => Math.abs(value) < 1), `the signs of the arrows are in the middle (${off})`);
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
