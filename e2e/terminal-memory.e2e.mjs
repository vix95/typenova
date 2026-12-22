// What a terminal remembers over a restart of the program: its screen, its folder, the command that was running and the history of commands.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const SCREEN = `[...document.querySelectorAll('#terminalBody .xterm-rows')].map(r => r.innerText.replace(/\\u00a0/g, ' ')).join('\\n')`;

async function readyPrompt(app, what) {
  let last = "", steady = 0;
  for (let i = 0; i < 160 && steady < 4; i++) {
    await app.sleep(250);
    const now = (await app.evaluate(SCREEN)).trim();
    steady = now && now === last && /[>$#]\s*$/.test(now) ? steady + 1 : 0;
    last = now;
  }
  assert.ok(steady >= 4, `${what}: the shell shows a steady prompt (screen: ${JSON.stringify(last.slice(-300))})`);
  return last;
}

async function run(app, command) {
  await app.evaluate(`document.querySelector('#terminalBody .xterm-helper-textarea').focus()`);
  await app.type(command);
  await app.key("Enter", "Enter", 13);
}

async function openTerminal(app) {
  await app.waitFor(`document.getElementById('terminalPanel')`, { what: "the panel" });
  await app.sleep(800);
  if (await app.evaluate(`document.getElementById('terminalPanel').hidden`)) await app.key("`", "Backquote", 192, 2);
  await app.waitFor(`document.querySelector('#terminalBody .xterm-helper-textarea')`, { what: "the screen of the shell" });
}

test("after a restart a terminal shows its screen, is in its last folder, offers the interrupted command and keeps the history", { skip, timeout: 240000 }, async () => {
  const folder = writeFiles(workspace("term-memory"), { "note.md": "# T\n", "inner/deep/x.md": "x\n" });
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openTerminal(app);
    await readyPrompt(app, "first start");
    await run(app, "cd inner/deep");
    await readyPrompt(app, "after cd");
    await run(app, "echo kept-on-the-screen");
    await readyPrompt(app, "after echo");
    await run(app, "ping -n 600 127.0.0.1");
    await app.waitFor(`/127\\.0\\.0\\.1[\\s\\S]*(TTL|ttl)/.test(${SCREEN})`, { timeout: 15000, what: "the running command" });
    await app.sleep(2500);
    await app.stop();

    app = await startApp({ reset: false });
    await app.ready();
    await openTerminal(app);
    const screen = await readyPrompt(app, "after the restart");
    assert.match(screen, /kept-on-the-screen/, "the old screen is drawn");
    assert.match(screen, /(Przywrócono|Restored)/, "and told from the new one");
    assert.match(screen.split("\n").filter(line => line.trim()).at(-1), /inner[\\/]deep/, "the shell starts in the last folder");
    await app.waitFor(`document.querySelector('#terminalBody .terminal-resume') && !document.querySelector('#terminalBody .terminal-resume').hidden`, { what: "the offer" });
    assert.equal(await app.evaluate(`document.querySelector('.terminal-resume-command').textContent`), "ping -n 600 127.0.0.1");
    if (process.env.E2E_SHOTS) await app.screenshot(`${process.env.E2E_SHOTS}/terminal-restored.png`);

    await app.evaluate(`document.getElementById('terminalHistory').click()`);
    await app.waitFor(`document.querySelectorAll('.terminal-history-row').length >= 3`, { what: "the history" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.terminal-history-command')].map(c => c.textContent)`), ["ping -n 600 127.0.0.1", "echo kept-on-the-screen", "cd inner/deep"]);
    if (process.env.E2E_SHOTS) await app.screenshot(`${process.env.E2E_SHOTS}/terminal-history.png`);
    await app.type("kept");
    assert.equal(await app.evaluate(`document.querySelectorAll('.terminal-history-row').length`), 1);
    await app.evaluate(`document.querySelector('.terminal-history-main').click()`);
    await app.waitFor(`/echo kept-on-the-screen\\s*$/.test(${SCREEN}.trim())`, { what: "the command typed, not run" });
    await app.key("c", "KeyC", 67, 2);
    await app.sleep(500);

    await app.evaluate(`document.querySelector('.terminal-resume-run').click()`);
    await app.waitFor(`document.querySelector('#terminalBody .terminal-resume').hidden`, { what: "the offer gone" });
    await app.waitFor(`(${SCREEN}.split(/Przywrócono|Restored/).pop().match(/ttl/gi) ?? []).length >= 1`, { timeout: 15000, what: "the command running again" });
  } finally { await app.stop(); }
});

test("a shell that does not tell its commands still gets a history, a hidden answer stays out of it, and switching the memory off removes it", { skip, timeout: 240000 }, async () => {
  const folder = writeFiles(workspace("term-memory-cmd"), { "note.md": "# T\n", "inner/x.md": "x\n", "ask.ps1": "$null = Read-Host 'Secret' -AsSecureString; $null = Read-Host 'Name'\n" });
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    const cmd = (await app.invoke("terminal_shells")).shells.find(shell => shell.id === "cmd");
    if (!cmd) return;
    await app.evaluate(`localStorage.setItem("typenova.terminal.defaultShell", "cmd")`);
    await openTerminal(app);
    assert.doesNotMatch(await readyPrompt(app, "first start"), /^PS /m, "it is the plain shell");
    await run(app, "cd inner");
    await readyPrompt(app, "after cd");
    await run(app, "powershell -NoProfile -ExecutionPolicy Bypass -File ../ask.ps1");
    await app.waitFor(`/Secret:/.test(${SCREEN})`, { timeout: 20000, what: "the question" });
    await app.sleep(500);
    await run(app, "hunter2hunter2");
    await app.waitFor(`/Name:/.test(${SCREEN})`, { timeout: 10000, what: "the second question" });
    await app.sleep(800);
    await run(app, "an-answer-to-a-program");
    await readyPrompt(app, "after the answer");
    await app.sleep(2500);
    await app.stop();

    app = await startApp({ reset: false });
    await app.ready();
    await openTerminal(app);
    const screen = await readyPrompt(app, "after the restart");
    assert.match(screen.split("\n").filter(line => line.trim()).at(-1), /inner>/, "the last folder");
    assert.equal(await app.evaluate(`document.querySelector('.terminal-resume').hidden`), true, "nothing was running");
    await app.evaluate(`document.getElementById('terminalHistory').click()`);
    await app.waitFor(`document.querySelectorAll('.terminal-history-row').length >= 2`, { what: "the history" });
    const commands = await app.evaluate(`[...document.querySelectorAll('.terminal-history-command')].map(c => c.textContent)`);
    assert.ok(commands.includes("cd inner") && commands.some(command => command.startsWith("powershell -NoProfile")), JSON.stringify(commands));
    assert.ok(!JSON.stringify(commands).includes("hunter2"), "what was not shown is not kept");
    assert.ok(!commands.includes("an-answer-to-a-program"), "an answer to a program is not a command");
    await app.evaluate(`document.querySelector('.terminal-history-dialog').close()`);

    await app.evaluate(`document.getElementById('terminalRememberToggle').click()`);
    await app.sleep(800);
    await app.evaluate(`document.getElementById('terminalHistory').click()`);
    await app.waitFor(`document.querySelector('.terminal-history-empty')?.textContent`, { what: "the empty history" });
    assert.equal(await app.evaluate(`document.querySelectorAll('.terminal-history-row').length`), 0);
  } finally { await app.stop(); }
});

test("a split is not restored: the program starts with the one terminal used last, and the others wait in the list", { skip, timeout: 240000 }, async () => {
  const folder = writeFiles(workspace("term-one"), { "note.md": "# T\n" });
  const names = `[...document.querySelectorAll('#terminalTabs [role="tab"], #terminalTabs .terminal-tab')].map(tab => tab.dataset.id)`;
  const ACTIVE = `document.querySelector('#terminalTabs [aria-selected="true"]')?.dataset.id`;
  const panes = `document.querySelectorAll('#terminalBody .xterm').length`;
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openTerminal(app);
    await readyPrompt(app, "first start");
    for (const count of [2, 3]) {
      await app.key("%", "Digit5", 53, 10);
      await app.waitFor(`${panes} === ${count}`, { what: `${count} terminals side by side` });
    }
    const before = await app.evaluate(names), active = await app.evaluate(ACTIVE);
    // What an earlier version stored is not taken either.
    await app.evaluate(`localStorage.setItem('typenova.terminal.layout', JSON.stringify({ kind: 'split', dir: 'columns', children: ${JSON.stringify(before)}.map(id => ({ kind: 'pane', id })) }))`);
    await app.sleep(2500);
    await app.stop();

    app = await startApp({ reset: false });
    await app.ready();
    await openTerminal(app);
    await readyPrompt(app, "after the restart");
    assert.equal(await app.evaluate(panes), 1, "one terminal on screen");
    assert.deepEqual(await app.evaluate(names), before, "none is lost");
    assert.equal(await app.evaluate(ACTIVE), active, "the one used last");
    await app.key("%", "Digit5", 53, 10);
    await app.waitFor(`${panes} === 2`, { what: "splitting still works" });
  } finally { await app.stop(); }
});
