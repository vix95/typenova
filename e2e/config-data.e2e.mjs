// Settings › Data: the tasks kept in a chosen file (in a project, as in a repository), read again when the file changes, kept there after a
// restart and taken back into TypeNova's memory; and the whole configuration exported to a file (without secrets) and imported back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { answerFileDialog, appData, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { waitUntil } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const answerDialog = async (_app, kind, answer) => answerFileDialog(kind, answer);
const boards = `[...document.querySelectorAll('#tasksPage .page-bar .mode-switch button')].map(button => button.textContent).join('|')`;
const openData = async app => {
  await app.key(",", "Comma", 188, 2);
  await app.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
  await app.evaluate(`document.querySelector('.settings-nav [data-section="data"]').click()`);
  await app.waitFor(`!document.getElementById('set-data').hidden && document.querySelector('#dataPlaces [data-store="tasks"]')`, { what: "the data section" });
};
const tasksRow = `document.querySelector('#dataPlaces [data-store="tasks"]')`;

test("the tasks live in a chosen file and back in memory, and the whole configuration goes to a file and comes back", { skip }, async () => {
  const folder = writeFiles(workspace("config-data"), { "a.md": "# A\n" });
  const tasksFile = path.join(folder, "team", "tasks.json"), configFile = path.join(folder, "my-config.json");
  fs.mkdirSync(path.dirname(tasksFile), { recursive: true });
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.evaluate(`localStorage.setItem('typenova.test.password', 'sk-never-exported'); true`);
    await app.click("#sidebarTasksTab");
    await app.evaluate(`[...document.querySelectorAll('#tasksPage .page-empty button')].find(button => /Work|Praca/.test(button.textContent)).click()`);
    await app.waitFor(`${boards} === 'Work' || ${boards} === 'Praca'`, { what: "a project on the board" });

    // Into a file of the project: the data goes there, and TypeNova reads that file from now on.
    await openData(app);
    assert.match(await app.evaluate(`${tasksRow}.textContent`), /memory|pamięci/);
    if (shots) await app.screenshot(path.join(shots, "config-data.png"));
    await answerDialog(app, "save", tasksFile);
    await app.evaluate(`${tasksRow}.querySelector('button').click()`);
    await waitUntil(() => fs.existsSync(tasksFile) && JSON.parse(fs.readFileSync(tasksFile, "utf8")).boards?.length === 1, { what: "the tasks written into the chosen file" });
    await app.waitFor(`${tasksRow}.textContent.includes(${JSON.stringify(tasksFile)})`, { what: "the place shown" });

    // Changed elsewhere (another computer, a pull): taken when the window gets the focus.
    const shared = JSON.parse(fs.readFileSync(tasksFile, "utf8"));
    shared.boards[0].name = "Shared";
    fs.writeFileSync(tasksFile, JSON.stringify(shared));
    await app.evaluate(`document.getElementById('settingsDialog').close(); window.dispatchEvent(new Event('focus')); true`);
    await app.waitFor(`${boards} === 'Shared'`, { what: "the board from the changed file" });
  } finally { await app.stop(); }

  app = await startApp({ reset: false });
  try {
    await app.ready();
    await app.click("#sidebarTasksTab");
    await app.waitFor(`${boards} === 'Shared'`, { what: "the file read after a restart" });
    // Back into memory: the file stays as it is.
    await openData(app);
    await app.evaluate(`[...${tasksRow}.querySelectorAll('button')].find(button => /memory|pamięci/.test(button.textContent)).click()`);
    await app.waitFor(`/memory|pamięci/.test(${tasksRow}.querySelector('.set-note').textContent)`, { what: "back in memory" });
    await waitUntil(() => JSON.parse(fs.readFileSync(path.join(appData(), "workspace", "tasks.json"), "utf8")).boards[0].name === "Shared", { what: "the data in memory" });
    assert.ok(fs.existsSync(tasksFile), "the chosen file is left");

    // The settings in a file (as in a repository shared by computers): written at once, without what belongs to this computer, and changed with every setting.
    const settingsFile = path.join(folder, "team", "settings.json");
    answerFileDialog("save", settingsFile);
    await app.evaluate(`document.querySelector('#dataPlaces [data-store="settings"] button').click()`);
    await waitUntil(() => fs.existsSync(settingsFile) && JSON.parse(fs.readFileSync(settingsFile, "utf8")).format === "typenova-settings", { what: "the settings file" });
    let shared = JSON.parse(fs.readFileSync(settingsFile, "utf8")).settings;
    assert.ok(!("typenova.projectRoots" in shared) && !("typenova.openSession.v1" in shared), "open folders and files stay on this computer");
    assert.doesNotMatch(JSON.stringify(shared), /sk-never-exported/);
    await app.evaluate(`(() => { const s = document.getElementById('lookModeSelect'); s.value = 'dark'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await waitUntil(() => Object.entries(JSON.parse(fs.readFileSync(settingsFile, "utf8")).settings).some(([key, value]) => key.startsWith("typenova.look") && value === "dark"), { what: "a changed setting written to the file" });
    // Another computer changed the file: at the next start its settings are taken.
    shared = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    for (const key of Object.keys(shared.settings)) if (key.startsWith("typenova.look.mode")) shared.settings[key] = "light";
    shared.settings["typenova.language"] = "pl";
    fs.writeFileSync(settingsFile, JSON.stringify(shared));
    await app.evaluate(`location.reload()`);
    await app.sleep(3000);
    await app.ready();
    await app.waitFor(`document.documentElement.dataset.theme === 'light' && localStorage.getItem('typenova.language') === 'pl'`, { what: "the settings of the file taken at the start", timeout: 30000 });
    // Back to memory only, for the rest of the test.
    await openData(app);
    await app.evaluate(`[...document.querySelectorAll('#dataPlaces [data-store="settings"] button')].find(button => /memory|pamięci/.test(button.textContent)).click()`);
    await app.waitFor(`localStorage.getItem('typenova.settingsFile') === null`, { what: "settings back in memory" });

    // The whole configuration: written to a file, without the key.
    await app.evaluate(`(() => { const s = document.getElementById('lookModeSelect'); s.value = 'dark'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await answerDialog(app, "save", configFile);
    await app.evaluate(`document.getElementById('configExport').click()`);
    await waitUntil(() => fs.existsSync(configFile), { what: "the exported configuration" });
    const exported = JSON.parse(fs.readFileSync(configFile, "utf8"));
    assert.equal(exported.format, "typenova-config");
    assert.ok(exported.settings["typenova.projectRoots"]?.includes("config-data"), "the open folders are in it");
    assert.ok("typenova.openSession.v1" in exported.settings, "the open files are in it");
    assert.equal(exported.data.tasks.boards[0].name, "Shared");
    assert.doesNotMatch(JSON.stringify(exported), /sk-never-exported/, "no key in the file");
    const look = Object.entries(exported.settings).find(([key]) => key.startsWith("typenova.look") || key === "typenova.theme");
    assert.ok(look, "the look is in it");

    // Something changes, and the import brings the exported state back (the window starts again).
    await app.evaluate(`(() => { const s = document.getElementById('lookModeSelect'); s.value = 'light'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await app.waitFor(`document.documentElement.dataset.theme !== 'dark'`, { what: "the light look" });
    await answerDialog(app, "open", configFile);
    await app.evaluate(`document.getElementById('configImport').click()`);
    await app.waitFor(`document.getElementById('appPromptDialog')?.open`, { what: "the question before importing" });
    await app.evaluate(`document.getElementById('appPromptConfirm').click()`);
    await app.sleep(2500);
    await app.ready();
    await app.waitFor(`document.documentElement.dataset.theme === 'dark'`, { what: "the imported look", timeout: 30000 });
    assert.equal(await app.evaluate(`localStorage.getItem('typenova.test.password')`), "sk-never-exported", "a secret already here stays");
    assert.equal(await app.evaluate(`localStorage.getItem('typenova.pendingImport')`), null);
  } finally { await app.stop(); }
});
