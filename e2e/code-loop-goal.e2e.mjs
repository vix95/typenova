// /goal and /loop on the "Code" page against the real program: a goal checked after every turn by a separate request until it holds, a goal taken away
// while the agent works, a loop with a fixed interval stopped by the person, and a loop whose next round the agent chooses with schedule_wakeup.
// The Claude API is played by a server on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists } from "./harness.mjs";
import { conversation, giveKey, idle, project, shot, start, write } from "./code-steps.mjs";
import { startFakeClaude, text, tool } from "./fake-claude.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const isCheck = body => body.system?.[0]?.text.startsWith("You check whether a goal has been reached");
const lastWords = body => body.messages.at(-1).content.filter(block => block.type === "text").map(block => block.text).join("\n");
const chips = "[...document.querySelectorAll('.code-loop-chip')].filter(b => b.getBoundingClientRect().height > 0).map(b => b.textContent)";
const userLabels = "[...document.querySelectorAll('.code-user-via')].map(s => s.textContent)";

test("a goal is checked after every turn until it holds, and it can be taken away while the agent works", { skip, timeout: 240000 }, async () => {
  const folder = project("code-goal", { "a.md": "one\n" });
  let checks = 0;
  const claude = await startFakeClaude(async body => {
    if (isCheck(body)) {
      checks++;
      return { blocks: [text(checks === 1 ? '{"verdict": "not_met", "reason": "No test run is shown."}' : '{"verdict": "met", "reason": "The tests ran and 3 passed."}')] };
    }
    const words = lastWords(body);
    if (words.includes("The goal is not reached yet")) return { blocks: [text(words.includes("build is green") ? "Building slowly." : "Ran the tests: 3 passing.")], hold: words.includes("build is green") ? 8000 : 0 };
    return { blocks: [text("Working on the goal.")] };
  });
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await write(app, "/goal all tests pass");
    await app.waitFor(`/(Cel osiągnięty|The goal is reached)/.test(document.querySelector('.code-entries').innerText)`, { timeout: 40000, what: "the goal to be reached" });
    await idle(app);

    const agent = claude.requests.filter(request => !isCheck(request.body)), judged = claude.requests.filter(request => isCheck(request.body));
    assert.equal(judged.length, 2, "one check after each turn");
    assert.equal(agent.length, 2, "the agent went on once, after the goal was not reached");
    assert.match(lastWords(agent[0].body), /The person set a goal with \/goal\. Work until this condition holds: all tests pass/);
    assert.match(lastWords(agent[1].body), /The check of the transcript says: No test run is shown\./);
    assert.equal(judged[0].body.model, "claude-haiku-5-5", "the cheapest model checks");
    assert.equal(judged[0].body.tools, undefined, "the check has no tools");
    assert.match(judged[1].body.messages[0].content[0].text, /<goal>\nall tests pass\n<\/goal>[\s\S]*Agent: Ran the tests: 3 passing\./);
    const said = await conversation(app);
    assert.match(said, /(Cel jeszcze nie osiągnięty|The goal is not reached yet): No test run is shown\./);
    assert.match(said, /(Cel osiągnięty|The goal is reached) \(.*\): The tests ran and 3 passed\./);
    assert.deepEqual(await app.evaluate(userLabels), [await app.evaluate(`document.documentElement.lang === 'pl' ? 'Cel' : 'Goal'`)]);
    assert.deepEqual(await app.evaluate(chips), [], "no chip once the goal is reached");

    // A second goal: the chip shows it, /goal tells how it goes, and /goal clear takes it away while the agent works; no check follows.
    checks = 0;
    claude.requests.length = 0;
    await write(app, "/goal the build is green");
    await app.waitFor(`${chips}.length === 1`, { what: "the chip of the goal" });
    assert.match((await app.evaluate(chips))[0], /^(Cel|Goal) · (tury|turns): \d$/);
    await app.waitFor(`/(Cel jeszcze nie osiągnięty|The goal is not reached yet)/.test([...document.querySelectorAll('.code-entries .code-note')].at(-1)?.textContent ?? '')`, { timeout: 40000, what: "the first check of the second goal" });
    await shot(app, "goal");
    await write(app, "/goal");
    await app.waitFor(`/(Cel|Goal): the build is green\\. (Od|For) \\d+ min/.test(document.querySelector('.code-entries').innerText)`, { what: "the state of the goal" });
    await write(app, "/goal clear");
    await app.waitFor(`/(Cel zdjęty|The goal is taken away)/.test(document.querySelector('.code-entries').innerText)`, { what: "the goal taken away" });
    await idle(app);
    assert.equal(claude.requests.filter(request => isCheck(request.body)).length, 1, "no check after the goal was taken away");
    assert.deepEqual(await app.evaluate(chips), []);
    await write(app, "/goal");
    await app.waitFor(`/(nie ma celu|There is no goal)/.test(document.querySelector('#appToast')?.textContent ?? '')`, { what: "the toast that there is no goal" });
  } finally { await app.stop(); await claude.close(); }
});

