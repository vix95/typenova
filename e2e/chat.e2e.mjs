// The "Chat" page against the real program: a conversation with a Claude model played by a server on this computer (Markdown, thoughts, the
// instructions of a chat, answering again, a failure tried again, stopping), chats kept after a reload, found and deleted, and a local service of chat
// completions with a temperature. Nothing goes to a real service.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";
import { giveKey, press, start } from "./code-steps.mjs";
import { progress, startFakeClaude, text } from "./fake-claude.mjs";
import { startFakeOpenAi, words } from "./fake-providers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shot = async (app, name) => { if (process.env.E2E_SHOTS) await app.screenshot(`${process.env.E2E_SHOTS}/chat-${name}.png`); };
const lastText = body => body.messages.at(-1).content.at(-1).text;
const answers = app => app.evaluate(`[...document.querySelectorAll('#chatPage .chat-answer')].map(node => node.innerText.trim())`);
const rowTitles = app => app.evaluate(`[...document.querySelectorAll('#chatPage .chat-row .side-row > span:not(.chat-row-mark)')].map(node => node.textContent)`);
const card = name => `[...document.querySelectorAll('.code-providers-dialog .code-provider')].find(c => c.querySelector('b')?.textContent === '${name}')`;

/** A picture in the dark look, and with E2E_SHOTS also in the light one and in high contrast. */
async function looks(app, name) {
  if (!process.env.E2E_SHOTS) return;
  await app.sleep(400);
  await shot(app, name);
  await app.evaluate(`document.documentElement.dataset.theme = 'light'`); await app.sleep(300); await shot(app, `${name}-light`);
  await app.evaluate(`document.documentElement.dataset.contrast = 'high'`); await app.sleep(300); await shot(app, `${name}-contrast`);
  await app.evaluate(`delete document.documentElement.dataset.contrast; document.documentElement.dataset.theme = 'dark'`);
}

async function say(app, message) {
  await app.waitFor(`document.querySelector('#chatPage .chat-field')?.getBoundingClientRect().height > 0`, { what: "the message field" });
  await app.evaluate(`document.querySelector('#chatPage .chat-field').focus()`);
  await app.type(message);
  await app.key("Enter", "Enter", 13);
}
/** The model has begun with the message and is done with it. */
const answered = async (app, count) => {
  await app.waitFor(`document.querySelectorAll('#chatPage .chat-turn').length === ${count} && !document.querySelector('#chatPage .chat-status')`, { timeout: 30000, what: `answer ${count}` });
  await app.sleep(150);
};

