// Other providers of models on the "Code" page against the real program: a local service of chat completions (LM Studio) turned on in the window of
// providers, its model chosen with a temperature, a tool call carried out and answered, and Amazon Bedrock signed in with an API key, its model chosen
// in the window with a search. Both are logged in the activity log, and nothing goes to the Claude API. Every service is played by a server on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";
import { conversation, idle, press, project, shot, start, write } from "./code-steps.mjs";
import { startFakeClaude, text } from "./fake-claude.mjs";
import { bedrockEvent, call, startFakeBedrock, startFakeOpenAi, words } from "./fake-providers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const card = name => `[...document.querySelectorAll('.code-providers-dialog .code-provider')].find(c => c.querySelector('b')?.textContent === '${name}')`;
const activityRows = "[...document.querySelectorAll('.code-activity tbody tr')].map(tr => [...tr.cells].map(td => td.innerText))";

/** A picture in the dark look, and with E2E_SHOTS also in the light one and in high contrast. */
async function looks(app, name) {
  if (!process.env.E2E_SHOTS) return;
  await app.sleep(400);
  await shot(app, name);
  await app.evaluate(`document.documentElement.dataset.theme = 'light'`); await app.sleep(300); await shot(app, `${name}-light`);
  await app.evaluate(`document.documentElement.dataset.contrast = 'high'`); await app.sleep(300); await shot(app, `${name}-contrast`);
  await app.evaluate(`delete document.documentElement.dataset.contrast; document.documentElement.dataset.theme = 'dark'`);
}