test("a loop runs its first round at once, can be stopped, and without an interval the agent chooses its next round", { skip, timeout: 240000 }, async () => {
  const folder = project("code-loop", { "a.md": "one\n" });
  let rounds = 0;
  const claude = await startFakeClaude(async body => {
    const last = body.messages.at(-1).content;
    if (last.some(block => block.type === "tool_result")) return { blocks: [text("Round one is done.")] };
    const words = lastWords(body);
    if (words.includes("check the queue")) return { blocks: [text("The queue is empty.")] };
    rounds++;
    if (rounds === 1) return { blocks: [text("The build runs."), tool("w1", "schedule_wakeup", { minutes: 1, reason: "the build takes a minute" })] };
    return { blocks: [text("The build is done, nothing left to watch.")] };
  });
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");

    // A fixed interval: the first round now, then the chip says when the next one comes; /loop tells, /loop stop ends it.
    await write(app, "/loop 5m check the queue");
    await idle(app);
    assert.match(lastWords(claude.requests[0].body), /This message comes from \/loop: it is sent again every 5 minutes\./);
    assert.match(lastWords(claude.requests[0].body), /check the queue$/);
    await app.waitFor(`${chips}.length === 1 && /^(Pętla|Loop) · (następna|next) \\d/.test(${chips}[0])`, { what: "the chip with the next round" });
    let said = await conversation(app);
    assert.match(said, /(Pętla co 5 min|A loop every 5 min): check the queue\./);
    assert.deepEqual(await app.evaluate(userLabels), [await app.evaluate(`document.documentElement.lang === 'pl' ? 'Pętla' : 'Loop'`)]);
    await shot(app, "loop");
    await write(app, "/loop");
    await app.waitFor(`/(Rundy|Rounds): 1, /.test(document.querySelector('.code-entries').innerText)`, { what: "the state of the loop" });
    await write(app, "/loop stop");
    await app.waitFor(`/(Pętla zatrzymana|The loop is stopped)\\./.test(document.querySelector('.code-entries').innerText)`, { what: "the loop stopped" });
    assert.deepEqual(await app.evaluate(chips), []);
    assert.equal(claude.requests.length, 1, "nothing was sent for the commands");

    // Without an interval: the agent chooses a minute with schedule_wakeup; the round after it does not choose, and the loop ends.
    await write(app, "/loop watch the build");
    await idle(app);
    assert.match(lastWords(claude.requests[1].body), /schedule_wakeup \(1 to 60 minutes\)/);
    said = await conversation(app);
    assert.match(said, /(Następna runda pętli za 1 min|Next round of the loop in 1 min)/);
    assert.equal(claude.requests[2].body.messages.at(-1).content.find(block => block.type === "tool_result")?.content, "The next round begins 1 minutes after this one ends.");
    await app.waitFor(`${chips}.length === 1`, { what: "the chip of the loop" });
    await app.waitFor(`/(Agent nie wyznaczył kolejnej rundy|The agent did not set another round)/.test(document.querySelector('.code-entries').innerText)`, { timeout: 90000, what: "the second round and the end of the loop" });
    assert.equal(rounds, 2);
    assert.deepEqual(await app.evaluate(chips), []);
  } finally { await app.stop(); await claude.close(); }
});
