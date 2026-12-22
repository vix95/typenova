// The quick note from its own small window: into the note of today (made when it is not there, changed in its tab when it is open) and as a sticky note; and the tasks of notes that come back and tell when their hour comes.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote, waitUntil } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const two = value => String(value).padStart(2, "0");
const dayOf = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const docText = "document.querySelector('.cm-content').cmTile.view.state.doc.toString()";

/** The small window, as another page of the same debugging port. */
async function quickWindow(app) {
  await app.evaluate(`window.__TAURI_INTERNALS__.invoke('quick_show')`);
  let page;
  for (let i = 0; i < 60 && !page; i++) { page = (await (await fetch(`http://127.0.0.1:${app.port}/json`)).json()).find(item => /quick\.html/.test(item.url)); await app.sleep(150); }
  assert.ok(page, "the window of the quick note");
  const socket = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map();
  await new Promise(resolve => { socket.onopen = resolve; });
  let id = 0;
  socket.onmessage = event => { const message = JSON.parse(event.data); waiting.get(message.id)?.(message.result); waiting.delete(message.id); };
  const send = (method, params) => new Promise(resolve => { waiting.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  for (let i = 0; i < 60 && !await evaluate(`!!document.getElementById('quickSave')?.textContent`); i++) await app.sleep(150);
  return {
    evaluate, close: () => socket.close(),
    async write(target, text) {
      await evaluate(`(() => { document.querySelector('[data-target=${target}]').click(); const t = document.getElementById('quickText'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); })()`);
      if (shots) { const { data } = await send("Page.captureScreenshot", {}); fs.writeFileSync(path.join(shots, `quick-${target}.png`), Buffer.from(data, "base64")); }
      await evaluate(`document.getElementById('quickSave').click()`);
      for (let i = 0; i < 60 && await evaluate(`document.getElementById('quickText').value !== '' && document.getElementById('quickProblem').hidden`); i++) await app.sleep(100);
      return evaluate(`document.getElementById('quickText').value + document.getElementById('quickProblem').textContent`);
    },
  };
}

test("a quick note goes to the note of today or to the sticky notes", { skip }, async () => {
  const folder = writeFiles(workspace("quick"), { "a.md": "# A\n" }), app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    const quick = await quickWindow(app), file = () => ["Journal", "Dziennik"].map(name => path.join(folder, name, `${dayOf(new Date())}.md`)).find(name => fs.existsSync(name));
    assert.equal(await quick.write("daily", "Buy milk\nand bread"), "", "kept and cleared");
    assert.match(fs.readFileSync(file(), "utf8"), /^# .+\n\n- \d\d:\d\d Buy milk\n  and bread\n$/, "the note was made");
    await app.evaluate(`document.getElementById('menuDailyNote').click()`);
    await app.waitFor(`${docText}.includes('Buy milk')`, { what: "the note of today open" });
    assert.equal(await quick.write("daily", "Second"), "");
    await app.waitFor(`${docText}.trimEnd().endsWith('Second')`, { what: "the open note changed" });
    await waitUntil(() => /bread\n- \d\d:\d\d Second\n$/.test(fs.readFileSync(file(), "utf8")), { what: "and saved" });
    // Unsaved words of the person are not saved for them.
    await app.evaluate(`document.querySelector('.cm-content').cmTile.view.dispatch({ changes: { from: 0, insert: 'x' }, userEvent: 'input' })`);
    assert.equal(await quick.write("daily", "Third"), "");
    await app.waitFor(`${docText}.trimEnd().endsWith('Third')`, { what: "the third" });
    await app.sleep(500);
    assert.doesNotMatch(fs.readFileSync(file(), "utf8"), /Third/);
    assert.equal(await quick.write("sticky", "Call Ann"), "");
    await app.click("#appMenuButton");
    await app.waitFor(`window.__TAURI_INTERNALS__ && true`);
    quick.close();
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop({ force: true }); }
});

test("a repeated task writes its next turn, and a task with an hour is told when it comes", { skip }, async () => {
  const now = new Date(), earlier = `${two(now.getHours())}:${two(Math.max(0, now.getMinutes() - 1))}`, next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
  const notices = path.join(workspace("notices"), "told.txt"), folder = writeFiles(workspace("repeat"), { "tasks.md": `# Tasks\n\n- [ ] Water @${dayOf(now)} +1w\n  - detail\n- [ ] Call Ann @${dayOf(now)} ${earlier}\n` });
  process.env.TYPENOVA_E2E_NOTICES = notices;
  const app = await startApp({ projects: [folder] });
  delete process.env.TYPENOVA_E2E_NOTICES;
  try {
    // As when another program is in front.
    await app.evaluate(`document.hasFocus = () => false`);
    await app.ready();
    await waitUntil(() => fs.existsSync(notices) && fs.readFileSync(notices, "utf8").includes("Call Ann"), { what: "the message of the system", timeout: 40000 });
    const told = fs.readFileSync(notices, "utf8");
    assert.match(told, /\|2 /, "two tasks are due today");
    assert.match(told, new RegExp(`\\|${earlier} Call Ann`));
    await openNote(app, "tasks.md", "Tasks");
    await app.click("#modeWrite");
    await app.waitFor(`document.querySelectorAll('.cm-writer-checkbox').length === 2`, { what: "the boxes" });
    if (shots) await app.screenshot(path.join(shots, "repeat.png"));
    await app.evaluate(`document.querySelector('.cm-writer-checkbox').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))`);
    await app.waitFor(`${docText}.includes('[x] Water')`, { what: "the task closed" });
    assert.equal(await app.evaluate(docText), `# Tasks\n\n- [ ] Water @${dayOf(next)} +1w\n- [x] Water @${dayOf(now)} +1w\n  - detail\n- [ ] Call Ann @${dayOf(now)} ${earlier}\n`);
    await app.evaluate(`document.querySelector('.cm-content').focus()`);
    await app.key("z", "KeyZ", 90, 2);
    await app.waitFor(`!${docText}.includes('[x]')`, { what: "one undo takes both back" });
    assert.doesNotMatch(await app.evaluate(docText), new RegExp(dayOf(next)));
    await app.sleep(21000);
    assert.equal(fs.readFileSync(notices, "utf8").match(/Call Ann/g).length, 1, "told once");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop({ force: true }); }
});
