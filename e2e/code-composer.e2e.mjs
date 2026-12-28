// The message field and the questions of the "Code" page against the real program: a task of the Tasks page named with # and /task, questions of the agent one at a time,
// the menu of a session under the right button, and the window that shows what takes up the context.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { appData, exeExists } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";
import { giveKey, idle, press, project, results, shot, start, write } from "./code-steps.mjs";
import { startFakeClaude, text, tool } from "./fake-claude.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const board = { id: "b1", name: "App", stages: [{ id: "s1", name: "Todo", closes: false }, { id: "s2", name: "Done", closes: true }] };
const task = (id, title, fields = {}) => ({ id, board: "b1", stage: "s1", title, note: "", priority: 2, due: null, tags: [], created: new Date().toISOString(), closed: null, archived: null, ...fields });
const tasks = [
  task("t1", "Login with OAuth", { priority: 1, note: "Use the provider of the company.", tags: ["auth"], due: "2027-01-15" }),
  task("t2", "Pay invoices"),
  task("t3", "Login page, the old one", { stage: "s2", closed: new Date().toISOString() }),
];
const listShown = "!document.querySelector('.code-names').hidden";
const offered = "[...document.querySelectorAll('.code-names .code-name b')].map(b => b.textContent)";
const field = "document.querySelector('.code-field').value";
const step = "document.querySelector('.code-ask-count')?.textContent";
const visibleQuestion = "[...document.querySelectorAll('.code-question')].filter(q => !q.hidden).map(q => q.querySelector('legend').textContent)";
const button = words => `[...document.querySelectorAll('.code-tool.is-waiting .code-ask-actions button')].find(b => !b.hidden && ${words}.test(b.textContent))`;

