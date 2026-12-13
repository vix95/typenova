// Code blocks of the Writer mode with the real mouse: "Copy" and "Run" do their work and leave the block drawn, also in a list and in a quote; and the height of empty lines.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote, waitUntil } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const language = process.platform === "win32" ? "cmd" : "bash";
const NOTE = [
  "# Steps", "", "Intro one.", "", "Intro two.", "",
  "```" + language, "echo top> ran-top.txt", "```", "",
  "1. In a list:", "", "   ```" + language, "   echo listed> ran-list.txt", "", "     echo indented", "   ```", "", "2. Next item", "",
  "Between.", "",
  "> ```", "> echo quoted", "> second", "> ```", "", "end", "",
].join("\n");
const view = `document.querySelector('.cm-content').cmTile.view`;
const TOP = ".cm-writer-code-widget", NESTED = ".cm-writer-code-tools";

/** A press and a release of the real mouse in the middle of an element (a \`click()\` would not show that the editor takes the press away). */
async function mouseClick(app, expression) {
  await app.evaluate(`${expression}.scrollIntoView({ block: 'center' })`);
  await app.sleep(300);
  const at = await app.evaluate(`(() => { const b = ${expression}.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  const mouse = (type, buttons) => app.send("Input.dispatchMouseEvent", { type, ...at, button: type === "mouseMoved" ? "none" : "left", buttons, clickCount: 1 });
  await mouse("mouseMoved", 0); await mouse("mousePressed", 1); await mouse("mouseReleased", 0);
}
const copyOf = (selector, index = 0) => `document.querySelectorAll('${selector}')[${index}].querySelector('.code-copy-button:not(.code-run-button)')`;
const runOf = (selector, index = 0) => `document.querySelectorAll('${selector}')[${index}].querySelector('.code-run-button')`;

async function open(app) {
  await app.ready();
  await openNote(app, "steps.md", "Steps");
  await app.evaluate(`document.getElementById('toggleWriter').click()`);
  await app.evaluate(`(() => { const v = ${view}; v.dispatch({ selection: { anchor: v.state.doc.length } }); })()`);
  await app.waitFor(`document.querySelectorAll('${TOP}').length === 1 && document.querySelectorAll('${NESTED}').length === 2`, { what: "the drawn code blocks" });
}

test("Copy and Run on a code block of the Writer mode work with the mouse, in a list and a quote too", { skip }, async () => {
  const folder = writeFiles(workspace("writer-code"), { "steps.md": NOTE });
  const app = await startApp({ projects: [folder] });
  try {
    await open(app);
    if (process.env.SHOT) await app.screenshot(process.env.SHOT);
    // What is copied is caught instead of read back: the clipboard belongs to the person at the computer.
    await app.evaluate(`(() => { window.__copied = []; navigator.clipboard.writeText = async text => { window.__copied.push(text); }; })()`);
    const caret = await app.evaluate(`${view}.state.selection.main.head`);
    for (const [target, count] of [[copyOf(TOP), 1], [copyOf(NESTED, 0), 2], [copyOf(NESTED, 1), 3]]) {
      await mouseClick(app, target);
      await app.waitFor(`window.__copied.length === ${count}`, { what: `copy ${count}`, timeout: 5000 });
    }
    assert.deepEqual(await app.evaluate(`window.__copied`), ["echo top> ran-top.txt", "echo listed> ran-list.txt\n\n  echo indented", "echo quoted\nsecond"], "the code alone, without fences, quote marks and the indentation of the list");
    assert.equal(await app.evaluate(`${view}.state.selection.main.head`), caret, "the caret stays where it was");
    assert.equal(await app.evaluate(`${view}.state.doc.toString()`), NOTE, "the document is not changed");
    assert.equal(await app.evaluate(`document.querySelectorAll('${NESTED}')[1].querySelector('.code-run-button')`), null, "a block without a shell language cannot be run");

    await mouseClick(app, runOf(TOP));
    await waitUntil(() => fs.existsSync(path.join(folder, "ran-top.txt")), { what: "the command of the top block to run", timeout: 40000 });
    await mouseClick(app, runOf(NESTED));
    await waitUntil(() => fs.existsSync(path.join(folder, "ran-list.txt")), { what: "the command of the block in the list to run", timeout: 40000 });

    // A click on the code itself still opens its Markdown.
    await mouseClick(app, `document.querySelector('${TOP} code')`);
    await app.waitFor(`document.querySelectorAll('${TOP}').length === 0 && document.querySelector('.cm-content').innerText.includes('\`\`\`${language}')`, { what: "the Markdown of the block" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});

test("an empty line of the Writer mode is as high as a line of text, and does not change under the caret", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("writer-gap"), { "steps.md": NOTE })] });
  const heights = `(() => { const v = ${view}; const of = n => v.lineBlockAt(v.state.doc.line(n).from).height; const gap = document.querySelector('.cm-writer-list-gap').getBoundingClientRect().height; return { text: of(3), blank: of(4), item: gap, known: of(18), toolbarRow: document.querySelector('.cm-line:has(.cm-writer-code-tools)').getBoundingClientRect().height }; })()`;
  try {
    await open(app);
    await app.sleep(500);
    const away = await app.evaluate(heights);
    assert.ok(away.toolbarRow < 48, `the buttons of a block in a list take one row (${away.toolbarRow}px)`);
    assert.ok(Math.abs(away.known - away.item) < 1, `the editor knows the height of the gap (${away.known}px, drawn ${away.item}px)`);
    assert.ok(Math.abs(away.blank - away.text) < 1, `an empty line is ${away.blank}px, a line of text ${away.text}px`);
    assert.ok(away.item > away.text * 0.6 && away.item < away.text, `between the items of a list it is lower (${away.item}px)`);
    await app.evaluate(`(() => { const v = ${view}; v.dispatch({ selection: { anchor: v.state.doc.line(4).from } }); })()`);
    await app.sleep(300);
    const under = await app.evaluate(heights);
    assert.ok(Math.abs(under.blank - away.blank) < 1, "the text does not move when the caret enters the empty line");
  } finally { await app.stop({ force: true }); }
});