test("a chat with a model: Markdown, instructions, answering again, a failure tried again, stopping, and chats that stay", { skip, timeout: 240000 }, async () => {
  const claude = await startFakeClaude((body, number) => {
    const last = lastText(body);
    if (last === "Hello") return { blocks: [progress("A greeting is wanted."), text("# Hi\n\nI am **here**.\n\n- one\n- two")] };
    if (last === "And a table?") return number === 2 ? { blocks: [text("| a | b |\n|---|---|\n| 1 | 2 |")] } : { blocks: [text("A second take.")] };
    if (last === "fail") return number === 4 ? { status: 400, error: { type: "invalid_request_error", message: "nope" } } : { blocks: [text("Now it works.")] };
    if (last === "Tell a long story") return { blocks: [text("Once upon a time there was a long story that never ended.")], hold: 15000 };
    return { blocks: [text("Nothing more.")] };
  });
  const app = await start(claude, {});
  try {
    await app.click("#sidebarChatTab");
    await app.waitFor(`/(Dodaj klucz API Claude|Add the Claude API key)/.test(document.querySelector('.chat-welcome').innerText)`, { what: "the note about the key" });
    assert.equal(await app.evaluate(`[...document.querySelectorAll('#sideFootRows .side-row')].slice(2, 4).map(b => b.id).join()`), "sidebarChatTab,sidebarCodeTab", "Chat comes before Code");
    await giveKey(app);
    await app.click("#sidebarChatTab");
    await app.waitFor(`!document.querySelector('#chatPage .chat-welcome').hidden && !document.querySelector('#chatPage .chat-welcome .chat-note')`, { what: "the welcome without the note" });
    await looks(app, "new");

    await say(app, "Hello");
    await answered(app, 1);
    assert.equal(await app.evaluate(`document.querySelector('#chatPage .chat-answer strong')?.textContent`), "here");
    assert.equal(await app.evaluate(`document.querySelectorAll('#chatPage .chat-answer li').length`), 2);
    assert.match(await app.text("#chatPage .chat-thought"), /(Przemyślenia|Thoughts)/);
    assert.equal(await app.text("#chatPage .chat-names-now h1"), "Hello");
    const first = claude.requests[0].body;
    assert.equal(first.model, "claude-opus-5-5");
    assert.equal(first.tools, undefined, "a chat has no tools");
    assert.match(first.system[0].text, /TypeNova[\s\S]*Today is \d{4}-\d\d-\d\d\./);
    assert.deepEqual(first.messages, [{ role: "user", content: [{ type: "text", text: "Hello" }] }]);

    await press(app, "/^(Instrukcje|Instructions)$/", "#chatPage .chat-bar");
    await app.waitFor(`!!document.querySelector('.chat-instructions-dialog[open]')`, { what: "the window of the instructions" });
    await looks(app, "instructions");
    await app.evaluate(`(() => { document.querySelector('.chat-instructions-text').value = 'Answer like a pirate.'; document.querySelector('.chat-instructions-dialog button[type=submit]').click(); })()`);
    await app.waitFor(`[...document.querySelectorAll('#chatPage .chat-bar .code-choice')].some(b => /^(Instrukcje|Instructions)$/.test(b.textContent) && b.getAttribute('aria-pressed') === 'true')`, { what: "the instructions marked as set" });

    await say(app, "And a table?");
    await answered(app, 2);
    assert.equal(await app.evaluate(`document.querySelectorAll('#chatPage .chat-answer table td').length`), 2);
    const second = claude.requests[1].body;
    assert.match(second.system[0].text, /instructions for this chat:\nAnswer like a pirate\.$/);
    assert.deepEqual(second.messages.map(message => [message.role, message.content.map(block => block.type).join()]), [["user", "text"], ["assistant", "text"], ["user", "text"]], "the thoughts are not sent back");
    assert.equal(second.messages[1].content[0].text, "# Hi\n\nI am **here**.\n\n- one\n- two");

    await app.evaluate(`[...document.querySelectorAll('#chatPage .chat-action')].find(b => /Odpowiedz ponownie|Answer again/.test(b.getAttribute('aria-label'))).click()`);
    await app.waitFor(`document.querySelectorAll('#chatPage .chat-answer')[1]?.innerText.trim() === 'A second take.'`, { what: "the answer given again" });
    await answered(app, 2);
    assert.deepEqual(claude.requests[2].body.messages, second.messages, "the same question is asked again");

    await say(app, "fail");
    await app.waitFor(`/nope/.test(document.querySelector('#chatPage .chat-note.is-error')?.innerText ?? '')`, { what: "the failure" });
    await looks(app, "failure");
    await press(app, "/^(Spróbuj ponownie|Try again)$/", "#chatPage .chat-note");
    await app.waitFor(`document.querySelectorAll('#chatPage .chat-answer')[2]?.innerText.trim() === 'Now it works.'`, { what: "the answer after trying again" });
    await answered(app, 3);
    assert.equal(claude.requests[4].body.messages.filter(message => message.role === "assistant").length, 2, "the failed answer is not sent");
    await looks(app, "conversation");

    await say(app, "Tell a long story");
    await app.waitFor(`/Once upon/.test(document.querySelectorAll('#chatPage .chat-answer')[3]?.innerText ?? '')`, { what: "the first words of the story" });
    await app.evaluate(`document.querySelector('#chatPage .chat-bar-end .code-send:not([hidden])').click()`);
    await app.waitFor(`/(przerwano|stopped)/.test(document.querySelectorAll('#chatPage .chat-model')[3]?.textContent ?? '')`, { what: "the answer marked as stopped" });

    await press(app, "/^(Nowy czat|New chat)$/", "#chatPage .chat-list");
    await say(app, "Second chat");
    await answered(app, 1);
    assert.deepEqual(await rowTitles(app), ["Second chat", "Hello"]);
    await app.evaluate(`(() => { const box = document.querySelector('#chatPage .chat-search'); box.value = 'hel'; box.dispatchEvent(new Event('input')); })()`);
    assert.deepEqual(await rowTitles(app), ["Hello"]);
    await app.evaluate(`(() => { const box = document.querySelector('#chatPage .chat-search'); box.value = ''; box.dispatchEvent(new Event('input')); })()`);

    await app.sleep(1200);
    await app.evaluate(`location.reload()`);
    await app.sleep(1500);
    await app.ready();
    await app.click("#sidebarChatTab");
    await app.waitFor(`document.querySelector('#chatPage .chat-names-now h1')?.textContent === 'Second chat'`, { what: "the last chat shown again" });
    await app.evaluate(`[...document.querySelectorAll('#chatPage .chat-row .side-row')].find(b => b.textContent.includes('Hello')).click()`);
    await app.waitFor(`document.querySelectorAll('#chatPage .chat-turn').length === 4`, { what: "the first chat read back" });
    assert.deepEqual((await answers(app)).slice(1, 3), ["A second take.", "Now it works."]);
    assert.equal(await app.evaluate(`[...document.querySelectorAll('#chatPage .chat-bar .code-choice')].find(b => /^(Instrukcje|Instructions)$/.test(b.textContent)).getAttribute('aria-pressed')`), "true", "the instructions stay");

    await app.evaluate(`[...document.querySelectorAll('#chatPage .chat-row')].find(r => r.textContent.includes('Hello')).querySelector('.chat-row-more').click()`);
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('#chatPage .chat-row .pop-menu:not([hidden]) button')].find(b => /Usuń czat|Delete the chat/.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "the item that deletes" });
    await app.waitFor(`document.querySelector('dialog[open]')`, { what: "the question before deleting" });
    await app.evaluate(`document.getElementById('appPromptConfirm').click()`);
    await app.waitFor(`document.querySelectorAll('#chatPage .chat-row').length === 1`, { what: "the chat deleted" });
    assert.equal(await app.evaluate(`!document.querySelector('#chatPage .chat-welcome').hidden`), true, "the deleted chat was open, so a new one begins");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); }
});

