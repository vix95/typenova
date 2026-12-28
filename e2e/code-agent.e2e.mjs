// The "Code" page against the real program, with a server on this computer in the place of the Claude API: real files, real commands, the questions to the person, sessions that come back.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, readText } from "./harness.mjs";
import { ignorableProblem, waitUntil } from "./helpers.mjs";
import { conversation, giveKey, idle, KEY, press, project, results, shot, start, write } from "./code-steps.mjs";
import { progress, startFakeClaude, text, tool } from "./fake-claude.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";

/** What was sent before must stand at the head of every later request unchanged: the thoughts of the model and the cache of the service depend on it. */
function assertOnlyAdded(requests) {
  for (let index = 1; index < requests.length; index++) {
    const before = requests[index - 1].body, now = requests[index].body;
    assert.deepEqual(now.system, before.system, `request ${index + 1}: the rules stay`);
    assert.deepEqual(now.tools, before.tools, `request ${index + 1}: the tools stay`);
    assert.deepEqual(now.messages.slice(0, before.messages.length), before.messages, `request ${index + 1}: what was said stays`);
  }
}

test("the agent reads, asks, changes a file, runs a command, and the person can undo it", { skip, timeout: 240000 }, async () => {
  const folder = project("code-work", { "CLAUDE.md": "Always answer in verse.\n", "src/sum.js": "export const sum = (a, b) => a - b;\n", ".claude/skills/release/SKILL.md": "---\nname: release\ndescription: Makes a release\n---\nSteps\n" });
  const claude = await startFakeClaude((_body, number) => [
    { blocks: [text("I will look at the file first."), tool("t1", "read_file", { path: "src/sum.js" }), tool("t2", "search_text", { pattern: "sum" })] },
    { blocks: [progress("The sign is wrong, I am correcting it."), tool("t3", "edit_file", { path: "src/sum.js", old_text: "a - b", new_text: "a + b" })] },
    { blocks: [tool("t4", "run_command", { command: "node -e \"console.log(6 * 7)\"", why: "Check that it runs" })] },
    { blocks: [tool("t5", "update_todos", { todos: [{ text: "Fix the sum", state: "done" }, { text: "Tell the person", state: "now" }] })] },
    { blocks: [text("Done: `src/sum.js:1` now **adds**.\n\n```js\nsum(1, 2)\n```\n\n![x](https://example.com/leak.png)")], usage: { input_tokens: 2000, cache_read_input_tokens: 48000, output_tokens: 900 } },
  ][number - 1] ?? { blocks: [text("Nothing more.")] });
  const app = await start(claude, { projects: [folder] });
  try {
    await app.click("#sidebarCodeTab");
    await app.waitFor(`/(Dodaj klucz API Claude|Add the Claude API key)[\\s\\S]*(Inni dostawcy|Other providers)/.test(document.querySelector('.code-welcome').innerText)`, { what: "the note about the key" });
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`document.querySelector('.code-folder small')?.textContent === 'main'`, { what: "the folder with its branch" });
    assert.equal(await app.evaluate(`document.querySelector('.code-welcome .code-note') === null`), true);
    await shot(app, "new");
    await write(app, "Fix the sum");

    await app.waitFor(`document.querySelector('.code-tool.is-waiting .code-diff')`, { what: "the question about the change" });
    await shot(app, "ask-change");
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.code-tool.is-waiting .code-diff-row:not(.is-same)')].map(r => r.querySelector('.code-diff-sign').textContent + r.querySelector('.code-diff-text').textContent)`), ["−export const sum = (a, b) => a - b;", "+export const sum = (a, b) => a + b;"]);
    assert.match(readText(path.join(folder, "src/sum.js")), /a - b/, "nothing is written before the person agrees");
    await press(app, "/^(Zezwól|Allow)$/");
    await app.waitFor(`document.querySelector('.code-tool.is-waiting .code-command')`, { what: "the question about the command" });
    assert.match(readText(path.join(folder, "src/sum.js")), /a \+ b/);
    await shot(app, "ask-command");
    await press(app, "/^(Uruchom|Run)$/", ".code-tool.is-waiting");
    await idle(app);
    await shot(app, "done");

    const said = await conversation(app);
    for (const part of ["Fix the sum", "I will look at the file first.", "The sign is wrong", "Done:"]) assert.ok(said.includes(part), `${part} in: ${said}`);
    assert.equal(await app.evaluate(`document.querySelectorAll('.code-answer img').length`), 0, "a picture from the web is not loaded");
    assert.equal(await app.evaluate(`document.querySelector('.code-answer .code-place')?.textContent`), "src/sum.js:1", "a place in the project can be opened");

    const { requests } = claude, first = requests[0].body;
    assert.equal(requests.length, 5);
    assertOnlyAdded(requests);
    assert.equal(requests[0].headers["x-api-key"], KEY);
    assert.ok(first.system[0].text.includes("Always answer in verse.") && first.system[0].text.includes("- release: Makes a release"));
    assert.equal(first.model, "claude-opus-5-5");
    assert.match(results(requests[1].body)[0].content, /1\texport const sum/);
    assert.match(results(requests[3].body)[0].content, /42\s+\(exit code 0\)/);
    assert.equal(requests[2].body.messages.at(-2).content[0].signature, "sig-progress", "the thoughts go back as they came");

    await app.waitFor(`document.querySelectorAll('.code-side .code-file').length === 1`, { what: "the changed file" });
    assert.match(await app.text(".code-side .code-todos"), /Fix the sum/);
    assert.match(await app.text(".code-meter"), /25%/, "50 900 of 200 000 tokens");
    await app.evaluate(`document.querySelectorAll('.code-file-head .icon-button')[1].click()`);
    await app.waitFor(`document.querySelector('dialog[open]')`, { what: "the question before undoing" });
    await app.evaluate(`document.getElementById('appPromptConfirm').click()`);
    await waitUntil(() => /a - b/.test(readText(path.join(folder, "src/sum.js"))), { what: "the file put back" });
    await app.evaluate(`document.querySelector('.code-answer .code-place').click()`);
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('export const sum') && document.getElementById('codePage').hidden`, { what: "the file in the editor" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); }
});

test("a refusal, a file outside, an unsaved file and what cannot be read are told to the model", { skip, timeout: 240000 }, async () => {
  const folder = project("code-limits", { "a.md": "one\n" }), outside = path.join(path.dirname(folder), `outside-${Date.now()}.txt`);
  fs.writeFileSync(outside, "secret\n");
  const claude = await startFakeClaude((_body, number) => [
    { blocks: [tool("o1", "read_file", { path: outside })] },
    { blocks: [tool("r1", "run_command", { command: "git push", why: "Send it" })] },
    { blocks: [tool("w1", "write_file", { path: "a.md", text: "two\n" })] },
    { blocks: [tool("b1", "write_file", { path: "b.md" })] },
    { blocks: [tool("c1", "write_file", { path: "c.md", text: "x" })], rawInput: '{"path":"c.md","text":"hal', stop: "max_tokens" },
    { blocks: [tool("q1", "ask_user", { questions: [{ question: "Which one?", options: ["Left", "Right"] }] })] },
    { blocks: [text("All told.")] },
  ][number - 1]);
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await write(app, "Try things");
    await app.waitFor(`document.querySelector('.code-tool.is-waiting .code-ask-why')?.textContent.includes('outside-')`, { what: "the question about the file outside" });
    await press(app, "/^(Odrzuć|Decline)$/");
    await app.waitFor(`document.querySelector('.code-tool.is-waiting .code-command')?.textContent === 'git push'`, { what: "the question about the push" });
    assert.equal(await app.evaluate(`[...document.querySelectorAll('.code-tool.is-waiting button')].some(b => /Zawsze|Always/.test(b.textContent))`), false, "what cannot be undone cannot be allowed for good");
    await app.evaluate(`(() => { const f = document.querySelector('.code-tool.is-waiting .code-ask-note'); f.value = 'not today'; })()`);
    await press(app, "/^(Odrzuć|Decline)$/");
    await app.waitFor(`document.querySelector('.code-question')`, { what: "the question of the agent" });
    await shot(app, "question");
    await app.evaluate(`document.querySelectorAll('.code-question input[type=radio]')[1].click()`);
    await press(app, "/Wyślij odpowiedź|Send the answer/");
    await idle(app);
    const answers = claude.requests.slice(1).map(request => results(request.body)[0]);
    assert.ok(answers[0].is_error && !JSON.stringify(answers[0]).includes("secret"));
    assert.match(answers[1].content, /not today/);
    assert.match(answers[2].content, /not read yet/);
    assert.match(answers[3].content, /text is missing/);
    assert.match(answers[4].content, /cut off/);
    assert.match(answers[5].content, /Answer: Right/);
    assert.equal(fs.existsSync(path.join(folder, "c.md")), false, "a call that was cut off never runs");
    assertOnlyAdded(claude.requests);
  } finally { await app.stop(); await claude.close(); fs.rmSync(outside, { force: true }); }
});

test("the model, the effort and the size of the context are chosen, and a long conversation is summed up", { skip, timeout: 240000 }, async () => {
  const folder = project("code-size", { "a.md": "one\n" });
  const claude = await startFakeClaude((body, number) => {
    if (/Summarize the transcript/.test(JSON.stringify(body.messages.at(-1)))) return { blocks: [text("<summary>They asked for A and B.</summary>")], usage: { output_tokens: 40 } };
    return number === 1 ? { blocks: [text("First answer.")], usage: { cache_read_input_tokens: 90000 } } : { blocks: [text("Later answer.")] };
  });
  const app = await start(claude, { projects: [folder] });
  const choose = async (index, label) => {
    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[${index}].click()`);
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].find(b => ${label}.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: `the choice ${label}` });
  };
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await choose(1, "/Sonnet 5.5/");
    await app.evaluate(`document.querySelector('.code-bar .code-effort').click()`);
    await app.waitFor(`document.activeElement?.classList.contains('code-effort-range') && document.activeElement.value === '1'`, { what: "the effort window opens with the slider on the level in use" });
    const effortWindow = await app.evaluate(`(() => { const menu = document.querySelector('.code-effort-menu'); return { dots: menu.querySelectorAll('.code-effort-dot').length, filled: menu.querySelectorAll('.code-effort-dot.is-filled').length, head: menu.querySelector('.code-effort-head').textContent, about: menu.querySelector('.code-effort-about').textContent, ends: menu.querySelector('.code-effort-ends').textContent }; })()`);
    assert.deepEqual([effortWindow.dots, effortWindow.filled], [5, 2], "Sonnet 5.5 has five levels and works at the medium one");
    assert.match(effortWindow.head, /^(WysiłekŚredni|EffortMedium)$/);
    assert.match(effortWindow.ends, /^(SzybciejMądrzej|FasterSmarter)$/);
    assert.match(effortWindow.about, /Równowaga|balance/);
    await shot(app, "effort");
    await app.evaluate(`document.documentElement.dataset.theme = 'light'`); await app.sleep(300); await shot(app, "effort-light");
    await app.evaluate(`document.documentElement.dataset.contrast = 'high'`); await app.sleep(300); await shot(app, "effort-contrast");
    await app.evaluate(`document.documentElement.dataset.theme = 'dark'; delete document.documentElement.dataset.contrast`);
    await app.key("ArrowRight", "ArrowRight", 39);
    await app.waitFor(`/Duży|High/.test(document.querySelector('.code-bar .code-effort').getAttribute('aria-label')) && document.querySelectorAll('.code-bar .code-effort .code-effort-empty').length === 2 && /Myśli dłużej|Thinks longer/.test(document.querySelector('.code-effort-about').textContent)`, { what: "the arrow sets a higher effort at once and the bars rise" });
    assert.equal(await app.evaluate(`document.querySelector('.code-effort-slider').classList.contains('is-ultra')`), false, "a middle level keeps the marker");
    // The greatest level is "ultra": a rainbow, with no dots and no border of the native range on it.
    await app.key("End", "End", 35);
    await app.waitFor(`/Największy|Greatest/.test(document.querySelector('.code-bar .code-effort').getAttribute('aria-label')) && document.querySelector('.code-effort-slider').classList.contains('is-ultra') && getComputedStyle(document.querySelector('.code-effort-fill'), '::before').opacity === '1'`, { what: "End sets the greatest effort, shown as a rainbow" });
    const ultra = await app.evaluate(`(() => { const slider = document.querySelector('.code-effort-slider'); return { dots: [...slider.querySelectorAll('.code-effort-dot')].map(dot => getComputedStyle(dot).opacity), border: getComputedStyle(slider.querySelector('.code-effort-range')).borderTopWidth }; })()`);
    assert.deepEqual(ultra, { dots: ["0", "0", "0", "0", "0"], border: "0px" }, "no dark dots and no border lie on the rainbow");
    await shot(app, "effort-ultra");
    await app.key("Home", "Home", 36);
    await app.waitFor(`/Mały|Low/.test(document.querySelector('.code-bar .code-effort').getAttribute('aria-label')) && !document.querySelector('.code-effort-slider').classList.contains('is-ultra')`, { what: "Home sets the lowest effort and the rainbow goes" });
    await app.key("Escape", "Escape", 27);
    await app.waitFor(`document.querySelector('.code-effort-menu').hidden && document.activeElement?.classList.contains('code-effort')`, { what: "Escape closes the window and gives the focus back" });
    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[3].click()`);
    await shot(app, "context-menu");
    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[3].click()`);
    await choose(3, "/^100/");
    await write(app, "Do A");
    await idle(app);
    const [first] = claude.requests;
    assert.deepEqual([first.body.model, first.body.output_config.effort], ["claude-sonnet-5-5", "low"]);
    await choose(1, "/Opus 5.5/");
    await write(app, "Do B");
    await idle(app);
    const [, summary, after] = claude.requests;
    assert.equal(summary.body.model, "claude-opus-5-5");
    assert.deepEqual(summary.body.tools, first.body.tools, "the summary is asked for with the same tools, so that the cache is used");
    assert.equal(after.body.messages.length, 1, "the conversation begins again with the summary");
    assert.match(JSON.stringify(after.body.messages[0]), /They asked for A and B/);
    const said = await conversation(app);
    assert.ok(said.includes("First answer.") && said.includes("Later answer."), `what the person sees stays whole: ${said}`);
  } finally { await app.stop(); await claude.close(); }
});

