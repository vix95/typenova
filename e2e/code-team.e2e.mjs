// "My team", against the real program: a team is made from a template in its window, one member works on a local model and the
// others on Claude, a check sends the work back, a member asks for permission on the board, the board shows the flow and the log, and it all stays
// after a restart. A second team has a lead that hands work to two members at once.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";
import { giveKey, press, project, shot, start, write } from "./code-steps.mjs";
import { startFakeClaude, text, tool } from "./fake-claude.mjs";
import { startFakeOpenAi, words } from "./fake-providers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const card = name => `[...document.querySelectorAll('.code-providers-dialog .code-provider')].find(c => c.querySelector('b')?.textContent === '${name}')`;
const systemOf = body => (Array.isArray(body.system) ? body.system.map(part => part.text).join("\n") : String(body.system ?? ""));
const toolNames = body => (body.tools ?? []).map(item => item.name ?? item.function?.name);
const lastUser = body => JSON.stringify(body.messages.at(-1).content);

/** A picture in the dark look, and with E2E_SHOTS also in the light one and in high contrast. */
async function looks(app, name) {
  if (!process.env.E2E_SHOTS) return;
  await app.sleep(400);
  await shot(app, name);
  await app.evaluate(`document.documentElement.dataset.theme = 'light'`); await app.sleep(300); await shot(app, `${name}-light`);
  await app.evaluate(`document.documentElement.dataset.contrast = 'high'`); await app.sleep(300); await shot(app, `${name}-contrast`);
  await app.evaluate(`delete document.documentElement.dataset.contrast; document.documentElement.dataset.theme = 'dark'`);
}

