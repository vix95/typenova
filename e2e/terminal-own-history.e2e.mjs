// Every terminal goes through its own commands with the arrows up and down, also after a restart of the program; its scroll bar is the one of the editor.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { appData, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const PROMPT_MS = 90000;
/** The text of the terminal in use. */
const ACTIVE = `[...(document.querySelector('#terminalBody .terminal-pane.is-focused')?.querySelectorAll('.xterm-rows > div') ?? [])].map(row => row.innerText.replace(/\\u00a0/g, ' ').trimEnd()).join('\\n').trim()`;
const lastLine = app => app.evaluate(`(${ACTIVE}).split('\\n').at(-1)`);
const prompt = app => app.waitFor(`/[>$#]$/.test(${ACTIVE})`, { timeout: PROMPT_MS, what: "a prompt" });
const focus = app => app.evaluate(`document.querySelector('#terminalBody .terminal-pane.is-focused .xterm-helper-textarea').focus()`);
const up = app => app.key("ArrowUp", "ArrowUp", 38);
async function run(app, word) {
  await focus(app);
  await app.type(`echo ${word}`);
  await app.key("Enter", "Enter", 13);
  await app.waitFor(`new RegExp('^${word}$', 'm').test(${ACTIVE}) && /[>$#]$/.test(${ACTIVE})`, { timeout: PROMPT_MS, what: `the answer to ${word}` });
}
/** What the arrow up brings, pressed this many times; the line is emptied afterwards. */
async function recalled(app, times) {
  await focus(app);
  const lines = [];
  for (let i = 0; i < times; i++) { await up(app); await app.sleep(500); lines.push((await lastLine(app)).replace(/^.*?[>$#] ?/, "")); }
  await app.key("c", "KeyC", 67, 2);
  await app.sleep(500);
  return lines;
}
async function openTerminal(app) {
  await app.sleep(800);
  if (await app.evaluate(`document.getElementById('terminalPanel').hidden`)) await app.key("`", "Backquote", 192, 2);
  await app.waitFor(`document.querySelector('#terminalBody .terminal-pane.is-focused .xterm-helper-textarea')`, { what: "the terminal" });
  await prompt(app);
}
const choose = async (app, index) => { await app.evaluate(`document.querySelectorAll('#terminalTabs .terminal-tab')[${index}].click()`); await app.sleep(400); await prompt(app); };

for (const id of ["powershell", "gitbash"]) test(`the arrows go through the commands of the terminal in use only (${id})`, { skip, timeout: 600000 }, async () => {
  const folder = writeFiles(workspace(`term-own-${id}`), { "note.md": "# T\n" });
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    if (!(await app.invoke("terminal_shells")).shells.some(shell => shell.id === id)) return;
    await app.evaluate(`localStorage.setItem("typenova.terminal.defaultShell", "${id}")`);
    await openTerminal(app);
    await run(app, "first-one"); await run(app, "first-two");
    await app.click("#terminalNew");
    await app.waitFor(`document.querySelectorAll('#terminalTabs .terminal-tab').length === 2`, { what: "a second terminal" });
    await app.sleep(400);
    await prompt(app);
    await run(app, "second-one");
    assert.deepEqual(await recalled(app, 2), ["echo second-one", "echo second-one"], "the second knows its own command and nothing before it");
    await choose(app, 0);
    assert.deepEqual(await recalled(app, 2), ["echo first-two", "echo first-one"], "the first does not know the one of the second");
    await app.sleep(1500);
    await app.stop();

    app = await startApp({ reset: false });
    await app.ready();
    await openTerminal(app);
    await choose(app, 0);
    assert.deepEqual(await recalled(app, 2), ["echo first-two", "echo first-one"], "after a restart too");
    await choose(app, 1);
    assert.deepEqual(await recalled(app, 1), ["echo second-one"]);

    const files = () => fs.readdirSync(path.join(appData(), "terminals")).filter(name => name.startsWith("arrows-")).length;
    assert.equal(files(), 2);
    await app.evaluate(`document.querySelectorAll('#terminalTabs .terminal-tab-close')[1].click()`);
    await app.sleep(800);
    await app.evaluate(`[...document.querySelectorAll('dialog[open] button.danger, dialog[open] button')].find(b => /Zamknij terminal|Close terminal/.test(b.textContent))?.click()`);
    await app.waitFor(`document.querySelectorAll('#terminalTabs .terminal-tab').length === 1`, { what: "the terminal closed" });
    await app.sleep(800);
    assert.equal(files(), 1, "a closed terminal leaves nothing behind");
  } finally { await app.stop(); }
});

test("the scroll bar of the terminal is the one of the editor", { skip, timeout: 300000 }, async () => {
  const folder = writeFiles(workspace("term-bar"), { "note.md": `# T\n${"text\n".repeat(400)}` });
  const app = await startApp({ projects: [folder], viewMode: "source" });
  try {
    await app.ready();
    if (!(await app.invoke("terminal_shells")).shells.some(shell => shell.id === "powershell")) return;
    await app.evaluate(`localStorage.setItem("typenova.terminal.defaultShell", "powershell")`);
    await openNote(app, "note.md", "text");
    await openTerminal(app);
    await run(app, "once");
    const bar = `(() => { const bar = document.querySelector('#terminalBody .scrollbar.vertical'), slider = bar.querySelector('.slider'), s = getComputedStyle(slider), e = getComputedStyle(document.querySelector('.cm-scroller'), '::-webkit-scrollbar-thumb');
      return { shown: getComputedStyle(bar).opacity, width: slider.getBoundingClientRect().width, right: Math.round(bar.getBoundingClientRect().right - slider.getBoundingClientRect().right), look: [s.backgroundColor, s.borderTopWidth, s.borderTopLeftRadius, s.backgroundClip], editor: [e.backgroundColor, e.borderTopWidth, e.borderTopLeftRadius, e.backgroundClip], editorWidth: getComputedStyle(document.querySelector('.cm-scroller'), '::-webkit-scrollbar').width }; })()`;
    assert.equal((await app.evaluate(bar)).shown, "0", "nothing to scroll, no bar");
    await app.evaluate(`document.querySelector('#terminalBody .xterm-helper-textarea').focus()`);
    await app.type("1..80");
    await app.key("Enter", "Enter", 13);
    await app.waitFor(`/^80$/m.test(${ACTIVE})`, { timeout: PROMPT_MS, what: "many lines" });
    await app.sleep(1500);
    const now = await app.evaluate(bar);
    if (process.env.E2E_SHOTS) await app.screenshot(`${process.env.E2E_SHOTS}/terminal-bar.png`);
    assert.equal(now.shown, "1", "the bar stays in view without the pointer");
    assert.deepEqual(now.look, now.editor);
    assert.equal(`${now.width}px`, now.editorWidth);
    assert.equal(now.right, 0);
  } finally { await app.stop(); }
});
