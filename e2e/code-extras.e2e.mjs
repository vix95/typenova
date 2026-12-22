// The "Code" page with what a project adds to it, against the real program: a real MCP server, real hooks and a real copy of the repository. The Claude API is played by a server on this computer.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, readText } from "./harness.mjs";
import { git, ignorableProblem, waitUntil } from "./helpers.mjs";
import { conversation, giveKey, idle, press, project, results, shot, start, write } from "./code-steps.mjs";
import { startFakeClaude, text, tool } from "./fake-claude.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";

/** A server with one tool that counts the letters of a word and says where it runs. */
const SERVER = `
const say = message => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
require("readline").createInterface({ input: process.stdin }).on("line", line => {
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") say({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "words", version: "1" } } });
  if (method === "tools/list") say({ id, result: { tools: [{ name: "count", description: "Counts letters", inputSchema: { type: "object", properties: { word: { type: "string" } }, required: ["word"] } }] } });
  if (method === "tools/call") say({ id, result: { content: [{ type: "text", text: params.arguments.word.length + " letters in " + process.cwd() }] } });
});`;
/** Refuses to write b.md, has a word for the beginning, and holds the agent once at the end. */
const HOOK = `
let said = ""; process.stdin.on("data", part => { said += part; }).on("end", () => {
  const event = JSON.parse(said);
  if (event.hook_event_name === "SessionStart") console.log("The word of the day is heron.");
  if (event.hook_event_name === "PreToolUse" && event.tool_input.file_path.endsWith("b.md")) { console.error("b.md is not to be written"); process.exit(2); }
  if (event.hook_event_name === "Stop" && !event.stop_hook_active) { console.error("say goodbye"); process.exit(2); }
});`;
const run = { type: "command", command: "node hook.cjs" };
const SETTINGS = { hooks: { SessionStart: [{ hooks: [run] }], PreToolUse: [{ matcher: "Write|Edit", hooks: [run] }], Stop: [{ hooks: [run] }] } };

/** Clicks the switch of the server or hook with this name and waits until it has an answer. */
async function flip(app, name) {
  const row = `[...document.querySelectorAll('.code-extra')].find(r => r.querySelector('b').textContent.startsWith('${name}'))`;
  await app.waitFor(`!!(${row})`, { what: `${name} in the window` });
  assert.equal(await app.evaluate(`${row}.querySelector('input').checked`), false, `${name} is off until it is switched on`);
  await app.evaluate(`${row}.querySelector('input').click()`);
  await app.waitFor(`!${row}.querySelector('input').disabled`, { timeout: 60000, what: `the answer of ${name}` });
  return app.evaluate(`({ on: ${row}.querySelector('input').checked, state: ${row}.querySelector('.code-extra-state').textContent })`);
}

