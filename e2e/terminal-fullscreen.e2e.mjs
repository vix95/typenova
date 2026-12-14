// The terminals on the full screen (one, two, three, four in two rows of two), the size the shell is told, and letters that fit a narrow terminal.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const PROMPT_MS = 90000;
/** Every screen: where it is, its text, and how far the drawn text of a line and the room for it reach. */
const PANES = `[...document.querySelectorAll('#terminalBody .terminal-pane')].map(pane => {
  const box = pane.getBoundingClientRect(), screen = pane.querySelector('.xterm-screen')?.getBoundingClientRect();
  const rows = [...pane.querySelectorAll('.xterm-rows > div')];
  return { id: pane.dataset.id, x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height), focused: pane.contains(document.activeElement),
    font: parseFloat(getComputedStyle(pane.querySelector('.xterm-rows')).fontSize), rows: rows.length, room: screen?.right ?? 0, host: pane.querySelector('.terminal-host').getBoundingClientRect().right,
    drawn: Math.max(0, ...rows.flatMap(row => [...row.children].map(part => part.getBoundingClientRect().right))),
    text: rows.map(row => row.innerText.replace(/\\u00a0/g, ' ').trimEnd()).join('\\n').trim() };
})`;
const ACTIVE = `(${PANES}).find(pane => pane.focused)`;

const size = async (app, width, height) => { await app.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }); await app.sleep(500); };
const prompt = app => app.waitFor(`/[>$#]$/.test((${ACTIVE})?.text ?? '')`, { timeout: PROMPT_MS, what: "a prompt in the terminal in use" });
const f11 = async app => { await app.key("F11", "F11", 122); await app.sleep(700); };
async function run(app, command, done) {
  await app.type(command);
  await app.key("Enter", "Enter", 13);
  await app.waitFor(`${done}.test((${ACTIVE})?.text ?? '')`, { timeout: PROMPT_MS, what: `the output of ${command}` });
}
const shots = async (app, name) => { if (process.env.E2E_SHOTS) await app.screenshot(`${process.env.E2E_SHOTS}/terminal-${name}.png`); };

/** Nothing is drawn beyond the room there is, and the text of the screens is there. */
function assertFits(panes, what) {
  for (const pane of panes) {
    assert.ok(pane.text, `${what}: a terminal is not empty`);
    assert.ok(pane.room <= pane.host + 1, `${what}: the screen (${pane.room}) is within its box (${pane.host})`);
    assert.ok(pane.drawn <= pane.room + 2, `${what}: the text (${pane.drawn}) is within the screen (${pane.room})`);
  }
}

