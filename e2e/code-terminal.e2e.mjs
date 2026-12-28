// "Open Claude in the terminal": a stand-in for the `claude` command is put first in PATH, so nothing real is started.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { appData, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";
import { press, project, shot } from "./code-steps.mjs";

const skip = (process.platform !== "win32" && "the stand-in is a Windows script") || (!exeExists() && "the end-to-end build is missing (npm run e2e:build)");
const SCREEN = `[...document.querySelectorAll('#terminalBody .xterm-rows > div')].map(row => row.innerText.replace(/\\u00a0/g, ' ').trimEnd()).join('')`;
/** Whether the screen shows the words; spaces are left out, as a long line may wrap on one. */
const shows = words => `${SCREEN}.replace(/\\s/g, '').includes(${JSON.stringify(words.replace(/\s/g, ""))})`;
const BUTTON = "/Otwórz Claude w terminalu|Open Claude in the terminal/";

/** Starts the program with a PATH of its own and the shell that reads no profile, which could change it. */
async function startWith(PATH, folder) {
  process.env.TYPENOVA_E2E_PATH = PATH;
  const app = await startApp({ projects: [folder] });
  await app.ready();
  await app.evaluate(`localStorage.setItem('typenova.terminal.defaultShell', 'cmd')`);
  await app.click("#sidebarCodeTab");
  return app;
}

test("the claude command of this computer is started in a terminal in the chosen folder", { skip, timeout: 180000 }, async () => {
  const folder = project("code-terminal", { "a.md": "one\n" }), bin = writeFiles(workspace("claude-bin"), { "claude.cmd": "@echo off\r\necho STAND-IN [%CD%] [%*]\r\n" });
  // The person's own agent files are read from the data of TypeNova in every project.
  const library = `--add-dir "${path.join(appData(), "agent-files", "library")}"`;
  const app = await startWith(bin, folder);
  try {
    await press(app, BUTTON);
    await app.waitFor(shows(`STAND-IN [${folder}] [${library}]`), { timeout: 30000, what: "the stand-in in the folder" });
    await press(app, "/Wróć do ostatniej rozmowy|Go on with the last conversation/");
    await app.waitFor(shows(`STAND-IN [${folder}] [--continue ${library}]`), { timeout: 30000, what: "the last conversation in a terminal of its own" });
    assert.match(await app.text("#terminalPanel"), /Claude/, "the terminal has its name");
    await app.sleep(1500);
    await shot(app, "terminal");
    assert.equal(fs.existsSync(path.join(folder, "typenova.config.json")), false, "it is not saved in the project");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); }
});

test("without the command the person is told how to get it, and no terminal opens", { skip, timeout: 180000 }, async () => {
  const folder = project("code-no-claude", { "a.md": "one\n" });
  const app = await startWith(workspace("empty-bin"), folder);
  try {
    await press(app, BUTTON);
    await app.waitFor(`/nie ma polecenia claude|no claude command/.test(document.getElementById('appToast')?.innerText ?? '')`, { what: "the note" });
    await shot(app, "terminal-missing");
    assert.equal(await app.evaluate(`document.querySelectorAll('#terminalBody .xterm').length`), 0);
  } finally { await app.stop(); }
});