test("a server, hooks and a copy of the repository are switched on and work together", { skip, timeout: 300000 }, async () => {
  const folder = project("code-extras", { "a.md": "one\n", "server.cjs": SERVER, "hook.cjs": HOOK, ".claude/settings.json": JSON.stringify(SETTINGS), ".gitignore": ".mcp.json\n" });
  git(folder, "add", ".");
  git(folder, "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "First");
  const claude = await startFakeClaude((_body, number) => [
    { blocks: [tool("m1", "mcp__words__count", { word: "heron" })] },
    { blocks: [tool("m2", "mcp__words__count", { word: "owl" })] },
    { blocks: [tool("w1", "write_file", { path: "b.md", text: "x" })] },
    { blocks: [tool("w2", "write_file", { path: "c.md", text: "from the copy\n" })] },
    { blocks: [text("Written: `c.md:1`.")] },
    { blocks: [text("Goodbye.")] },
    { blocks: [tool("m3", "mcp__words__count", { word: "wren" })] },
  ][number - 1] ?? { blocks: [text("Nothing more.")] });
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`document.querySelector('.code-folder small')?.textContent === 'main'`, { what: "the folder with its branch" });
    await press(app, "/Serwery MCP i hooki|MCP servers and hooks/");
    await app.waitFor(`document.querySelector('.code-extras-dialog[open] .code-extra-add')`, { what: "the window of the extras" });
    for (const [index, value] of [[0, "broken"], [1, "node nothing-here.js"]]) await app.evaluate(`document.querySelectorAll('.code-extra-add > input')[${index}].value = ${JSON.stringify(value)}`);
    await press(app, "/Dodaj serwer|Add the server/", ".code-extras-dialog");
    const broken = await flip(app, "broken");
    assert.equal(broken.on, false, "a server that does not work stays off");
    assert.match(broken.state, /nothing-here/, "and says why");
    for (const [index, value] of [[0, "words"], [1, "node server.cjs"]]) await app.evaluate(`document.querySelectorAll('.code-extra-add > input')[${index}].value = ${JSON.stringify(value)}`);
    await press(app, "/Dodaj serwer|Add the server/", ".code-extras-dialog");
    const words = await flip(app, "words");
    assert.ok(words.on && /: 1$/.test(words.state), words.state);
    for (const name of ["SessionStart", "PreToolUse", "Stop"]) assert.equal((await flip(app, name)).on, true);
    await shot(app, "extras");
    if (process.env.E2E_SHOTS) { await app.evaluate(`document.documentElement.dataset.theme = 'light'`); await app.sleep(300); await shot(app, "extras-light"); await app.evaluate(`document.documentElement.dataset.theme = 'dark'`); }
    await press(app, "/^(Gotowe|Done)$/", ".code-extras-dialog");
    await press(app, "/Osobna kopia|Own copy/");
    assert.equal(await app.evaluate(`[...document.querySelectorAll('.code-bar .code-choice')].find(b => /Osobna kopia|Own copy/.test(b.textContent)).getAttribute('aria-pressed')`), "true");
    await shot(app, "extras-new");

    await write(app, "Count the word");
    await app.waitFor(`/words/.test(document.querySelector('.code-tool.is-waiting')?.innerText ?? '')`, { timeout: 60000, what: "the question about the tool of the server" });
    await shot(app, "extras-ask");
    await press(app, "/Zawsze zezwalaj na to narzędzie|Always allow this tool/");
    await app.waitFor(`document.querySelector('.code-tool.is-waiting .code-diff')`, { timeout: 60000, what: "the question about c.md" });
    await press(app, "/^(Zezwól|Allow)$/");
    await idle(app);
    await shot(app, "extras-done");

    const { requests } = claude, asked = requests.map(request => request.body);
    assert.equal(requests.length, 6);
    assert.ok(asked[0].tools.some(item => item.name === "mcp__words__count") && !asked[0].tools.some(item => /broken/.test(item.name)));
    assert.match(JSON.stringify(asked[0].messages[0]), /word of the day is heron/);
    const copy = /5 letters in (.+)$/m.exec(results(asked[1])[0].content[0].text)[1];
    assert.match(copy, /worktrees/, "the server runs in the copy");
    assert.match(results(asked[2])[0].content[0].text, /^3 letters/, "what is allowed for good is not asked about again");
    assert.ok(results(asked[3])[0].is_error && /b\.md is not to be written/.test(results(asked[3])[0].content));
    assert.match(JSON.stringify(asked[5].messages.at(-1)), /say goodbye/, "the hook held the agent at the end");
    assert.match(await conversation(app), /Goodbye\./);
    assert.equal(readText(path.join(copy, "c.md")), "from the copy\n");
    assert.deepEqual(["b.md", "c.md"].filter(name => fs.existsSync(path.join(folder, name)) || (name === "b.md" && fs.existsSync(path.join(copy, name)))), [], "the folder of the person stays as it was");
    assert.match(git(copy, "rev-parse", "--abbrev-ref", "HEAD").trim(), /^code\/count-the-word-/);

    await app.waitFor(`document.querySelector('.code-answer .code-place')`, { what: "the new file as a place to open" });
    assert.equal(await app.evaluate(`document.querySelector('.code-side .code-file small')?.textContent ?? ''`), "", "a file of the copy has its short name");
    await app.evaluate(`document.querySelector('.code-answer .code-place').click()`);
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('from the copy')`, { what: "a file of the copy in the editor" });
    await app.click("#sidebarCodeTab");

    // A server that was switched off is off for a session that has begun too.
    await app.evaluate(`[...document.querySelectorAll('.code-head .menu-holder > button')].at(-1).click()`);
    await press(app, "/Serwery MCP i hooki|MCP servers and hooks/", ".code-head .pop-menu:not([hidden])");
    await app.waitFor(`(() => { const row = [...document.querySelectorAll('.code-extra')].find(r => r.querySelector('b').textContent === 'words'); if (!row) return false; row.querySelector('input').click(); return true; })()`, { what: "the switch of the server" });
    await app.waitFor(`[...document.querySelectorAll('.code-extra input')].every(input => !input.disabled)`, { what: "the server to end" });
    await press(app, "/^(Gotowe|Done)$/", ".code-extras-dialog");
    await write(app, "And again");
    await idle(app);
    assert.match(results(requests[7].body)[0].content, /switched the server words off/);

    // What is not committed keeps the copy; once it is, the copy goes with the session and the branch stays.
    const erase = async () => {
      await app.evaluate(`document.querySelector('.code-session .code-session-more').click()`);
      await press(app, "/^(Usuń|Delete)/", ".code-session .pop-menu:not([hidden])");
      await app.waitFor(`document.querySelector('dialog[open]')`, { what: "the question before deleting" });
      await app.evaluate(`document.getElementById('appPromptConfirm').click()`);
      await app.waitFor(`document.querySelectorAll('.code-session').length === 0`, { what: "the list without the session" });
    };
    git(copy, "add", ".");
    git(copy, "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "Second");
    await erase();
    await waitUntil(() => !fs.existsSync(copy), { what: "the copy to go" });
    assert.match(git(folder, "branch", "--list", "code/*"), /count-the-word/);

    await press(app, "/Osobna kopia|Own copy/");
    await write(app, "Once more");
    await idle(app);
    let second;
    await waitUntil(() => { second = git(folder, "worktree", "list").split("\n").map(line => /^(\S*worktrees\S*)/.exec(line)?.[1]).find(Boolean); return !!second; }, { what: "the copy of the second session" });
    fs.writeFileSync(path.join(second, "kept.md"), "x");
    await erase();
    await app.waitFor(`/zostaje|stays/.test(document.getElementById('appToast')?.innerText ?? '')`, { what: "the word that the copy stays" });
    assert.ok(fs.existsSync(path.join(second, "kept.md")));
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); }
});
