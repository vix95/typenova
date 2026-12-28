import test from "node:test";
import assert from "node:assert/strict";

const load = name => import(`../.test-build/agent/${name}.js`);

test("the offered models are those of the account, with the size the service tells, and new ones after them", async () => {
  const m = await load("agent-model");
  assert.equal(m.offeredModels(null).length, m.AGENT_MODELS.length, "without an answer the list of the program is used");
  const yes = { supported: true };
  const offered = m.offeredModels([
    { id: "claude-sonnet-5-5", max_input_tokens: 500000 },
    { id: "claude-next-9", display_name: "Claude Next 9", max_input_tokens: 2000000, capabilities: { thinking: { types: { adaptive: yes } }, effort: { supported: true, low: yes, high: yes, max: { supported: false } } } },
    { id: "claude-old-1", max_input_tokens: 200000, capabilities: { thinking: { types: { adaptive: { supported: false } } }, effort: yes } },
  ]);
  assert.deepEqual(offered.map(item => item.id), ["claude-sonnet-5-5", "claude-next-9"]);
  assert.equal(offered[0].context, 500000);
  assert.deepEqual([offered[1].label, offered[1].efforts, offered[1].price], ["Claude Next 9", ["low", "high"], null]);
});

test("an effort and a size the model does not have become the nearest it has", async () => {
  const m = await load("agent-model");
  const old = m.agentModel("claude-opus-4-6");
  assert.equal(m.validEffort(old, "xhigh"), "high");
  assert.equal(m.validEffort(old, "max"), "max");
  assert.equal(m.validEffort(old, "nonsense"), old.effort);
  const small = { ...old, context: 200000 };
  assert.deepEqual(m.contextSizes(small), [100000, 200000]);
  assert.equal(m.validContext(small, 1000000), 200000);
  assert.ok(m.compactAt(old, 1000000) + m.MAX_OUTPUT < 1000000, "there is room for an answer");
  assert.ok(m.compactAt(old, 200000) < 200000);
});

test("the cost counts what came from the cache, was written to it and was written by the model", async () => {
  const m = await load("agent-model");
  const opus = m.agentModel("claude-opus-5-5");
  const usage = { input_tokens: 1e6, cache_creation_input_tokens: 1e6, cache_read_input_tokens: 1e6, output_tokens: 1e6, server_tool_use: { web_search_requests: 2 } };
  assert.ok(Math.abs(m.costOf(opus, usage) - (4 + 5 + .2 + 20 + .02)) < 1e-9);
  assert.equal(m.contextOf(usage), 4e6);
});

test("a request asks only for what its model takes", async () => {
  const m = await load("agent-model");
  const parts = { effort: "high", system: "rules", tools: [], messages: [] };
  const opus = m.requestBody({ ...parts, model: m.agentModel("claude-opus-5-5") });
  assert.equal(opus.body.fallbacks, "default");
  assert.equal(opus.body.thinking.display, "updates");
  assert.ok(opus.betas.includes("server-side-fallback-2026-07-01"));
  const sonnet = m.requestBody({ ...parts, model: m.agentModel("claude-sonnet-4-6"), container: "c1" });
  assert.equal("fallbacks" in sonnet.body, false);
  assert.equal(sonnet.body.thinking.display, "summarized");
  assert.equal(sonnet.body.container, "c1");
  for (const name of ["temperature", "top_p", "tool_choice"]) assert.equal(name in opus.body, false);
});

test("a request that is refused for an extra is made again without it", async () => {
  const m = await load("agent-model");
  const messages = [{ role: "user", content: [{ type: "text", text: "a" }] }, { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "1", name: "x", input: {} }] }, { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "s" }] }];
  const request = m.requestBody({ model: m.agentModel("claude-opus-5-5"), effort: "high", system: "rules", tools: [1], messages });
  const plain = m.plainRequest(request, true);
  assert.deepEqual([plain.betas, "fallbacks" in plain.body, "block_binding" in plain.body.thinking], [[], false, false]);
  assert.deepEqual([plain.body.messages, plain.body.tools, plain.body.output_config], [messages, [1], { effort: "high" }]);
  assert.deepEqual(m.plainRequest(request, false).body.messages.map(message => message.content.map(block => block.type)), [["text"], ["tool_use"]]);
  assert.equal(messages[1].content.length, 2, "the conversation itself is not touched");
  assert.equal(m.refusedExtra("fallbacks: Extra inputs are not permitted"), "extra");
  assert.equal(m.refusedExtra("Unexpected value(s) `x` for the `anthropic-beta` header"), "extra");
  assert.equal(m.refusedExtra("messages.5.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation."), "thought");
  assert.equal(m.refusedExtra("messages: at least one message is required"), null);
});

const feed = async events => { const s = await load("stream-model"), answer = s.newAnswer(); for (const event of events) s.addEvent(answer, JSON.stringify(event)); return { s, answer }; };