async function chooseInMenu(app, index, label) {
  await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[${index}].click()`);
  await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].find(b => ${label}.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: `the choice ${label}` });
}

async function openActivityLog(app) {
  await app.evaluate(`[...document.querySelectorAll('.code-head .menu-holder > button')].at(-1).click()`);
  await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-head .pop-menu:not([hidden]) button')].find(b => /Dziennik aktywności|Activity log/.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "the item of the activity log" });
  await app.waitFor(`!!document.querySelector('.code-activity-dialog[open]')`, { what: "the activity log" });
}

test("a local OpenAI-compatible service is turned on, its model works with tools and a temperature, and it is logged", { skip, timeout: 240000 }, async () => {
  const folder = project("code-lmstudio", { "a.md": "one\n" });
  const claude = await startFakeClaude(async () => ({ blocks: [text("Claude should not be asked.")] }));
  const local = await startFakeOpenAi(["qwen2.5-coder-7b-instruct", "llama-3.2-3b-instruct", "text-embedding-nomic-embed"], async body => {
    const answered = body.messages.some(message => message.role === "tool");
    return answered ? { deltas: [words("The file "), words("says one.")] } : { deltas: [words("Reading it."), call("c1", "read_file", { path: "a.md" })] };
  });
  const app = await start(claude, { projects: [folder] });
  try {
    await app.click("#sidebarCodeTab");
    await press(app, "/Inni dostawcy|Other providers/");
    await app.waitFor(`!!${card("LM Studio")}`, { what: "the card of LM Studio" });
    await app.evaluate(`${card("LM Studio")}.querySelector('[role=switch]').click()`);
    await app.waitFor(`!${card("LM Studio")}.querySelector('.code-provider-body').hidden`, { what: "the fields of LM Studio" });
    await app.evaluate(`(() => { const input = ${card("LM Studio")}.querySelector('input[type=url]'); input.value = '${local.url}'; input.dispatchEvent(new Event('change')); })()`);
    await app.waitFor(`/(Gotowy, modele|Ready, models): 2$/.test(${card("LM Studio")}.querySelector('.code-provider-state').textContent)`, { what: "the models of LM Studio" });
    await looks(app, "providers");
    await press(app, "/^(Gotowe|Done)$/", ".code-providers-dialog");

    await chooseInMenu(app, 1, "/LM Studio · qwen2.5-coder-7b-instruct/");
    await press(app, "/^(Parametry|Parameters)$/", ".code-bar");
    await app.waitFor(`!!document.querySelector('.code-sampling-dialog[open]')`, { what: "the window of the parameters" });
    assert.equal(await app.evaluate(`document.querySelectorAll('.code-sampling-row').length`), 4, "a local model takes all four");
    await looks(app, "sampling");
    await app.evaluate(`(() => { const row = document.querySelector('.code-sampling-row'); row.querySelector('input[type=checkbox]').click(); row.querySelector('input[type=number]').value = '0.3'; document.querySelector('.code-sampling-dialog button[type=submit]').click(); })()`);
    await app.waitFor(`[...document.querySelectorAll('.code-bar .code-choice')].some(b => /^(Temperatura 0,3|Temperature 0.3)$/.test(b.textContent))`, { what: "the temperature on its button" });
    assert.equal(await app.evaluate(`[...document.querySelectorAll('.code-bar .code-choice')].find(b => /Internet|Web/.test(b.textContent)).hidden`), true, "no web search for another service");

    await write(app, "Read a.md");
    await idle(app);
    const [first, second] = local.chats();
    assert.equal(local.chats().length, 2);
    assert.equal(first.body.model, "qwen2.5-coder-7b-instruct");
    assert.equal(first.body.temperature, 0.3);
    assert.equal(first.body.stream, true);
    assert.equal(first.body.messages[0].role, "system");
    assert.ok(first.body.tools.some(tool => tool.function.name === "read_file"));
    assert.ok(!first.body.tools.some(tool => /web_search|web_fetch/.test(tool.function.name)), "no tools of the Claude service");
    assert.equal(first.headers.authorization, undefined, "a local service gets no key");
    const result = second.body.messages.find(message => message.role === "tool");
    assert.equal(result.tool_call_id, "c1");
    assert.match(result.content, /one/);
    assert.match(await conversation(app), /The file says one\./);
    assert.equal(claude.requests.length, 0, "nothing went to the Claude API");

    await openActivityLog(app);
    const rows = await app.evaluate(activityRows);
    assert.equal(rows.length, 2);
    assert.match(rows[0][1], /LM Studio\s+POST \/chat\/completions/);
    assert.equal(rows[0][2], "qwen2.5-coder-7b-instruct");
    assert.equal(rows[0][3], "OK");
    assert.match(rows[0][7], /^(0,0000 \$|\$0\.0000)$/, "a local model costs nothing");
    assert.match(await app.evaluate(`document.querySelector('.code-activity-sum').textContent`), /(Zapytania|Requests): 2 /);
    assert.doesNotMatch(await app.evaluate(`document.querySelector('.code-activity-sum').textContent`), /(nieznanej|unknown)/);
    await looks(app, "activity");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop(); await local.close(); await claude.close(); }
});

test("Amazon Bedrock with an API key: its model is chosen in the window with a search and answers through ConverseStream", { skip, timeout: 240000 }, async () => {
  const folder = project("code-bedrock", { "a.md": "two\n" });
  const claude = await startFakeClaude(async () => ({ blocks: [text("Claude should not be asked.")] }));
  const bedrock = await startFakeBedrock(async body => {
    const usage = bedrockEvent("metadata", { usage: { inputTokens: 700, outputTokens: 30 }, metrics: { latencyMs: 120 } });
    if (body.messages.at(-1).content.some(part => part.toolResult)) {
      return [bedrockEvent("messageStart", { role: "assistant" }), bedrockEvent("contentBlockDelta", { contentBlockIndex: 0, delta: { text: "It says two." } }), bedrockEvent("contentBlockStop", { contentBlockIndex: 0 }), bedrockEvent("messageStop", { stopReason: "end_turn" }), usage];
    }
    return [
      bedrockEvent("messageStart", { role: "assistant" }),
      bedrockEvent("contentBlockStart", { contentBlockIndex: 0, start: { toolUse: { toolUseId: "b1", name: "read_file" } } }),
      bedrockEvent("contentBlockDelta", { contentBlockIndex: 0, delta: { toolUse: { input: '{"path":"a.md"}' } } }),
      bedrockEvent("contentBlockStop", { contentBlockIndex: 0 }),
      bedrockEvent("messageStop", { stopReason: "tool_use" }),
      usage,
    ];
  });
  process.env.TYPENOVA_E2E_BEDROCK_URL = bedrock.base;
  const app = await start(claude, { projects: [folder] });
  try {
    await app.evaluate(`localStorage.setItem('typenova.agent.providers', JSON.stringify({ bedrock: { on: true, region: 'eu-central-1', auth: 'key' } }))`);
    await app.evaluate(`window.__TAURI_INTERNALS__.invoke('secret_store', { name: 'bedrock-api-key', value: 'ABSK-test-key' }).then(() => location.reload())`);
    await app.sleep(1500);
    await app.ready();
    await app.click("#sidebarCodeTab");

    await chooseInMenu(app, 1, "/^(Szukaj modelu|Search for a model)…$/");
    await app.waitFor(`document.querySelectorAll('.code-models-dialog .code-model-row').length === 2`, { what: "the models of Bedrock in the window" });
    // A heart puts a model at the very top, in the window and in the menu, and a second click takes it away.
    const second = await app.evaluate(`document.querySelectorAll('.code-models-dialog .code-model-row b')[1].textContent`);
    await app.evaluate(`document.querySelectorAll('.code-models-dialog .code-model-heart')[1].click()`);
    await app.waitFor(`(() => { const first = document.querySelector('.code-models-dialog .code-model-group'); return first?.dataset.group === 'favorites' && /^(Ulubione|Favourites)$/.test(first.querySelector('h3').textContent) && first.querySelector('.code-model-row b').textContent === ${JSON.stringify(second)} && document.querySelectorAll('.code-models-dialog .code-model-row').length === 3; })()`, { what: "the favourite at the top of the window" });
    assert.equal(await app.evaluate(`document.activeElement.classList.contains('code-model-heart') && document.activeElement.getAttribute('aria-pressed') === 'true' && /^(Usuń z ulubionych|Remove from favourites): /.test(document.activeElement.getAttribute('aria-label'))`), true, "the focus stays on the heart, which tells what it does");
    await looks(app, "model-favorites");
    await press(app, "/^(Zamknij|Close)$/", ".code-models-dialog");
    await app.waitFor(`!document.querySelector('.code-models-dialog')`, { what: "the window of models closed" });
    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[1].click()`);
    assert.equal(await app.evaluate(`document.querySelector('.code-bar .pop-menu:not([hidden]) button').textContent.includes(${JSON.stringify(second)})`), true, "the favourite stands first in the menu of the model");
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].find(b => /^(Szukaj modelu|Search for a model)…$/.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "the window of models again" });
    await app.waitFor(`!!document.querySelector('.code-models-dialog [data-group="favorites"]')`, { what: "the favourite kept" });
    assert.equal(await app.evaluate(`document.querySelectorAll('.code-models-dialog').length`), 1, "one window of models at a time");
    await app.evaluate(`document.querySelector('.code-models-dialog [data-group="favorites"] .code-model-heart').click()`);
    await app.waitFor(`!document.querySelector('.code-models-dialog [data-group="favorites"]') && document.querySelectorAll('.code-models-dialog .code-model-row').length === 2`, { what: "the favourite taken away" });
    await app.evaluate(`(() => { const search = document.querySelector('.code-models-dialog input[type=search]'); search.value = 'llama'; search.dispatchEvent(new Event('input')); })()`);
    await app.waitFor(`document.querySelectorAll('.code-models-dialog .code-model-row').length === 1`, { what: "the search to leave one model" });
    await looks(app, "model-picker");
    await app.evaluate(`document.querySelector('.code-models-dialog .code-model-row').click()`);
    await app.waitFor(`/Meta Llama 3 70B Instruct/.test(document.querySelectorAll('.code-bar .menu-holder > button')[1].textContent)`, { what: "the model on its button" });

    await write(app, "What is in a.md?");
    await idle(app);
    const asks = bedrock.requests.filter(request => request.method === "POST");
    assert.equal(asks.length, 2);
    assert.equal(asks[0].url, "/model/meta.llama3-70b-instruct-v1%3A0/converse-stream");
    assert.equal(asks[0].headers.authorization, "Bearer ABSK-test-key");
    assert.ok(asks[0].body.toolConfig.tools.some(tool => tool.toolSpec.name === "read_file"));
    const result = asks[1].body.messages.at(-1).content.find(part => part.toolResult).toolResult;
    assert.equal(result.toolUseId, "b1");
    assert.match(JSON.stringify(result.content), /two/);
    assert.match(await conversation(app), /It says two\./);
    assert.equal(claude.requests.length, 0, "nothing went to the Claude API");

    await openActivityLog(app);
    const rows = await app.evaluate(activityRows);
    assert.equal(rows.length, 2);
    assert.match(rows[0][1], /Amazon Bedrock\s+POST \/model\/meta\.llama3-70b-instruct-v1:0\/converse-stream/);
    assert.equal(rows[0][4], await app.evaluate(`new Intl.NumberFormat(document.documentElement.lang || 'en').format(700)`));
    assert.equal(rows[0][7], "–", "a cloud model without a price list has an unknown cost");
  } finally { delete process.env.TYPENOVA_E2E_BEDROCK_URL; await app.stop(); await bedrock.close(); await claude.close(); }
});