/** Chooses an item of the menu that is open. */
const chooseItem = (app, words) => app.waitFor(`(() => { const b = [...document.querySelectorAll('.pop-menu:not([hidden]) button')].find(b => ${words}.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: `the item ${words}` });

/** Makes a team from a template in the window "My team", which is opened from the page "My team". */
async function teamFromTemplate(app, template) {
  if (await app.evaluate(`document.getElementById('teamPage').hidden`)) await app.click("#sidebarTeamTab");
  await app.waitFor(`!document.getElementById('teamPage').hidden && !!document.querySelector('#teamPage .team-choose')`, { what: "the page My team and the choice of the team" });
  assert.equal(await app.evaluate(`document.querySelectorAll('#teamPage .team-start .team-kinds').length`), 0, "the page of the teams has no switch between a coder and a team");
  await app.click(".team-choose");
  await chooseItem(app, "/(utwórz i ustaw|make and set up)/");
  await app.waitFor(`!!document.querySelector('dialog.team-dialog[open]')`, { what: "the window of the teams" });
  await app.click(".team-new");
  await chooseItem(app, template);
  await app.waitFor(`document.querySelectorAll('.team-dialog .team-member').length >= 3`, { what: "the members of the template" });
}

const teamDone = app => app.waitFor(`/(Skończył pracę|Has finished)/.test(document.querySelector('.team-now')?.textContent ?? '')`, { timeout: 60000, what: "the team to finish" })
  .catch(async error => { await shot(app, "team-failed"); console.log(await app.evaluate(`document.querySelector('.code-entries')?.innerText + '\\n---\\n' + document.querySelector('.team-board')?.innerText`)); throw error; });

test("a team of a local and two Claude members works one after another, a check sends the work back, and it stays after a restart", { skip, timeout: 300000 }, async () => {
  const folder = project("code-team", { "a.md": "one\n" });
  let reviews = 0, codes = 0;
  const claude = await startFakeClaude(body => {
    const system = systemOf(body);
    if (/You are (Coder|Programista)/.test(system)) {
      if (body.messages.at(-1).content.some(block => block.type === "tool_result")) return { blocks: [text(codes === 1 ? "Wrote plan.md with the plan." : "Renamed the heading.")] };
      codes++;
      return codes === 1 ? { blocks: [tool("w1", "write_file", { path: "plan.md", text: "# Plan\n" })] } : { blocks: [tool("w2", "edit_file", { path: "plan.md", old_text: "# Plan", new_text: "# The plan" })] };
    }
    if (/You are (Reviewer|Recenzent)/.test(system)) { reviews++; return { blocks: [text(reviews === 1 ? "Looked at plan.md.\nVERDICT: SEND BACK the heading should say The plan" : "Good now.\nVERDICT: PASS")] }; }
    return { blocks: [text("Nothing for me.")] };
  });
  const local = await startFakeOpenAi(["qwen2.5-coder-7b-instruct"], async () => ({ deltas: [words("Idea: write plan.md with a heading.")] }));
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[1].click()`);
    await chooseItem(app, "/^(Dostawcy modeli|Model providers)…$/");
    await app.waitFor(`!!${card("LM Studio")}`, { what: "the card of LM Studio" });
    await app.evaluate(`${card("LM Studio")}.querySelector('[role=switch]').click()`);
    await app.evaluate(`(() => { const input = ${card("LM Studio")}.querySelector('input[type=url]'); input.value = '${local.url}'; input.dispatchEvent(new Event('change')); })()`);
    await app.waitFor(`/(Gotowy, modele|Ready, models): 1$/.test(${card("LM Studio")}.querySelector('.code-provider-state').textContent)`, { what: "the models of LM Studio" });
    await press(app, "/^(Gotowe|Done)$/", ".code-providers-dialog");

    await teamFromTemplate(app, "/(Pomysł → Kod → Recenzja|Idea → Code → Review)/");
    await app.evaluate(`document.querySelector('.team-dialog .team-member .team-model').click()`);
    await chooseItem(app, "/qwen2.5-coder/");
    await app.waitFor(`/qwen2.5-coder/.test(document.querySelector('.team-dialog .team-member .team-model').textContent)`, { what: "the local model of the first member" });
    await app.waitFor(`!!document.querySelector('.team-dialog .team-ready')`, { what: "the team ready" });
    await looks(app, "team-dialog");
    await press(app, "/^(Gotowe|Done)$/", ".team-dialog");
    await app.waitFor(`/(Po kolei|One after another):/.test(document.querySelector('.team-start').textContent)`, { what: "the summary of the team" });
    await looks(app, "team-start");

    await write(app, "Add a plan file");
    await app.waitFor(`!!document.querySelector('.team-board .code-tool.is-waiting')`, { timeout: 30000, what: "the question of the coder on the board" });
    assert.match(await app.evaluate(`document.querySelector('.team-now').textContent`), /(Czeka na Twoją zgodę|Waits for your permission): (Programista|Coder)/);
    assert.match(await app.evaluate(`document.querySelector('.team-inside .code-status b')?.textContent ?? ''`), /^(Programista|Coder)$/, "the member is named in bold in its state");
    assert.match(await app.evaluate(`document.querySelector('.team-inside .code-status').textContent`), /(czeka na Twoją decyzję|waits for your decision)/);
    assert.match(await app.evaluate(`document.querySelector('.team-inside .code-scroll').getAttribute('aria-label')`), /^(Rozmowa|Conversation): (Programista|Coder)$/);
    assert.equal(await app.evaluate(`document.getElementById('teamCount').textContent`), (await app.evaluate(`document.documentElement.lang`)) === "en" ? "waits" : "czeka");
    assert.equal(await app.evaluate(`document.getElementById('codeCount').textContent`), "", "the count of Code is only of the sessions of the coder");
    await looks(app, "team-ask");
    await press(app, "/^(Zezwól|Allow)$/", ".team-board .code-tool.is-waiting");
    await app.waitFor(`/# The plan/.test(document.querySelector('.team-board .code-tool.is-waiting')?.innerText ?? '')`, { timeout: 30000, what: "the second question, after the work was sent back" });
    await press(app, "/^(Zezwól|Allow)$/", ".team-board .code-tool.is-waiting");
    await teamDone(app);

    assert.equal(fs.readFileSync(path.join(folder, "plan.md"), "utf8"), "# The plan\n");
    const [thinker] = local.chats();
    assert.match(thinker.body.messages[0].content, /You are (Pomysłodawca|Thinker)/);
    assert.ok(!toolNames(thinker.body).includes("edit_file") && !toolNames(thinker.body).includes("run_command"), "a member that only reads gets no tools that change");
    const coder = claude.requests.filter(request => /You are (Coder|Programista)/.test(systemOf(request.body)));
    assert.ok(toolNames(coder[0].body).includes("run_command"));
    assert.match(lastUser(coder[0].body), /Idea: write plan.md/, "the coder gets what the thinker wrote");
    assert.ok(coder.some(request => /sent back by a check[\s\S]*heading should say The plan/.test(lastUser(request.body))), "the coder is told why the work came back");
    const reviewer = claude.requests.find(request => /You are (Reviewer|Recenzent)/.test(systemOf(request.body)));
    assert.ok(!toolNames(reviewer.body).includes("write_file"));
    assert.match(lastUser(reviewer.body), /VERDICT: PASS/);
    const board = await app.evaluate(`document.querySelector('.team-board').innerText`);
    assert.match(board, /(Odesłania|Send-backs)\s*1\/2/);
    assert.match(board, /(odsyła pracę do kroku 2|sends the work back to step 2)/);
    assert.equal(await app.evaluate(`document.querySelectorAll('.team-flow-row.is-done').length`), 3);
    assert.match(await app.evaluate(`document.querySelector('.code-entries').innerText`), /(Recenzent|Reviewer)[\s\S]*Good now/);
    await app.click(".team-flow-row:first-child .team-flow-open");
    await app.waitFor(`/Idea: write plan.md/.test(document.querySelector('.team-inside').innerText)`, { what: "the conversation of the first member" });
    assert.match(await app.evaluate(`document.querySelector('.team-inside .code-answer-name')?.textContent ?? ''`), /^(Pomysłodawca|Thinker)$/, "an answer of a member is signed with its name");
    assert.equal(await app.evaluate(`getComputedStyle(document.querySelector('.team-inside .code-answer-name')).fontWeight`), "700");
    await looks(app, "team-board");
    assert.match(await app.evaluate(`document.querySelector('#teamPage .code-sessions').innerText`), /Add a plan file/);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`!document.getElementById('codePage').hidden && !!document.querySelector('#codePage .code-sessions')`, { what: "the Code page" });
    assert.doesNotMatch(await app.evaluate(`document.querySelector('#codePage .code-sessions').innerText`), /Add a plan file/, "a session of a team is not on the Code page");

    // The session is written a moment after it changed.
    await app.sleep(1500);
    await app.evaluate(`location.reload()`);
    await app.sleep(1500);
    await app.ready();
    await app.click("#sidebarTeamTab");
    await app.waitFor(`/(Skończył pracę|Has finished)/.test(document.querySelector('.team-now')?.textContent ?? '')`, { what: "the board after a restart" });
    assert.equal(await app.evaluate(`document.querySelectorAll('.team-flow-row.is-done').length`), 3);
    await app.click(".team-flow-row:nth-child(2) .team-flow-open");
    await app.waitFor(`/Renamed the heading/.test(document.querySelector('.team-inside').innerText)`, { what: "the conversation of a member after a restart" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); await local.close(); }
});