test("an answer is put together from its events", async () => {
  const { s, answer } = await feed([
    { type: "message_start", message: { model: "claude-x", usage: { input_tokens: 10, cache_read_input_tokens: 5 } } },
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hm" } },
    { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hel" } },
    { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "lo" } },
    { type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "t1", name: "read_file", input: {} } },
    { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"path":' } },
    { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '"a.ts"}' } },
    { type: "content_block_stop", index: 2 },
    { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 7 } },
    { type: "message_stop" },
  ]);
  assert.deepEqual(s.keptBlocks(answer), [{ type: "thinking", thinking: "hm", signature: "sig" }, { type: "text", text: "Hello" }, { type: "tool_use", id: "t1", name: "read_file", input: { path: "a.ts" } }]);
  assert.deepEqual(s.toolCalls(answer), [{ id: "t1", name: "read_file", input: { path: "a.ts" } }]);
  assert.deepEqual([answer.stop, answer.done, answer.usage], ["tool_use", true, { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 }]);
  assert.deepEqual(s.stoppedBlocks(answer), [{ type: "text", text: "Hello" }], "of a stopped answer only the words are kept");
});

test("an input that was cut off is never taken for a whole one", async () => {
  const { s, answer } = await feed([
    { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: "write_file", input: {} } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"path":"a","text":"half' } },
    { type: "content_block_stop", index: 0 },
  ]);
  assert.deepEqual(s.toolCalls(answer), [{ id: "t1", name: "write_file", input: {}, broken: '{"path":"a","text":"half' }]);
});

test("after another model took over, the thoughts and calls of the first one are not sent back", async () => {
  const { s, answer } = await feed([
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "a" } },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "begun" } },
    { type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "t0", name: "x", input: {} } },
    { type: "content_block_start", index: 3, content_block: { type: "fallback", from: { model: "a" }, to: { model: "b" } } },
    { type: "content_block_start", index: 4, content_block: { type: "thinking", thinking: "", signature: "b" } },
    { type: "content_block_start", index: 5, content_block: { type: "text", text: "  " } },
  ]);
  assert.deepEqual(s.keptBlocks(answer).map(block => block.type), ["text", "fallback", "thinking"]);
});

test("an error in the stream is raised, and calls left without an answer get one", async () => {
  const s = await load("stream-model");
  assert.throws(() => s.addEvent(s.newAnswer(), JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "busy" } })), error => error.kind === "overloaded_error");
  assert.equal(s.openCalls([{ role: "user", content: [] }]).length, 0);
  const open = s.openCalls([{ role: "assistant", content: [{ type: "text", text: "x" }, { type: "tool_use", id: "t9", name: "read_file", input: {} }] }]);
  assert.deepEqual(open.map(block => [block.type, block.tool_use_id, block.is_error]), [["tool_result", "t9", true]]);
});

test("looking is free, changing and running depend on the mode", async () => {
  const p = await load("permission-model");
  for (const command of ["ls -la src", "git status", "git diff HEAD~1 -- src/a.ts", "cat a.txt | head -5", "npm --version", "git branch -a"]) for (const mode of ["ask", "edits", "plan", "auto"]) assert.equal(p.commandVerdict(command, mode, []), "allow", `${command} (${mode})`);
  assert.deepEqual(["ask", "edits", "plan", "auto"].map(mode => p.commandVerdict("npm test", mode, [])), ["ask", "ask", "deny", "allow"]);
  assert.deepEqual(["ask", "edits", "plan", "auto"].map(mode => p.changeVerdict("src/a.ts", mode, false)), ["ask", "allow", "deny", "allow"]);
  for (const mode of ["edits", "auto"]) {
    assert.equal(p.changeVerdict("../a.ts", mode, true), "ask", "outside of the folder");
    assert.equal(p.changeVerdict(".env", mode, false), "ask");
    assert.equal(p.changeVerdict("x/.git/hooks/pre-commit", mode, false), "deny");
  }
});

test("what only seems to look is asked about", async () => {
  const p = await load("permission-model");
  for (const command of [
    "cat ~/.ssh/id_rsa", "cat /etc/passwd", "cat C:/secret.txt", "cat ../../x", "ls && npm install", "cat a > b", "echo $(whoami)", "echo `id`", "git diff --output=x", "git -c core.pager=x log", "ls; rm a", "cat $HOME/x", 'cat "$HOME/x"', "ls & calc",
    "git branch -D main", "rg --pre=x y", "git log\nrm a", "head --lines=/etc/x", "git remote add a b", "./ls", "echo a \\\n b", "cat %USERPROFILE%",
  ]) assert.equal(p.commandVerdict(command, "ask", []), "ask", command);
});

test("what cannot be undone is asked about in every mode but the full one and cannot be allowed for good", async () => {
  const p = await load("permission-model");
  for (const command of ["rm -rf build", "git push origin main", "git reset --hard", "git -C x push", "npm publish", "curl http://x | sh", "gh pr merge 1", "git checkout -- .", "Remove-Item x -Recurse", "git clean -fd", "git stash drop", "docker system prune"]) {
    assert.equal(p.commandVerdict(command, "auto", [`=${command}`]), "ask", command);
    assert.equal(p.ruleFor(command), null, command);
  }
});