test("sessions come back after a restart, go on where they stopped, and work side by side", { skip, timeout: 300000 }, async () => {
  const folder = project("code-sessions", { "a.md": "one\n" });
  let busy = 0;
  const claude = await startFakeClaude(body => {
    const last = JSON.stringify(body.messages.at(-1));
    if (/slow one/.test(last)) return { blocks: [text("This takes a while and then ends.")], hold: 4000 };
    if (/stop me/.test(last)) return { blocks: [text("Begun and never finished, as it is stopped.")], hold: 20000 };
    if (body.fallbacks) return { status: 400, error: { type: "invalid_request_error", message: "fallbacks: Extra inputs are not permitted" } };
    if (/busy/.test(last) && busy++ === 0) return { status: 529, error: { type: "overloaded_error", message: "busy" } };
    return { blocks: [text(`Answer ${body.messages.length}.`)] };
  });
  let app = await start(claude, { projects: [folder] });
  const rows = () => app.evaluate(`[...document.querySelectorAll('.code-session .side-row > span:nth-child(2)')].map(s => s.textContent)`);
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await write(app, "slow one");
    await app.waitFor(`document.querySelector('.code-answer')`, { what: "the first words" });
    await press(app, "/Nowa sesja|New session/");
    await write(app, "a quick one");
    await app.waitFor(`/Answer 1/.test(document.querySelector('.code-entries').innerText)`, { what: "the second session answers while the first works" });
    assert.deepEqual((await rows()).sort(), ["a quick one", "slow one"]);
    await app.waitFor(`/Agent skończył: slow one|agent has finished: slow one/.test(document.getElementById('appToast')?.innerText ?? '')`, { timeout: 20000, what: "the word that the first one has finished" });
    await shot(app, "two-sessions");

    await write(app, "stop me");
    await app.waitFor(`/Begun/.test(document.querySelector('.code-entries').innerText)`, { what: "the words before the stop" });
    await app.key("Escape", "Escape", 27);
    await idle(app);
    assert.match(await conversation(app), /Przerwano|Stopped/);
    await write(app, "busy now");
    await idle(app);
    const last = claude.requests.at(-1).body;
    assert.ok(last.messages.some(message => message.role === "assistant" && /Begun/.test(JSON.stringify(message))), "the words of the stopped answer stay in the conversation");
    assert.equal(busy, 2, "a busy service is asked again");
    await app.sleep(1200);
    await app.stop();

    app = await start(claude, { reset: false });
    await app.click("#sidebarCodeTab");
    await app.waitFor(`/busy now/.test(document.querySelector('.code-entries').innerText)`, { what: "the session that was shown last" });
    const before = claude.requests.at(-1).body;
    await write(app, "and on");
    await idle(app);
    const now = claude.requests.at(-1).body;
    assert.deepEqual(now.messages.slice(0, before.messages.length), before.messages);
    assert.deepEqual([now.system, now.tools], [before.system, before.tools]);
    await app.evaluate(`document.querySelector('.code-session .code-session-more').click()`);
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-session .pop-menu:not([hidden]) button')].find(b => /Usuń|Delete/.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "the command to delete" });
    await app.waitFor(`document.querySelector('dialog[open]')`, { what: "the question before deleting" });
    await app.evaluate(`document.getElementById('appPromptConfirm').click()`);
    await app.waitFor(`document.querySelectorAll('.code-session').length === 1`, { what: "one session left" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); }
});

