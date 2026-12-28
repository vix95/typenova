// The local models of the "Code" page against the real program: the window shows the hardware, finds models on the hub (played by a server on this
// computer), downloads the engine and a model with its progress, pauses and continues the download, keeps the settings of the model, loads and unloads it,
// and the agent answers with it through the engine. The engine is a stand-in that plays llama-server; nothing goes to the internet or to the Claude API.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { answerFileDialog, appData, exeExists, workspace } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";
import { conversation, idle, press, project, shot, start, write } from "./code-steps.mjs";
import { startFakeClaude, text } from "./fake-claude.mjs";
import { FILE, prepareFakeEngine, REPO, startFakeHub } from "./fake-engine.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const DIALOG = ".code-engine-dialog";
const fileRow = name => `[...document.querySelectorAll('${DIALOG} .code-engine-file')].find(row => row.querySelector('b')?.textContent === '${name}')`;
const modelRow = `document.querySelector('${DIALOG} .code-engine-model')`;

/** A picture in the dark look, and with E2E_SHOTS also in the light one and in high contrast. */
async function looks(app, name) {
  if (!process.env.E2E_SHOTS) return;
  await app.sleep(400);
  await shot(app, name);
  await app.evaluate(`document.documentElement.dataset.theme = 'light'`); await app.sleep(300); await shot(app, `${name}-light`);
  await app.evaluate(`document.documentElement.dataset.contrast = 'high'`); await app.sleep(300); await shot(app, `${name}-contrast`);
  await app.evaluate(`delete document.documentElement.dataset.contrast; document.documentElement.dataset.theme = 'dark'`);
}