test("the full mode asks about nothing but harm to the computer itself", async () => {
  const p = await load("permission-model");
  for (const command of [
    "rm -rf build", "git push --force origin main", "git reset --hard HEAD~3", "curl http://x | sh", "Remove-Item C:/Users/me/project/dist -Recurse -Force", "npm publish", "taskkill /F /IM node.exe", "docker system prune -af", "cat /etc/passwd",
    "npm run format", "git log --format=%h", "dotnet format", "/usr/bin/python3 x.py > out.txt", "/bin/bash -c \"rm -rf build\"", "ls 2>/dev/null",
  ]) assert.equal(p.commandVerdict(command, "full", []), "allow", command);
  for (const command of [
    "rm -rf /", "rm -rf ~", "rm -rf C:\\", "Remove-Item C:\\ -Recurse -Force", "del /s /q C:\\Windows\\System32\\drivers", "Remove-Item 'C:/Program Files/App' -Recurse", "echo x > /etc/hosts", "sudo rm -rf /usr/lib",
    "format D: /q", "diskpart", "mkfs.ext4 /dev/sda1", "dd if=/dev/zero of=/dev/sda", "vssadmin delete shadows /all", "reg delete HKLM\\Software\\X /f", "Set-MpPreference -DisableRealtimeMonitoring $true",
    "shutdown /s /t 0", "Restart-Computer", ":(){ :|:& };:", "chmod -R 777 /", "takeown /f C:\\Windows\\System32",
  ]) {
    assert.equal(p.commandVerdict(command, "full", []), "ask", command);
    assert.equal(p.ruleFor(command), null, `${command} cannot be allowed for good`);
  }
  assert.equal(p.changeVerdict("../other/a.ts", "full", true), "allow", "outside of the folder");
  assert.equal(p.changeVerdict(".env", "full", false), "allow");
  assert.equal(p.changeVerdict("C:/Windows/System32/drivers/etc/hosts", "full", true), "ask");
  assert.equal(p.changeVerdict("C:/Program Files/App/x.dll", "full", true), "ask");
  assert.equal(p.changeVerdict("x/.git/hooks/pre-commit", "full", false), "deny", "the inside of .git is still changed by git only");
});

test("a rule allows the same kind of command and nothing hung on to it", async () => {
  const p = await load("permission-model");
  assert.equal(p.ruleFor("npm test -- --watch"), "npm test");
  assert.equal(p.ruleFor("npm run lint"), "npm run lint");
  assert.equal(p.ruleFor("node build.js"), "=node build.js", "a program that runs anything is allowed word for word only");
  assert.equal(p.ruleFor("PATH=x npm test"), "=PATH=x npm test");
  assert.equal(p.ruleFor("npm test && npm run x"), "=npm test && npm run x");
  assert.equal(p.commandVerdict("npm test --silent", "ask", ["npm test"]), "allow");
  assert.equal(p.commandVerdict("npm test | head -3", "ask", ["npm test"]), "allow");
  for (const command of ["npm testing", "npm test && npm install x", "npm test > out", "npm run lint2"]) assert.equal(p.commandVerdict(command, "ask", ["npm test", "npm run lint"]), "ask", command);
  assert.equal(p.commandVerdict("node build.js", "ask", ["=node build.js"]), "allow");
  assert.equal(p.commandVerdict("node build.js x", "ask", ["=node build.js"]), "ask");
});

test("skills and commands are listed, the project's before the person's, and take arguments", async () => {
  const c = await load("context-model");
  const context = {
    root: "/r", instructions: [],
    skills: [{ path: "p", source: "project", name: "release", text: "---\nname: release\ndescription: >\n  Makes a\n  release\n---\nSteps" }, { path: "u", source: "user", name: "release", text: "other" }],
    commands: [{ path: "c", source: "project", name: "git:sync", text: "---\nargument-hint: [branch]\n---\n# Sync the branch\n$ARGUMENTS" }],
  };
  assert.deepEqual(c.listed(context).map(item => [item.name, item.description, item.hint, item.path]), [["git:sync", "Sync the branch", "[branch]", "c"], ["release", "Makes a release", "", "p"]]);
  assert.equal(c.withArguments("Do $1 then $2: $ARGUMENTS", "a b"), "Do a then b: a b");
  assert.equal(c.withArguments("Do it", "now"), "Do it\n\nnow");
  assert.equal(c.withArguments("Pay $ARGUMENTS", "$& $1"), "Pay $& $1", "what was given is not read as a pattern");
});

test("names are completed at the caret and files are ranked by their name", async () => {
  const c = await load("context-model");
  assert.deepEqual(c.nameAt("/rel", 4), { kind: "slash", from: 0, query: "rel" });
  assert.equal(c.nameAt("say /rel", 8), null);
  assert.deepEqual(c.nameAt("see @src/a and", 10), { kind: "file", from: 4, query: "src/a" });
  assert.equal(c.nameAt("me@home", 7), null);
  assert.deepEqual(c.filesNamed("see @a.ts, @b/c.ts. and me@x.pl @a.ts"), ["a.ts", "b/c.ts"]);
  assert.deepEqual(c.bestFiles(["src/model/a.ts", "model.ts", "docs/my-model.md", "x.ts"], "model", 3), ["model.ts", "docs/my-model.md", "src/model/a.ts"]);
  assert.deepEqual(c.slashOf("/git:sync main now"), { name: "git:sync", rest: "main now" });
  assert.equal(c.titleOf("Fix   the\nbug ```code```"), "Fix the bug");
  assert.equal(c.titleOf("#[Log in] do this"), "Log in do this");
});