test("a lead hands work to two members at once and sums up what they gave back", { skip, timeout: 240000 }, async () => {
  const folder = project("code-team-lead", { "a.md": "one\n" });
  const claude = await startFakeClaude(body => {
    const system = systemOf(body), results = body.messages.at(-1).content.filter?.(block => block.type === "tool_result") ?? [];
    if (/You are (Kierownik|Lead)\b/.test(system)) {
      if (results.length) return { blocks: [text(`Summary: ${results.map(block => block.content).join(" | ")}`)] };
      const analyst = /Kierownik/.test(system) ? "Analityk" : "Analyst";
      return { blocks: [tool("d1", "delegate", { member: analyst, task: "Find the notes" }), tool("d2", "delegate", { member: "Tester", task: "Run the tests" })] };
    }
    if (/You are (Analityk|Analyst)/.test(system)) return { blocks: [text("Found a.md.")] };
    if (/You are Tester/.test(system)) return { blocks: [text("The tests pass.")] };
    return { blocks: [text("?")] };
  });
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    // "Cancel" puts the teams back as they were when the window opened, after asking.
    await app.click("#sidebarTeamTab");
    await app.waitFor(`!!document.querySelector('#teamPage .team-choose')`, { what: "the choice of the team" });
    await app.click(".team-choose");
    await chooseItem(app, "/(utwórz i ustaw|make and set up)/");
    await app.click(".team-new");
    await chooseItem(app, "/(Pusty zespół|An empty team)/");
    await app.waitFor(`document.querySelectorAll('.team-dialog .team-list .side-row').length === 1`, { what: "the new team in the list" });
    const actions = await app.evaluate(`[...document.querySelectorAll('.team-dialog .dialog-actions button')].map(b => b.textContent).join('|')`);
    assert.match(actions, /^(Anuluj|Cancel)\|(Gotowe|Done)$/, "Cancel stands beside Done");
    await looks(app, "team-cancel");
    await press(app, "/^(Anuluj|Cancel)$/", ".team-dialog");
    await press(app, "/^(Odrzuć|Discard)$/", "dialog[open]");
    await app.waitFor(`!document.querySelector('dialog.team-dialog')`, { what: "the window closed" });
    assert.match(await app.evaluate(`document.querySelector('#teamPage .team-choose').textContent`), /(Utwórz pierwszy zespół|Make your first team)/, "the team made in the window is gone");
    await teamFromTemplate(app, "/(Kierownik i trzech specjalistów|A lead and three specialists)/");
    await press(app, "/^(Gotowe|Done)$/", ".team-dialog");
    await app.waitFor(`/(Kierownik|Lead): /.test(document.querySelector('.team-start')?.textContent ?? '')`, { what: "the summary of the team" });
    await write(app, "Check the project");
    await teamDone(app);

    const lead = claude.requests.filter(request => /You are (Kierownik|Lead)\b/.test(systemOf(request.body)));
    assert.equal(lead.length, 2);
    assert.ok(toolNames(lead[0].body).includes("delegate"), "the lead has the tool to hand work over");
    assert.match(lastUser(lead[1].body), /Found a\.md\.[\s\S]*The tests pass\./);
    const others = claude.requests.filter(request => /You are (Analityk|Analyst|Tester)/.test(systemOf(request.body)));
    assert.equal(others.length, 2);
    assert.ok(others.every(request => !toolNames(request.body).includes("delegate")), "only the lead hands work over");
    assert.match(lastUser(others[0].body), /<task-of-the-person>\\nCheck the project/);
    assert.match(await app.evaluate(`document.querySelector('.code-entries').innerText`), /Summary: Found a\.md\. \| The tests pass\./);
    const log = await app.evaluate(`document.querySelector('.team-log').innerText`);
    assert.match(log, /→ (Analityk|Analyst): Find the notes/);
    assert.match(log, /→ Tester: Run the tests/);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); }
});