test("a task is named with # and /task, questions come one at a time, a session has its menu under the right button, and the context is shown", { skip, timeout: 240000 }, async () => {
  const folder = project("code-composer", { "a.md": "one\n" });
  const claude = await startFakeClaude((body, number) => {
    if (number === 1) return { blocks: [tool("q1", "ask_user", { questions: [
      { question: "Which colour?", options: ["Red", "Blue"] },
      { question: "Which sizes?", options: ["S", "M", "L"], several: true },
      { question: "Your name?", options: ["Ann", "Bob"] },
    ] })] };
    if (number === 2) return { blocks: [text("Thanks for the answers.")], usage: { input_tokens: 1000, cache_read_input_tokens: 39000, output_tokens: 200 } };
    return { blocks: [text("Task read.")], usage: { input_tokens: 1000, cache_read_input_tokens: 49000, output_tokens: 300 } };
  });
  const app = await start(claude, { projects: [folder] });
  try {
    fs.mkdirSync(path.join(appData(), "workspace"), { recursive: true });
    fs.writeFileSync(path.join(appData(), "workspace", "tasks.json"), JSON.stringify({ version: 1, boards: [board], tasks }));
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    assert.match(await app.evaluate(`document.querySelector('.code-mic').getAttribute('aria-label')`), /Dyktuj wiadomość|Dictate the message/);

    // # offers the open tasks that fit the letters; Enter takes the one chosen.
    await app.waitFor(`document.querySelector('.code-field')?.getBoundingClientRect().height > 0`, { what: "the message field" });
    await app.evaluate(`document.querySelector('.code-field').focus()`);
    await app.type("#");
    await app.waitFor(listShown, { what: "the tasks for #" });
    assert.deepEqual(await app.evaluate(offered), ["Login with OAuth", "Pay invoices"], "the most urgent first, nothing closed");
    await app.type("log");
    await app.waitFor(`${offered}.length === 1`, { what: "the tasks that fit" });
    assert.match(await app.text(".code-names .code-name small"), /App · Todo · P1 · (termin|due) 2027-01-15 · #auth/);
    await shot(app, "task-offer");
    await app.key("Enter", "Enter", 13);
    assert.equal(await app.evaluate(field), "#[Login with OAuth] ");
    await app.type("do this");
    await app.key("Enter", "Enter", 13);

    // The questions, one at a time.
    await app.waitFor(`${step} === '1/3'`, { what: "the first of three questions" });
    assert.ok(JSON.stringify(claude.requests[0].body.messages[0]).includes("<task project=\\\"App\\\" stage=\\\"Todo\\\" priority=\\\"P1\\\" due=\\\"2027-01-15\\\" tags=\\\"auth\\\">\\nLogin with OAuth\\n\\nUse the provider of the company.\\n</task>"), "the model gets the whole task");
    assert.deepEqual(await app.evaluate(visibleQuestion), ["Which colour?"]);
    assert.equal(await app.evaluate(`${button("/^(Dalej|Next)$/")}.disabled`), true, "no next question before an answer");
    assert.equal(await app.evaluate(`${button("/^(Wstecz|Previous)$/")}.disabled`), true);
    await shot(app, "question-step");
    await app.evaluate(`document.querySelectorAll('.code-question')[0].querySelectorAll('input[type=radio]')[1].click()`);
    await app.evaluate(`${button("/^(Dalej|Next)$/")}.click()`);
    await app.waitFor(`${step} === '2/3'`, { what: "the second question" });
    assert.deepEqual(await app.evaluate(visibleQuestion), ["Which sizes?"]);
    await app.evaluate(`(() => { const boxes = document.querySelectorAll('.code-question')[1].querySelectorAll('input[type=checkbox]'); boxes[0].click(); boxes[2].click(); })()`);
    await app.evaluate(`${button("/^(Dalej|Next)$/")}.click()`);
    await app.waitFor(`${step} === '3/3'`, { what: "the third question" });
    assert.equal(await app.evaluate(`${button("/^(Dalej|Next)$/")} === undefined && ${button("/Wyślij odpowiedź|Send the answer/")}.disabled`), true, "on the last one the answer is sent, once it is given");
    await app.evaluate(`${button("/^(Wstecz|Previous)$/")}.click()`);
    await app.waitFor(`${step} === '2/3'`, { what: "back to the second question" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.code-question')[1].querySelectorAll('input:checked')].map(i => i.value)`), ["S", "L"], "the answers stay");
    await app.evaluate(`${button("/^(Dalej|Next)$/")}.click()`);
    await app.evaluate(`(() => { const other = document.querySelectorAll('.code-question')[2].querySelector('.code-question-other'); other.value = 'Cid'; other.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await press(app, "/Wyślij odpowiedź|Send the answer/", ".code-tool.is-waiting");
    await idle(app);
    const answer = results(claude.requests[1].body)[0].content;
    for (const part of ["Which colour?\nAnswer: Blue", "Which sizes?\nAnswer: S; L", "Your name?\nAnswer: Cid"]) assert.ok(answer.includes(part), `${part} in: ${answer}`);

    // /task with letters of a title: Enter takes the task that fits, the next one sends.
    await write(app, "/task pay");
    await app.waitFor(`${field} === '#[Pay invoices] '`, { what: "the task in the place of /task" });
    await app.key("Enter", "Enter", 13);
    await idle(app);
    assert.match(JSON.stringify(claude.requests[2].body.messages.at(-1)), /<task project=\\"App\\" stage=\\"Todo\\" priority=\\"P2\\">\\nPay invoices\\n<\/task>/);

    // The right button on a session opens its menu where it was pressed.
    const row = await app.evaluate(`(() => { const r = document.querySelector('.code-session .side-row').getBoundingClientRect(); return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await app.send("Input.dispatchMouseEvent", { type, x: row.x, y: row.y, button: "right", buttons: 2, clickCount: 1 });
    await app.waitFor(`document.querySelector('.code-session .pop-menu:not([hidden])')`, { what: "the menu of the session" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.code-session .pop-menu:not([hidden]) button')].map(b => b.textContent)`).then(list => list.map(words => /Zmień|Rename/.test(words) ? "rename" : /Usuń|Delete/.test(words) ? "delete" : words)), ["rename", "delete"]);
    const left = await app.evaluate(`document.querySelector('.code-session .pop-menu:not([hidden])').getBoundingClientRect().left`);
    assert.ok(Math.abs(left - row.x) <= 2, `the menu at the pointer (${left} by ${row.x})`);
    await shot(app, "session-menu");
    await app.key("Escape", "Escape", 27);
    await app.waitFor(`!document.querySelector('.code-session .pop-menu:not([hidden])')`, { what: "the menu closed" });

    // What takes up the context: from the meter and from /context, without asking the model.
    const asked = claude.requests.length;
    await app.click(".code-meter");
    await app.waitFor(`document.querySelector('dialog.code-context')?.open`, { what: "the window of the context" });
    assert.equal(await app.evaluate(`document.querySelectorAll('.code-context-row').length`), 7);
    const rows = await app.evaluate(`[...document.querySelectorAll('.code-context-row')].map(r => r.querySelector('b').textContent.replace(/\\D/g, ''))`).then(list => list.map(Number));
    assert.equal(rows.reduce((sum, value) => sum + value, 0), 200000, `the parts add up to the size: ${rows}`);
    assert.ok(rows[0] > 500 && rows[3] > 1000 && rows[4] > 0, `the rules, the tools and the conversation: ${rows}`);
    await shot(app, "context");
    await app.key("Escape", "Escape", 27);
    await app.waitFor(`!document.querySelector('dialog.code-context')`, { what: "the window closed" });
    await write(app, "/context");
    await app.waitFor(`document.querySelector('dialog.code-context')?.open`, { what: "the window of the context from /context" });
    await app.key("Escape", "Escape", 27);
    assert.equal(claude.requests.length, asked, "the model is not asked");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); }
});