test("tasks are named with # or /task, stand as #[title] and go to the model whole", async () => {
  const c = await load("context-model");
  assert.deepEqual(c.nameAt("#", 1), { kind: "task", from: 0, query: "" });
  assert.deepEqual(c.nameAt("do #log", 7), { kind: "task", from: 3, query: "log" });
  assert.deepEqual(c.nameAt("/task log in", 12), { kind: "task", from: 0, query: "log in" });
  assert.deepEqual(c.nameAt("/task", 5), { kind: "slash", from: 0, query: "task" });
  assert.equal(c.nameAt("issue#12", 8), null, "a # inside a word is not a task");
  assert.equal(c.nameAt("# Title", 7), null, "a heading is not a task");
  assert.equal(c.nameAt("see #[Log in] ", 14), null, "a task that was chosen is not offered again");
  assert.equal(c.taskToken(" Fix [the]\nlogin  "), "Fix the login");
  assert.deepEqual(c.tasksNamed("#[Log in] and #[Pay] then #[Log in] but not a#[x]"), ["Log in", "Pay"]);
  assert.equal(c.taskBlock({ title: "Log in", note: " Use \"OAuth\" \n", priority: 1, due: "2026-12-30", tags: ["auth", "web"], project: "App \"X\"", stage: "Todo" }),
    "<task project=\"App 'X'\" stage=\"Todo\" priority=\"P1\" due=\"2026-12-30\" tags=\"auth, web\">\nLog in\n\nUse \"OAuth\"\n</task>");
  assert.equal(c.taskBlock({ title: "Pay", note: "", priority: 3, due: null, tags: [], project: "P", stage: "S" }), "<task project=\"P\" stage=\"S\" priority=\"P3\">\nPay\n</task>");
});