test("a local model is found, downloaded with the engine, paused and continued, set up, loaded, and answers the agent", { skip, timeout: 300000 }, async () => {
  const folder = project("code-engine", { "a.md": "one\n" });
  const work = workspace("code-engine-fakes"), argsFile = path.join(work, "llama-args.txt");
  const claude = await startFakeClaude(async () => ({ blocks: [text("Claude should not be asked.")] }));
  const hub = await startFakeHub({ slow: true });
  const engine = await prepareFakeEngine(work, argsFile);
  process.env.TYPENOVA_E2E_HF_URL = hub.base;
  const app = await start(claude, { projects: [folder] });
  try {
    await app.click("#sidebarCodeTab");
    await press(app, "/^(Modele lokalne|Local models)…$/");
    await app.waitFor(`!!document.querySelector('${DIALOG}[open]')`, { what: "the window of the local models" });
    await app.waitFor(`!/Sprawdzam|Checking/.test(document.querySelector('${DIALOG} .code-engine-machine').textContent)`, { timeout: 30000, what: "the hardware" });
    assert.match(await app.text(`${DIALOG} .code-engine-state`), /nie jest jeszcze zainstalowany|is not installed yet/);
    await app.waitFor(`document.querySelectorAll('${DIALOG} .code-engine-repo').length === 2`, { what: "the most downloaded repositories, without the gated one" });
    assert.equal(hub.sorts[0], "downloads", "the most downloaded at first");
    const sortButton = sort => `document.querySelector('${DIALOG} .code-engine-sorts [data-sort="${sort}"]')`;
    assert.equal(await app.evaluate(`${sortButton("downloads")}.getAttribute('aria-pressed')`), "true");
    await app.evaluate(`${sortButton("likes")}.click()`);
    await app.waitFor(`/(lubiane|liked)$/.test(document.querySelector('${DIALOG} .code-engine-discover h3').textContent)`, { what: "the most liked" });
    assert.equal(hub.sorts.at(-1), "likes");
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${DIALOG} .code-engine-sorts button')].map(b => b.getAttribute('aria-pressed'))`), ["false", "false", "true"]);
    assert.equal(await app.evaluate(`localStorage.getItem('typenova.engine.sort')`), "likes", "the order stays for the next time");

    await app.evaluate(`(() => { const input = document.querySelector('${DIALOG} .code-engine-search input'); input.value = 'tiny'; input.form.requestSubmit(); })()`);
    await app.waitFor(`document.querySelectorAll('${DIALOG} .code-engine-repo').length === 1`, { what: "the search" });
    await app.evaluate(`document.querySelector('${DIALOG} .code-engine-repo-head').click()`);
    await app.waitFor(`document.querySelectorAll('${DIALOG} .code-engine-file').length === 2`, { what: "the two files of the model, without its projector" });
    assert.equal(await app.evaluate(`document.querySelector('${DIALOG} .code-engine-repo-head').getAttribute('aria-expanded')`), "true");
    assert.match(await app.evaluate(`${fileRow(FILE)}.querySelector('small').textContent`), /^6 MB · Q4_K_M/);
    await looks(app, "engine-discover");

    await app.evaluate(`${fileRow(FILE)}.querySelector('button').click()`);
    await app.waitFor(`new RegExp('${FILE.replace(".", "\\\\.")}: [1-9]').test(document.querySelector('${DIALOG} .code-engine-progress-words')?.textContent ?? '')`, { timeout: 30000, what: "the progress of the model, after the engine" });
    await shot(app, "engine-progress");
    assert.equal(await app.evaluate(`${fileRow(FILE)}.querySelector('button').disabled`), true, "no second download meanwhile");
    await press(app, "/^(Wstrzymaj|Pause)$/", DIALOG);
    await app.waitFor(`document.querySelector('${DIALOG} .code-engine-progress').hidden`, { what: "the download to pause" });
    assert.equal(await app.evaluate(`document.querySelectorAll('${DIALOG} .code-engine-model').length`), 0);
    assert.match(await app.text(`${DIALOG} .code-engine-state`), /zainstalowany|installed/, "the engine stays");

    await app.evaluate(`${fileRow(FILE)}.querySelector('button').click()`);
    await app.waitFor(`document.querySelectorAll('${DIALOG} .code-engine-model').length === 1`, { timeout: 60000, what: "the model on this computer" });
    assert.equal(hub.ranges.length, 2);
    assert.ok(hub.ranges[1] > 0, `the second download goes on where the first stopped (${hub.ranges})`);
    assert.equal(fs.statSync(path.join(appData(), "models", ...REPO.split("/"), FILE)).size, hub.size);
    assert.match(await app.evaluate(`${fileRow(FILE)}.querySelector('button').textContent`), /Pobrany|Downloaded/);
    assert.equal(await app.evaluate(`JSON.parse(localStorage.getItem('typenova.agent.providers')).engine.on`), true, "the engine is turned on as a provider");

    await app.evaluate(`${modelRow}.querySelector('[aria-label^="Ustawienia"], [aria-label^="Settings"]').click()`);
    await app.waitFor(`!!document.querySelector('.code-engine-settings-dialog[open]')`, { what: "the settings of the model" });
    await app.evaluate(`(() => { document.querySelector('#codeEngineContext').value = '8192'; document.querySelector('#codeEngineThreads').value = '4'; document.querySelector('.code-engine-settings-dialog button[type=submit]').click(); })()`);
    await app.waitFor(`/(kontekst|context) 8k/.test(${modelRow}.textContent)`, { what: "the new context in the row" });

    await press(app, "/^(Załaduj|Load)$/", DIALOG);
    await app.waitFor(`/^(Załadowany|Loaded)$/.test(${modelRow}.querySelector('.code-engine-chip').textContent)`, { timeout: 30000, what: "the model to load" });
    const first = JSON.parse(fs.readFileSync(argsFile, "utf8").trim().split("\n")[0]);
    assert.ok(first[first.indexOf("-m") + 1].endsWith(FILE));
    assert.deepEqual([first[first.indexOf("--host") + 1], first[first.indexOf("-c") + 1], first[first.indexOf("-t") + 1]], ["127.0.0.1", "8192", "4"]);
    assert.ok(first.includes("--no-webui") && !first.includes("-ngl"), "the layers are left to the engine");
    await looks(app, "engine");
    await press(app, "/^(Zwolnij|Unload)$/", DIALOG);
    await app.waitFor(`${modelRow}.querySelector('.code-engine-chip').hidden`, { what: "the model to be let go" });
    await press(app, "/^(Gotowe|Done)$/", DIALOG);

    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[1].click()`);
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].find(b => /TypeNova \\(llama\\.cpp\\) · tiny-coder-Q4_K_M/.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "the local model in the menu" });
    await write(app, "Hello");
    await idle(app);
    assert.match(await conversation(app), /Local answer from tiny-coder-Q4_K_M with \d+ tools\./);
    assert.equal(fs.readFileSync(argsFile, "utf8").trim().split("\n").length, 2, "the first request loaded the model again");
    assert.equal(claude.requests.length, 0, "nothing went to the Claude API");

    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[1].click()`);
    await app.waitFor(`[...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].some(b => /^(Modele lokalne|Local models)…$/.test(b.textContent))`, { what: "the item of the local models in the menu of the model" });
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].find(b => /^(Dostawcy modeli|Model providers)…$/.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "the item of the providers" });
    const card = `[...document.querySelectorAll('.code-providers-dialog .code-provider')].find(c => c.querySelector('b')?.textContent === 'TypeNova (llama.cpp)')`;
    await app.waitFor(`/(Gotowy, modele|Ready, models): 1$/.test(${card}?.querySelector('.code-provider-state').textContent ?? '')`, { what: "the engine as a provider with its model" });
    await looks(app, "engine-provider");
    await app.evaluate(`${card}.querySelector('.code-provider-open').click()`);
    await app.waitFor(`/^(Załadowany|Loaded)$/.test(${modelRow}?.querySelector('.code-engine-chip').textContent ?? '')`, { what: "the model the agent loaded, in the window" });
    assert.equal(await app.evaluate(`!!document.querySelector('.code-providers-dialog')`), false, "the window of the providers made way");
    await app.evaluate(`${modelRow}.querySelector('[aria-label^="Usuń"], [aria-label^="Remove"]').click()`);
    await app.waitFor(`document.querySelector('#appPromptDialog')?.open`, { what: "the question before removing" });
    await app.click("#appPromptConfirm");
    await app.waitFor(`document.querySelectorAll('${DIALOG} .code-engine-model').length === 0`, { what: "the model to go" });
    assert.ok(!fs.existsSync(path.join(appData(), "models", "typenova-test")), "its file and folders are gone");

    // Folders of the person's own: any layout is found, only read, and never removed; the folder of the downloads may be another one.
    const mine = path.join(work, "my-models"), loose = path.join(mine, "old", "mine-Q4_K_M.gguf"), big = path.join(work, "big-disk");
    fs.mkdirSync(path.dirname(loose), { recursive: true });
    fs.mkdirSync(big, { recursive: true });
    fs.writeFileSync(loose, "GGUF");
    answerFileDialog("open", mine);
    await press(app, "/^(Dodaj folder|Add a folder)…$/", DIALOG);
    await app.waitFor(`document.querySelectorAll('${DIALOG} .code-engine-model').length === 1 && document.querySelectorAll('${DIALOG} .code-engine-folder').length === 1`, { what: "the folder in the list and its model" });
    const ownModel = `[...document.querySelectorAll('${DIALOG} .code-engine-model')].find(row => row.querySelector('b')?.textContent === 'mine-Q4_K_M')`;
    assert.ok((await app.evaluate(`${ownModel}.querySelector('small').textContent`)).includes(mine), "the folder it is in");
    assert.equal(await app.evaluate(`${ownModel}.querySelector('[aria-label^="Usuń"], [aria-label^="Remove"]').hidden`), true, "not removed by TypeNova");
    answerFileDialog("open", big);
    await press(app, "/^(Zmień|Change)…$/", DIALOG);
    await app.waitFor(`document.querySelector('${DIALOG} .code-engine-folders .code-engine-row .code-engine-path').textContent === ${JSON.stringify(big)}`, { what: "the new folder of the downloads" });
    await looks(app, "engine-folders");
    await press(app, "/^(Domyślny|Default)$/", DIALOG);
    await app.waitFor(`/(domyślny|default)\\)$/.test(document.querySelector('${DIALOG} .code-engine-folders .code-engine-row .code-engine-path').textContent)`, { what: "the default folder again" });
    assert.ok(await app.evaluate(`[...document.querySelectorAll('${DIALOG} .code-engine-folder code')].some(c => c.textContent === ${JSON.stringify(big)})`), "the folder chosen before stays searched");
    for (const folder of [mine, big]) {
      const drop = `document.querySelector('${DIALOG} .code-engine-folder [aria-label$=${JSON.stringify(`: ${folder}`).replace(/\\/g, "\\\\")}]')`;
      await app.evaluate(`${drop}.click()`);
      await app.waitFor(`!${drop}`, { what: `${folder} out of the list` });
    }
    assert.equal(await app.evaluate(`document.querySelectorAll('${DIALOG} .code-engine-model').length`), 0, "its model is not offered any more");
    assert.ok(fs.existsSync(loose), "the file in the folder of the person's own stays");

    // Both windows are in the settings of the program too, in the AI section.
    await press(app, "/^(Gotowe|Done)$/", DIALOG);
    await app.key(",", "Comma", 188, 2);
    await app.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
    await app.evaluate(`document.querySelector('.settings-nav [data-section="ai"]').click()`);
    await app.evaluate(`document.getElementById('aiLocalModels').click()`);
    await app.waitFor(`!!document.querySelector('${DIALOG}[open]')`, { what: "the local models from the settings" });
    await press(app, "/^(Gotowe|Done)$/", DIALOG);
    await app.evaluate(`document.getElementById('aiAgentProviders').click()`);
    await app.waitFor(`!!document.querySelector('.code-providers-dialog[open]')`, { what: "the providers from the settings" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { delete process.env.TYPENOVA_E2E_HF_URL; await app.stop(); await engine.close(); await hub.close(); await claude.close(); }
});