test("commands, files named in a message, a plan to approve, a helper, and words said meanwhile", { skip, timeout: 240000 }, async () => {
  const folder = project("code-more", {
    "src/model/order.ts": "export const order = 1;\n", "readme.md": "# R\n", ".claude/commands/check.md": "---\ndescription: Checks a part\n---\nCheck $ARGUMENTS closely.\n",
  });
  const claude = await startFakeClaude(body => {
    const last = body.messages.at(-1), said = JSON.stringify(last);
    if (/look things up/.test(body.system[0].text)) return body.messages.length === 1 ? { blocks: [tool("h1", "find_files", { pattern: "**/*.ts" })] } : { blocks: [text("There is src/model/order.ts:1.")] };
    if (/Check the order closely/.test(said)) return { blocks: [text("Checked.")] };
    if (/Plan it/.test(said)) return { blocks: [tool("p0", "write_file", { path: "x.md", text: "x" }), tool("p1", "present_plan", { plan: "## The plan\n\n1. Write `x.md`" })] };
    if (/approved the plan/.test(said)) return { blocks: [tool("p2", "write_file", { path: "x.md", text: "from the plan\n" }), tool("p3", "explore", { task: "Where is the order?" })] };
    if (/x\.md|There is src/.test(said)) return { blocks: [tool("s1", "run_command", { command: "sleep 2 && echo slept", why: "Wait a moment" })] };
    if (/slept/.test(said)) return { blocks: [text(/also this/.test(said) ? "Heard the rest." : "Heard nothing.")] };
    return { blocks: [text("Seen.")] };
  });
  const app = await start(claude, { projects: [folder] });
  const last = () => claude.requests.at(-1).body.messages.at(-1).content;
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`document.querySelector('.code-folder small')`, { what: "the folder" });
    await app.evaluate(`document.querySelector('.code-field').focus()`);
    await app.type("/che");
    await app.waitFor(`document.querySelector('.code-name[aria-selected=true] b')?.textContent === '/check'`, { what: "the command in the list" });
    await shot(app, "names");
    await app.key("Enter", "Enter", 13);
    await app.type("the order");
    await app.key("Enter", "Enter", 13);
    await idle(app);
    assert.match(last().at(-1).text, /^Check the order closely\.$/);

    await app.type("See @order");
    await app.waitFor(`document.querySelector('.code-name[aria-selected=true] small')?.textContent === 'src/model/order.ts'`, { what: "the file in the list" });
    await app.key("Tab", "Tab", 9);
    await app.key("Enter", "Enter", 13);
    await idle(app);
    assert.ok(last().some(block => /<file path="src\/model\/order.ts">\n1\texport const order/.test(block.text ?? "")), JSON.stringify(last()));

    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[0].click()`);
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].find(b => /planuj|plan/i.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "planning" });
    await write(app, "Plan it");
    await app.waitFor(`document.querySelector('.code-plan h2')?.textContent === 'The plan'`, { what: "the plan" });
    await shot(app, "plan");
    assert.equal(fs.existsSync(path.join(folder, "x.md")), false, "nothing is written while planning");
    await press(app, "/^(Zatwierdź i wykonaj|Approve and carry out)$/");
    await waitUntil(() => fs.existsSync(path.join(folder, "x.md")), { what: "the file of the plan, written without another question" });
    await app.waitFor(`document.querySelector('.code-tool.is-waiting .code-command')`, { what: "the question about the command" });
    await press(app, "/^(Uruchom|Run)$/", ".code-tool.is-waiting");
    await write(app, "also this");
    await idle(app);
    assert.match(await conversation(app), /Heard the rest\./, "what is said meanwhile goes along with the next step");
    assertOnlyAdded(claude.requests.filter(request => !/look things up/.test(request.body.system[0].text)));
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
    if (process.env.E2E_SHOTS) {
      await app.evaluate(`document.documentElement.dataset.theme = 'light'`); await app.sleep(300); await shot(app, "light");
      await app.evaluate(`document.documentElement.dataset.contrast = 'high'`); await app.sleep(300); await shot(app, "contrast");
      await app.evaluate(`delete document.documentElement.dataset.contrast; document.documentElement.dataset.theme = 'dark'`);
      for (const [width, name] of [[1100, "medium"], [820, "narrow"]]) { if (width === 820) await app.click("#sidebarToggle"); await app.send("Emulation.setDeviceMetricsOverride", { width, height: 760, deviceScaleFactor: 1, mobile: false }); await app.sleep(500); await shot(app, name); }
    }
  } finally { await app.stop(); await claude.close(); }
});