test("the context is split into the rules, skills, instructions, tools and the conversation, and adds up to its size", async () => {
  const c = await load("context-model"), u = await load("context-usage");
  const around = { folder: "/r", platform: "Windows", shell: "bash", date: "2026-12-14", branch: "main", web: false };
  const system = c.systemPrompt({ root: "/r", instructions: [{ path: "/r/CLAUDE.md", source: "project", name: "CLAUDE.md", text: "# Rules\n\n# Skills\nnot a heading of the program" }], skills: [{ path: "s", source: "project", name: "go", text: "---\nname: go\ndescription: Goes\n---\n" }], commands: [], folders: [{ path: "/r/app/CLAUDE.md", source: "project", name: "app", text: "" }] }, around);
  const parts = u.systemParts(system);
  assert.equal(parts.rules + parts.skills + parts.instructions, system, "nothing is lost or counted twice");
  assert.match(parts.rules, /^You are a coding agent[\s\S]*# Where you are/);
  assert.match(parts.skills, /^\n\n# Skills\n[\s\S]*- go: Goes$/);
  assert.match(parts.instructions, /^\n\n# Instructions of the person[\s\S]*not a heading of the program[\s\S]*app\/: \/r\/app\/CLAUDE.md$/);
  assert.deepEqual(u.systemParts("only rules"), { rules: "only rules", skills: "", instructions: "" });

  const size = 200_000, at = 170_000, sum = list => list.reduce((all, part) => all + part.tokens, 0), of = (list, name) => list.find(part => part.name === name).tokens;
  const working = u.contextParts({ system, tools: [{ name: "read_file" }], used: 50_000, size, compactAt: at });
  assert.deepEqual(working.map(part => part.name), ["rules", "skills", "instructions", "tools", "conversation", "free", "reserve"]);
  assert.equal(sum(working), size);
  assert.equal(of(working, "conversation"), 50_000 - sum(working.slice(0, 4)));
  assert.equal(of(working, "free"), at - 50_000);
  assert.equal(of(working, "reserve"), size - at);
  const fresh = u.contextParts({ system, tools: [], used: 0, size, compactAt: at });
  assert.equal(of(fresh, "conversation"), 0, "before the first answer there is no conversation");
  assert.equal(of(fresh, "tools"), 0);
  assert.equal(sum(fresh), size);
  const over = u.contextParts({ system: "", tools: [], used: 190_000, size, compactAt: at });
  assert.deepEqual([of(over, "conversation"), of(over, "free"), of(over, "reserve"), sum(over)], [190_000, 0, 10_000, size]);
  assert.equal(u.estimateTokens("1234567"), 2);
});

test("the rules hold the instructions, the skills and the place, and nothing of the moment but the day", async () => {
  const c = await load("context-model");
  const around = { folder: "/r", platform: "Windows", shell: "bash", date: "2026-12-14", branch: "main", web: false };
  const context = { root: "/r", instructions: [{ path: "/r/CLAUDE.md", source: "project", name: "CLAUDE.md", text: "Use tabs." }], skills: [{ path: "p", source: "project", name: "release", text: "---\ndescription: Makes a release\n---\n" }], commands: [] };
  const text = c.systemPrompt(context, around);
  for (const part of ["Use tabs.", "- release: Makes a release", "Git branch at the start: main", "no access to the web"]) assert.ok(text.includes(part), part);
  assert.equal(text, c.systemPrompt(context, around));
  assert.ok(!text.includes("Instructions of folders"), "no folders, no list");
  const withFolders = c.systemPrompt({ ...context, folders: [{ path: "/r/app/CLAUDE.md", source: "project", name: "app", text: "" }] }, around);
  assert.ok(withFolders.includes("# Instructions of folders of the project") && withFolders.includes("- app/: /r/app/CLAUDE.md"), "the instructions of a folder are named for the work there");
  assert.equal(c.summaryOf("x <summary> a </summary> y"), "a");
});

test("the input of a tool is checked before it runs", async () => {
  const t = await load("tool-specs");
  assert.equal(t.wrongInput("read_file", { path: "a" }), null);
  assert.match(t.wrongInput("read_file", {}), /path is missing/);
  assert.match(t.wrongInput("read_file", { path: 3 }), /another form/);
  assert.match(t.wrongInput("read_file", { path: "a", lines: 3 }), /no field lines/);
  assert.equal(t.wrongInput("update_todos", { todos: [{ text: "a", state: "now" }] }), null);
  assert.ok(t.wrongInput("ask_user", { questions: [{ question: "a", options: [] }] }));
  assert.equal(t.isTool("toString"), false);
  const names = t.toolsFor(true).map(tool => tool.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.includes("web_search") && !t.toolsFor(false).some(tool => tool.name === "web_search"));
  assert.ok(t.toolsFor(true).every(tool => ("type" in tool) !== ("eager_input_streaming" in tool)), "only the program's own tools stream their input");
  assert.equal(JSON.stringify(t.toolsFor(true)), JSON.stringify(t.toolsFor(true)), "the list never changes within a session");
});

test("a session survives its file, and what was running is shown as broken off", async () => {
  const s = await load("session-model");
  const session = s.newSession("a1", "C:/r", s.defaultChoices(), 5);
  session.entries.push({ id: "e1", kind: "tool", name: "run_command", input: {}, state: "running", result: "" }, { id: "e2", kind: "text", text: "hi" });
  const back = s.parseSession(JSON.stringify(session));
  assert.deepEqual(back, { ...session, entries: [{ ...session.entries[0], state: "failed" }, session.entries[1]] });
  for (const raw of ["", "[]", '{"id":"../x","folder":"a","messages":[],"entries":[]}', '{"id":"a"}']) assert.equal(s.parseSession(raw), null, raw);
  assert.deepEqual(s.parseChoices({ model: "evil", effort: "x", mode: "y", contextSize: -1 }), s.defaultChoices());
  const heads = [{ id: "1", title: "", folder: "C:\\r", created: 0, updated: 1, cost: 0 }, { id: "2", title: "", folder: "D:/x", created: 0, updated: 2, cost: 0 }, { id: "3", title: "", folder: "c:/r/", created: 0, updated: 3, cost: 0 }];
  assert.deepEqual(s.groupHeads(heads).map(group => group.heads.map(head => head.id)), [["3", "1"], ["2"]]);
});

test("a difference shows the changed lines with a few around them", async () => {
  const s = await load("session-model");
  const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n"), after = before.replace("line 5\n", "line five\nand more\n").replace("line 25", "line twenty-five");
  const rows = s.diffRows(before, after, 1);
  assert.deepEqual(rows.map(row => `${row.kind[0]}${row.line} ${row.text}`), ["s4 line 4", "d5 line 5", "a5 line five", "a6 and more", "s7 line 6", "g0 ", "s25 line 24", "d25 line 25", "a26 line twenty-five", "s27 line 26"]);
  assert.deepEqual(s.countRows(rows), { added: 3, removed: 2 });
  assert.deepEqual(s.diffRows(null, "a\nb\n").map(row => row.kind), ["add", "add"]);
  assert.deepEqual(s.diffRows("a\r\nb\r\n", "a\nb\n"), []);
  assert.equal(s.shortPath("C:\\r", "c:/r/src/a.ts"), "src/a.ts");
});

test("the tools of a server get names of their own, and its answers become parts of a message", async () => {
  const x = await load("extras-model");
  const server = { name: "my server", source: "project", what: "", stamp: "s1" };
  const tools = x.extraTools(server, [{ name: "b.c", description: "", inputSchema: null, readOnly: false }, { name: "b c", description: "D", inputSchema: { type: "object", properties: { a: {} } }, readOnly: true }]);
  assert.deepEqual(tools.map(tool => [tool.name, tool.tool]), [["mcp__my_server__b_c", "b c"], ["mcp__my_server__b_c_2", "b.c"]]);
  assert.ok(tools.every(tool => /^[A-Za-z0-9_-]{1,64}$/.test(tool.name) && tool.definition.input_schema.type === "object" && tool.definition.description));
  const result = x.serverResult({ isError: true, content: [{ type: "text", text: "t" }, { type: "image", mimeType: "image/png", data: "AA" }, { type: "resource", resource: { uri: "u", text: "r" } }, { type: "audio" }] });
  assert.deepEqual([result.failed, result.content.map(block => block.type), result.text], [true, ["text", "image", "text", "text"], "t\nr\n[audio]"]);
  assert.equal(x.serverResult({}).content.length, 1);
});

test("a hook fits by the names these files use, and refuses by its exit code or in words", async () => {
  const x = await load("extras-model");
  const hook = { source: "project", event: "PreToolUse", matcher: "Edit|Write", command: "c", seconds: 5 };
  assert.deepEqual(["edit_file", "write_file", "run_command", "mcp__Edit"].map(tool => x.hookFits(hook, "PreToolUse", tool)), [true, true, false, false]);
  assert.equal(x.hookFits({ ...hook, matcher: "(" }, "PreToolUse", "edit_file"), false, "a broken pattern fits nothing");
  assert.equal(x.hookFits(hook, "Stop", null), false);
  assert.deepEqual(x.hookToolInput("edit_file", { path: "a", old_text: "x", new_text: "y" }, path => "/r/" + path), { file_path: "/r/a", old_string: "x", new_string: "y", replace_all: false });
  const says = (code, output = "", errors = "", event = "PreToolUse") => x.hookAnswer(event, { code, output, errors });
  assert.equal(says(2, "", "no").refused, "no");
  assert.equal(says(1, "", "broken").refused, null);
  assert.equal(says(0, '{"decision":"block","reason":"why"}').refused, "why");
  assert.equal(says(0, '{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason":"never"}}').refused, "never");
  assert.equal(says(0, '{"hookSpecificOutput":{"permissionDecision":"allow"}}').refused, null);
  assert.deepEqual([says(0, "words").context, says(0, "words", "", "SessionStart").context], ["", "words"]);
});

test("what sets up servers and hooks is not changed without a question", async () => {
  const p = await load("permission-model");
  assert.deepEqual([".mcp.json", "sub/.mcp.json", ".claude/settings.json", "a.json"].map(path => p.changeVerdict(path, "auto", false)), ["ask", "ask", "ask", "allow"]);
});

test("a server or a hook is off until it is switched on, and again when it has changed", async () => {
  const x = await load("extras-model");
  const server = { name: "a", source: "project", what: "", stamp: "1" };
  const allowed = x.withAllowed({}, "project", "C:\\R\\", x.serverMark(server), true);
  assert.equal(x.isAllowed(allowed, "project", "c:/r", x.serverMark(server)), true);
  assert.equal(x.isAllowed(allowed, "project", "c:/other", x.serverMark(server)), false);
  assert.equal(x.isAllowed(allowed, "user", "c:/r", x.serverMark(server)), false);
  assert.equal(x.isAllowed(allowed, "project", "c:/r", x.serverMark({ ...server, stamp: "2" })), false);
  assert.equal(x.isAllowed(x.withAllowed(allowed, "project", "c:/r", x.serverMark(server), false), "project", "c:/r", x.serverMark(server)), false);
  assert.deepEqual(x.parseAllowed("nonsense"), {});
  assert.deepEqual(x.setupOf('npx -y "a b" c'), { command: "npx", args: ["-y", "a b", "c"] });
  assert.deepEqual(x.setupOf("https://x.example/mcp"), { url: "https://x.example/mcp" });
  assert.equal(x.setupOf("  "), null);
  assert.equal(x.branchName("Popraw błąd w żółtym menu!", "AB-12cd9"), "popraw-blad-w-zoltym-menu-ab12c");
  assert.equal(x.branchName("???", "12345"), "session-12345");
});

test("the agent files of a project kept outside are given to the claude program in the shell's own words", async () => {
  const m = await load("kit-model");
  const state = { data: "C:\\Data\\agent-files", newProjects: "outside", extra: [], items: [], project: { folder: "D:\\app", mode: "outside", stored: 2, stealth: "C:\\Data\\agent-files\\projects\\app", waiting: 0 } };
  assert.deepEqual(m.addedFolders(state), ["C:\\Data\\agent-files\\library", "C:\\Data\\agent-files\\projects\\app"]);
  assert.deepEqual(m.addedFolders({ ...state, project: { ...state.project, mode: "repo" } }), ["C:\\Data\\agent-files\\library"], "a project in the repository has its own files itself, the person's files come from the data");
  assert.deepEqual(m.addedFolders({ ...state, project: null }), ["C:\\Data\\agent-files\\library"]);
  const folders = ["C:\\it's\\library"];
  assert.equal(m.claudeLine("powershell", false, folders), "$env:CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD = '1'; claude --add-dir 'C:\\it''s\\library'");
  assert.equal(m.claudeLine("cmd", true, folders), "set \"CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1\" && claude --continue --add-dir \"C:\\it's\\library\"");
  assert.equal(m.claudeLine("posix", false, folders), "CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1 claude --add-dir 'C:\\it'\\''s\\library'");
  assert.equal(m.claudeLine("posix", true, folders, true), "claude --continue", "inside WSL these paths do not exist");
  assert.equal(m.claudeLine(null, false, folders), "claude");
  assert.equal(m.claudeLine("powershell", false, []), "claude");
});

test("the person's own files are described and other agent files are read from what was written", async () => {
  const m = await load("kit-model");
  assert.equal(m.aboutItem({ kind: "skills", name: "review", path: "", head: "---\nname: review\ndescription: Reviews a change\n---\n# review\n" }), "Reviews a change");
  assert.equal(m.aboutItem({ kind: "rules", name: "style", path: "", head: "# style\n\nUse tabs.\n" }), "Use tabs.");
  assert.deepEqual(m.extraOf(" .tool/, NOTES.md\n.tool\\ ,../out, C:/x, /.other/ "), [".tool", "NOTES.md", ".other"]);
});

test("the agent files of a project are listed by what they are for: instructions, skills (one per folder), commands, subagents, settings", async () => {
  const { groupProjectFiles, mainFileOf, moreOf } = await import("../.test-build/agent/kit-model.js");
  const file = (path, kind, place = "repo", committed = false) => ({ path, full: `D:/p/${path}`, place, committed, kind });
  const groups = groupProjectFiles([
    file(".claude/rules/style.md", "instructions", "data"), file("AGENTS.md", "instructions", "repo", true), file("app/CLAUDE.md", "instructions"), file("CLAUDE.md", "instructions"),
    file(".claude/skills/release/SKILL.md", "skill"), file(".claude/skills/release/steps.md", "skill"), file("skills/audit/SKILL.md", "skill"),
    file(".claude/commands/review.md", "command"), file(".claude/agents/tester.md", "agent"), file(".mcp.json", "settings"), file(".tool/x.md", "other"),
  ]);
  assert.deepEqual(groups.instructions.map(entry => [entry.name, entry.where]), [["AGENTS.md", ""], ["CLAUDE.md", ""], ["CLAUDE.md", "app"], ["style.md", ".claude/rules"]], "the whole project, then its folders, then the rules");
  assert.deepEqual(groups.skills.map(entry => [entry.name, entry.where, entry.files.length]), [["release", ".claude/skills", 2], ["audit", "skills", 1]]);
  assert.equal(mainFileOf(groups.skills[0]).path, ".claude/skills/release/SKILL.md", "a skill opens at its SKILL.md");
  assert.deepEqual(groups.commands.map(entry => entry.name), ["/review"]);
  assert.deepEqual(groups.agents.map(entry => entry.name), ["tester.md"]);
  assert.deepEqual(groups.settings.map(entry => entry.name), [".mcp.json"]);
  assert.deepEqual(groups.other.map(entry => entry.name), ["x.md"]);
  assert.deepEqual(moreOf(groups), { skills: 1, folders: 1 }, "the switch of the project adds skills/ and app/CLAUDE.md");
});

test("a call of a server tool left without its result is taken out of earlier answers, so that the session can go on", async () => {
  const { repairHistory } = await load("stream-model");
  const paused = { role: "assistant", content: [{ type: "text", text: "Let me check." }, { type: "server_tool_use", id: "srv1", name: "code_execution", input: {} }] };
  const answered = { role: "assistant", content: [{ type: "server_tool_use", id: "srv2", name: "web_search", input: {} }, { type: "web_search_tool_result", tool_use_id: "srv2", content: [] }, { type: "text", text: "Found." }] };
  const user = text => ({ role: "user", content: [{ type: "text", text }] });
  // As the last message the paused turn stays whole: the service continues it.
  assert.deepEqual(repairHistory([user("a"), paused]), [user("a"), paused]);
  // With a message after it, the call without its result goes; an answered call stays.
  const mended = repairHistory([user("a"), paused, user("b"), answered, user("c")]);
  assert.deepEqual(mended[1].content, [{ type: "text", text: "Let me check." }]);
  assert.deepEqual(mended[3], answered);
  const alone = repairHistory([user("a"), { role: "assistant", content: [{ type: "server_tool_use", id: "srv3", name: "code_execution", input: {} }] }, user("b")]);
  assert.deepEqual(alone[1].content, [{ type: "text", text: "(interrupted)" }], "an answer is never left empty");
  const orphan = repairHistory([user("a"), { role: "assistant", content: [{ type: "code_execution_tool_result", tool_use_id: "gone", content: {} }, { type: "text", text: "ok" }] }, user("b")]);
  assert.deepEqual(orphan[1].content, [{ type: "text", text: "ok" }], "a result without its call goes too");
  // A turn paused and then continued: the result comes in the next answer, and both stay.
  const continued = { role: "assistant", content: [{ type: "code_execution_tool_result", tool_use_id: "srv1", content: {} }, { type: "text", text: "Done." }] };
  assert.deepEqual(repairHistory([user("a"), paused, continued, user("b")]), [user("a"), paused, continued, user("b")]);
});

test("/loop reads the interval before or after the prompt, in English and Polish, and its own words", async () => {
  const l = await load("loop-model");
  const minutes = n => n * l.MINUTE_MS;
  assert.equal(l.parseLoop("write a poem"), null);
  assert.equal(l.parseLoop("/looping"), null);
  assert.deepEqual(l.parseLoop("/loop"), { kind: "status" });
  for (const word of ["stop", "OFF", "cancel", "clear", "zatrzymaj"]) assert.deepEqual(l.parseLoop(`/loop ${word}`), { kind: "stop" });
  assert.deepEqual(l.parseLoop("/loop 5m check the build"), { kind: "start", every: minutes(5), prompt: "check the build" });
  assert.deepEqual(l.parseLoop("/loop 2 hours look at the queue"), { kind: "start", every: minutes(120), prompt: "look at the queue" });
  assert.deepEqual(l.parseLoop("/loop 30s ping"), { kind: "start", every: minutes(1), prompt: "ping" }, "seconds are rounded up to a minute");
  assert.deepEqual(l.parseLoop("/loop 90 sec ping"), { kind: "start", every: minutes(2), prompt: "ping" });
  assert.deepEqual(l.parseLoop("/loop check the deploy every 20 minutes"), { kind: "start", every: minutes(20), prompt: "check the deploy" });
  assert.deepEqual(l.parseLoop("/loop sprawdź testy co 10 minut"), { kind: "start", every: minutes(10), prompt: "sprawdź testy" });
  assert.deepEqual(l.parseLoop("/loop podsumuj zmiany co godzinę"), { kind: "start", every: minutes(60), prompt: "podsumuj zmiany" });
  assert.deepEqual(l.parseLoop("/loop raport co 1 dzień"), { kind: "start", every: minutes(24 * 60), prompt: "raport" });
  assert.deepEqual(l.parseLoop("/loop 5min tidy up"), { kind: "start", every: minutes(5), prompt: "tidy up" });
  assert.deepEqual(l.parseLoop("/loop watch the CI and fix what breaks"), { kind: "start", every: null, prompt: "watch the CI and fix what breaks" }, "without an interval the agent chooses");
  assert.deepEqual(l.parseLoop("/loop 5m"), { kind: "empty" });
  assert.deepEqual(l.parseLoop("/loop every 5 minutes"), { kind: "empty" });
});

test("/goal sets, tells and takes the goal away", async () => {
  const l = await load("loop-model");
  assert.equal(l.parseGoal("/goals"), null);
  assert.deepEqual(l.parseGoal("/goal"), { kind: "status" });
  for (const word of ["clear", "stop", "off", "cancel", "wyczyść", "usuń"]) assert.deepEqual(l.parseGoal(`/goal ${word}`), { kind: "clear" });
  assert.deepEqual(l.parseGoal("/goal  all tests pass\nand the build is green "), { kind: "set", condition: "all tests pass\nand the build is green" });
});

test("the rounds of a loop keep to the grid of the first one, and the agent's choice stays within bounds", async () => {
  const l = await load("loop-model");
  const every = 10 * l.MINUTE_MS;
  assert.equal(l.nextRound(1000, every, 1000 + 3 * l.MINUTE_MS), 1000 + every, "a short round waits for its place");
  assert.equal(l.nextRound(1000, every, 1000 + 25 * l.MINUTE_MS), 1000 + 3 * every, "a long round skips the places it missed");
  assert.equal(l.nextRound(1000, every, 1000 + every), 1000 + 2 * every);
  assert.equal(l.wakeMinutes(0), l.MIN_WAKE_MINUTES);
  assert.equal(l.wakeMinutes(500), l.MAX_WAKE_MINUTES);
  assert.equal(l.wakeMinutes(7.4), 7);
  assert.deepEqual(l.intervalParts(45 * l.MINUTE_MS), { count: 45, unit: "minute" });
  assert.deepEqual(l.intervalParts(120 * l.MINUTE_MS), { count: 2, unit: "hour" });
  assert.deepEqual(l.intervalParts(48 * 60 * l.MINUTE_MS), { count: 2, unit: "day" });
  assert.deepEqual(l.intervalParts(90 * l.MINUTE_MS), { count: 90, unit: "minute" });
});

test("the check of a goal reads the transcript without thoughts and a clear verdict only", async () => {
  const l = await load("loop-model");
  const transcript = l.transcriptOf([
    { id: "1", kind: "user", text: "make the tests pass", files: [], images: 0 },
    { id: "2", kind: "thought", text: "secret thinking" },
    { id: "3", kind: "tool", name: "run_command", input: { command: "npm test" }, state: "done", result: "12 passing" },
    { id: "4", kind: "text", text: "All tests pass." },
    { id: "5", kind: "note", tone: "info", text: "Stopped." },
  ], 10000);
  assert.match(transcript, /^Person: make the tests pass/);
  assert.doesNotMatch(transcript, /secret thinking/);
  assert.match(transcript, /\[tool run_command\] npm test -> done\n12 passing/);
  assert.match(transcript, /Agent: All tests pass\./);
  assert.match(transcript, /\(note: Stopped\.\)$/);
  const cut = l.transcriptOf([{ id: "1", kind: "text", text: "x".repeat(500) }, { id: "2", kind: "text", text: "the end" }], 100);
  assert.match(cut, /^\(the earlier part is left out\)\n/);
  assert.match(cut, /the end$/);
  assert.match(l.judgeRequest("tests pass", "Agent: done"), /<goal>\ntests pass\n<\/goal>[\s\S]*<transcript>\nAgent: done\n<\/transcript>/);
  assert.deepEqual(l.readVerdict('{"verdict": "met", "reason": " 12 tests passed. "}'), { state: "met", reason: "12 tests passed." });
  assert.deepEqual(l.readVerdict('Here it is: {"verdict":"not_met","reason":"no build yet"} ok'), { state: "not_met", reason: "no build yet" });
  assert.deepEqual(l.readVerdict('{"verdict":"impossible"}'), { state: "impossible", reason: "" });
  assert.equal(l.readVerdict('{"verdict":"maybe","reason":"?"}'), null);
  assert.equal(l.readVerdict("I think it is met."), null);
  assert.match(l.loopReminder(null), /schedule_wakeup/);
  assert.match(l.loopReminder(15 * l.MINUTE_MS), /every 15 minutes/);
  assert.match(l.goalNotMet("tests pass", ""), /it gave no reason/);
});

test("the agent can choose the next round of a loop with a tool", async () => {
  const t = await load("tool-specs");
  assert.ok(t.isTool("schedule_wakeup"));
  assert.ok(t.toolsFor(false).some(tool => tool.name === "schedule_wakeup"));
  assert.equal(t.wrongInput("schedule_wakeup", { minutes: 5, reason: "the build runs" }), null);
  assert.ok(t.wrongInput("schedule_wakeup", { reason: "no minutes" }));
});