test("terminals fill the window in a grid, the shell knows the size, and everything is back in the panel afterwards", { skip, timeout: 900000 }, async () => {
  const folder = writeFiles(workspace("term-full"), { "note.md": "# T\n", "a-folder-with-a-long-name/x.md": "x\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    const shells = (await app.invoke("terminal_shells")).shells;
    if (!shells.some(shell => shell.id === "powershell")) return;
    await app.evaluate(`localStorage.setItem("typenova.terminal.defaultShell", "powershell")`);
    await size(app, 1400, 900);
    await app.key("`", "Backquote", 192, 2);
    await prompt(app);
    const panel = (await app.evaluate(PANES))[0];

    await f11(app);
    let panes = await app.evaluate(PANES);
    assert.equal(panes.length, 1);
    assert.ok(panes[0].w > 1350 && panes[0].h > 750 && panes[0].y >= 44, `one terminal fills the window under its bar (${JSON.stringify(panes[0])})`);
    assert.ok(panes[0].rows > panel.rows * 2, "and has many more lines");
    assert.ok(panes[0].focused, "the keyboard is in it");
    assert.equal(await app.evaluate(`document.getElementById('terminalGrid').hidden`), true, "with one terminal there is nothing to put side by side");
    await run(app, "'cols=' + $Host.UI.RawUI.WindowSize.Width + ' rows=' + $Host.UI.RawUI.WindowSize.Height", "/cols=\\d+ rows=\\d+\\n/");
    const told = (await app.evaluate(ACTIVE)).text.match(/cols=(\d+) rows=(\d+)\n/);
    assert.equal(Number(told[2]), panes[0].rows, "the shell knows the new height");
    await shots(app, "full-1");

    for (const count of [2, 3, 4]) {
      await app.click("#terminalNew");
      await app.waitFor(`(${PANES}).length === ${count}`, { what: `${count} terminals` });
      await prompt(app);
      await run(app, "ls", "/note\\.md/");
      await app.sleep(400);
      panes = await app.evaluate(PANES);
      assertFits(panes, `${count} terminals`);
      const [a, b, c, d] = panes;
      if (count < 4) assert.ok(panes.every((pane, i) => pane.y === a.y && (i === 0 || pane.x > panes[i - 1].x) && Math.abs(pane.w - a.w) < 3), `${count} stand side by side (${JSON.stringify(panes.map(({ x, y, w, h }) => [x, y, w, h]))})`);
      else assert.ok(a.y === b.y && c.y === d.y && c.y > a.y + a.h - 1 && a.x === c.x && b.x === d.x && Math.abs(a.h - d.h) < 3, "four stand in two rows of two");
      assert.match(panes.find(pane => pane.focused).text, /a-folder-with-a-long-name/, "the names are shown");
      await shots(app, `full-${count}`);
    }
    await app.evaluate(`document.documentElement.dataset.contrast = 'high'`);
    await app.sleep(400);
    await shots(app, "full-4-contrast");
    assert.deepEqual((await app.evaluate(PANES)).map(({ x, y }) => [x, y]), panes.map(({ x, y }) => [x, y]), "high contrast keeps the grid in its place");
    await app.evaluate(`delete document.documentElement.dataset.contrast`);

    const second = panes[1].id;
    await app.evaluate(`document.querySelector('.terminal-pane[data-id="${second}"] .terminal-pane-enlarge').click()`);
    await app.waitFor(`(${PANES}).length === 1 && (${PANES})[0].id === '${second}'`, { what: "only the chosen terminal" });
    assert.equal(await app.evaluate(`document.getElementById('terminalGrid').getAttribute('aria-pressed')`), "false");
    await app.click("#terminalGrid");
    await app.waitFor(`(${PANES}).length === 4`, { what: "the grid again" });
    assert.deepEqual((await app.evaluate(PANES)).map(pane => pane.id), panes.map(pane => pane.id), "every terminal is in its place");
    assert.equal(await app.evaluate(`document.getElementById('terminalGrid').getAttribute('aria-pressed')`), "true");

    await f11(app);
    panes = await app.evaluate(PANES);
    assert.equal(panes.length, 1, "the panel has its own arrangement again");
    assert.ok(panes[0].focused && panes[0].id === second, "with the terminal in use and the keyboard in it");
    assertFits(panes, "back in the panel");
    assert.equal(await app.evaluate(`document.querySelectorAll('#app [inert]').length`), 0, "the window can be used again");

    await f11(app);
    await app.click("#modeSource");
    await app.waitFor(`!document.body.classList.contains('terminal-fullscreen')`, { what: "a click on the way of working shows the document" });
    assert.deepEqual(app.problems, []);
  } finally { await app.stop(); }
});

test("a narrow terminal gets smaller letters, so that a list of files shows the names; the setting turns it off", { skip, timeout: 400000 }, async () => {
  const folder = writeFiles(workspace("term-narrow"), { "note.md": "# T\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    if (!(await app.invoke("terminal_shells")).shells.some(shell => shell.id === "powershell")) return;
    await app.evaluate(`localStorage.setItem("typenova.terminal.defaultShell", "powershell")`);
    await size(app, 1100, 800);
    await app.key("`", "Backquote", 192, 2);
    await prompt(app);
    await app.key("%", "Digit5", 53, 10);
    await app.waitFor(`(${PANES}).length === 2`, { what: "two terminals" });
    await prompt(app);
    await run(app, "ls", "/Mode[\\s\\S]*>$/");
    await app.sleep(400);
    const panes = await app.evaluate(PANES);
    await shots(app, "narrow");
    assertFits(panes, "narrow");
    assert.match(panes[1].text, /Length Name/, "the column of the names is there");
    assert.match(panes[1].text, /note\.md/);
    assert.ok(panes.every(pane => pane.font === 10), `the letters are smaller (${panes.map(pane => pane.font)})`);
    await app.evaluate(`document.getElementById('terminalFitToggle').click()`);
    await app.waitFor(`(${PANES}).every(pane => pane.font === 13)`, { what: "the chosen size of the letters" });
    await app.sleep(400);
    assertFits(await app.evaluate(PANES), "with the chosen size");
    assert.deepEqual(app.problems, []);
  } finally { await app.stop(); }
});