test("a chat with a local model of chat completions takes the rules and a temperature", { skip, timeout: 240000 }, async () => {
  const claude = await startFakeClaude(async () => ({ blocks: [text("Claude should not be asked.")] }));
  const local = await startFakeOpenAi(["llama-3.2-3b-instruct"], async () => ({ deltas: [words("Hello "), words("from **here**.")] }));
  const app = await start(claude, {});
  try {
    await app.click("#sidebarChatTab");
    await press(app, "/Inni dostawcy|Other providers/", "#chatPage");
    await app.waitFor(`!!${card("LM Studio")}`, { what: "the card of LM Studio" });
    await app.evaluate(`${card("LM Studio")}.querySelector('[role=switch]').click()`);
    await app.waitFor(`!${card("LM Studio")}.querySelector('.code-provider-body').hidden`, { what: "the fields of LM Studio" });
    await app.evaluate(`(() => { const input = ${card("LM Studio")}.querySelector('input[type=url]'); input.value = '${local.url}'; input.dispatchEvent(new Event('change')); })()`);
    await app.waitFor(`/(Gotowy, modele|Ready, models): 1$/.test(${card("LM Studio")}.querySelector('.code-provider-state').textContent)`, { what: "the models of LM Studio" });
    await press(app, "/^(Gotowe|Done)$/", ".code-providers-dialog");

    await app.waitFor(`/llama-3.2-3b-instruct/.test(document.querySelector('#chatPage .chat-bar .code-choice')?.textContent)`, { what: "the local model chosen" });
    await press(app, "/^(Parametry|Parameters)$/", "#chatPage .chat-bar");
    await app.waitFor(`!!document.querySelector('.code-sampling-dialog[open]')`, { what: "the window of the parameters" });
    await app.evaluate(`(() => { const row = document.querySelector('.code-sampling-row'); row.querySelector('input[type=checkbox]').click(); row.querySelector('input[type=number]').value = '0.7'; document.querySelector('.code-sampling-dialog button[type=submit]').click(); })()`);
    await app.waitFor(`[...document.querySelectorAll('#chatPage .chat-bar .code-choice')].some(b => /^(Temperatura 0,7|Temperature 0.7)$/.test(b.textContent))`, { what: "the temperature on its button" });

    await say(app, "Hi there");
    await answered(app, 1);
    assert.equal(await app.evaluate(`document.querySelector('#chatPage .chat-answer strong')?.textContent`), "here");
    const [asked] = local.chats();
    assert.equal(local.chats().length, 1);
    assert.equal(asked.body.model, "llama-3.2-3b-instruct");
    assert.equal(asked.body.temperature, 0.7);
    assert.equal(asked.body.tools, undefined, "a chat has no tools");
    assert.equal(asked.body.messages[0].role, "system");
    assert.match(asked.body.messages[0].content, /TypeNova/);
    assert.deepEqual(asked.body.messages.slice(1).map(message => message.role), ["user"]);
    assert.match(await app.text("#chatPage .chat-model"), /llama-3\.2-3b-instruct/);
    assert.equal(claude.requests.length, 0, "nothing went to the Claude API");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); await local.close(); }
});
