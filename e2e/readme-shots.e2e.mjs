// The pictures of the README, taken in the running program on a copy of the demo vault (the dark look with the yellow marker, 1440 × 900). Run with README_SHOTS=1
// (npm run docs:shots, after npm run e2e:build); without it this file does nothing. Every new feature gets its picture here.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, appData, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { startFtpServer } from "./ftp-server.mjs";
import { startFakeClaude, text, progress, tool } from "./fake-claude.mjs";
import { call, startFakeOpenAi, words } from "./fake-providers.mjs";
import { FAKE_SERVER_COMMAND, startFakeHub } from "./fake-engine.mjs";
import { giveKey, idle, press, write } from "./code-steps.mjs";
import { git } from "./helpers.mjs";

const skip = (!process.env.README_SHOTS && "pictures of the README only on request (README_SHOTS=1)") || (!exeExists() && "the end-to-end build is missing");
const OUT = path.join(ROOT, "docs", "screenshots");
const TIMEOUT = { timeout: 300000 };
/** The copies of the demo vault: a short folder without the name of the person who runs this (it shows in the pictures). */
const VAULTS = path.join(path.parse(ROOT).root, "typenova-demo");
test.after(() => fs.rmSync(VAULTS, { recursive: true, force: true }));

/**
 * A copy of the demo vault named as the original, so the tree shows "demo-vault", outside this repository (or its branch would show in the
 * status bar), as a repository of its own with two versions, so that "Where I stopped" and the branch read as in a real project.
 */
function demoVault(label) {
  const folder = path.join(VAULTS, label, "demo-vault");
  fs.rmSync(path.dirname(folder), { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, "examples", "demo-vault"), folder, { recursive: true });
  const commit = message => git(folder, "-c", "user.name=Demo", "-c", "user.email=demo@example.org", "commit", "-q", "-m", message);
  git(folder, "init", "-q", "-b", "main");
  git(folder, "add", "-A");
  commit("First notes");
  fs.appendFileSync(path.join(folder, "05-Deployment.md"), "\n## Rollback rule\n\nOne click back to the last good version, then a note in the log.\n");
  git(folder, "add", "-A");
  commit("Rollback rule");
  return folder;
}

async function prepare(app) {
  await app.ready();
  await app.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await app.evaluate(`(() => { const s = document.getElementById('lookModeSelect'); s.value = 'dark'; s.dispatchEvent(new Event('change', { bubbles: true })); const m = document.getElementById('markerSelect'); m.value = 'yellow'; m.dispatchEvent(new Event('change', { bubbles: true })); localStorage.setItem('typenova.reading.turn', 'off'); const spell = document.getElementById('spellEnabledToggle'); if (spell?.checked) spell.click(); return true; })()`);
  await app.sleep(400);
}

async function shot(app, name) {
  await app.evaluate(`document.querySelectorAll('.typenova-tooltip.visible, #appToast').forEach(e => e.classList.remove('visible')); document.activeElement?.blur?.(); true`);
  await app.sleep(500);
  await app.screenshot(path.join(OUT, `typenova-${name}.png`));
}

const openFile = async (app, name) => {
  await app.waitFor(`[...document.querySelectorAll('#projectFiles .tree-entry')].some(e => e.textContent.includes(${JSON.stringify(name)}))`, { what: name, timeout: 30000 });
  await app.evaluate(`[...document.querySelectorAll('#projectFiles .tree-entry')].find(e => e.textContent.includes(${JSON.stringify(name)})).click()`);
  await app.sleep(1200);
};

test("the book and the search of the mode Read", { skip, ...TIMEOUT }, async () => {
  const app = await startApp({ projects: [demoVault("shots-read")] });
  try {
    await prepare(app);
    await openFile(app, "03-Model-Training");
    await app.evaluate(`document.getElementById('modeRead').click()`);
    await app.waitFor(`!document.getElementById('readingView').hidden`, { what: "reading" });
    await app.evaluate(`document.querySelector('.reading-layout[data-layout="book"]').click()`);
    await app.waitFor(`/^1–2/.test(document.querySelector('.book-where')?.textContent ?? '')`, { what: "the book" });
    await app.sleep(1500);
    await shot(app, "read-book");
    await app.key("f", "KeyF", 70, 2);
    await app.type("learning rate");
    await app.waitFor(`document.querySelector('mark.reading-hit.is-current')`, { what: "a match", timeout: 10000 });
    await shot(app, "read-search");
  } finally { await app.stop(); }
});

test("servers: a connection, transfers and a shared folder", { skip, ...TIMEOUT }, async () => {
  const site = writeFiles(workspace("shots-ftp-root"), { "index.html": "<h1>Handbook</h1>\n", "notes/serving.md": "# Serving\n", "notes/monitoring.md": "# Monitoring\n", "assets/logo.svg": "<svg/>\n", "robots.txt": "User-agent: *\n" });
  fs.writeFileSync(path.join(site, "archive.zip"), Buffer.alloc(4 * 1024 * 1024, 3));
  const server = await startFtpServer({ root: site, user: "editor", password: "handbook-2026" });
  const app = await startApp({ projects: [demoVault("shots-servers")] });
  try {
    await prepare(app);
    await app.click("#sidebarServersTab");
    await app.waitFor(`document.querySelector('.server-pane[data-side="local"] .server-row')`, { what: "the local side" });
    await app.evaluate(`(() => { const boxes = document.querySelectorAll('.server-quick input'); boxes[0].value = 'ftp.example.org'; boxes[0].value = '127.0.0.1'; boxes[1].value = 'editor'; boxes[2].value = 'handbook-2026'; boxes[3].value = '${server.port}'; const select = document.querySelector('.server-quick select'); select.value = 'none'; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await app.evaluate(`document.querySelector('.server-connect').click()`);
    await app.waitFor(`[...document.querySelectorAll('.server-pane[data-side="remote"] .server-row')].length >= 4`, { what: "the server", timeout: 30000 });
    for (const name of ["05-Deployment.md", "06-Monitoring.md"]) await app.evaluate(`(() => { const row = document.querySelector('.server-pane[data-side="local"] .server-row[data-name="${name}"]'); row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ctrlKey: ${name !== "05-Deployment.md"} })); return true; })()`);
    await app.evaluate(`document.querySelector('.server-send').click()`);
    await app.evaluate(`(() => { const row = document.querySelector('.server-pane[data-side="remote"] .server-row[data-name="archive.zip"]'); row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return true; })()`);
    await app.evaluate(`document.querySelector('.server-fetch').click()`);
    await app.waitFor(`document.querySelectorAll('.server-job[data-state="done"]').length >= 3`, { what: "the transfers", timeout: 60000 });
    await shot(app, "servers");
    await app.evaluate(`document.querySelector('.server-connect').click()`);
    await app.evaluate(`document.querySelector('.server-host').click()`);
    await app.waitFor(`document.querySelector('dialog.server-host-dialog[open] .server-host-start')`, { what: "the share window" });
    await app.evaluate(`document.querySelector('.server-host-start').click()`);
    await app.waitFor(`document.querySelector('.server-host-addresses code')`, { what: "the addresses", timeout: 20000 });
    // The address of this computer in its network is not published: an example one stands in its place.
    await app.evaluate(`document.querySelectorAll('.server-host-addresses code').forEach(code => { code.textContent = code.textContent.replace(/\\/\\/(?!127\\.)[\\d.]+:/, '//192.168.0.20:'); }); true`);
    await shot(app, "share-running");
    await app.evaluate(`document.querySelector('dialog.server-host-dialog[open] .primary').click()`);
  } finally { await app.stop(); await server.stop(); }
});

test("the Code page: the agent asks before it changes a note", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-code");
  const claude = await startFakeClaude((_body, number) => [
    { blocks: [text("I'll read the chapter on training first."), tool("t1", "read_file", { path: "03-Model-Training.md" }), tool("t2", "search_text", { pattern: "early stopping" })] },
    { blocks: [progress("There is no section on early stopping yet; I am adding one after Regularisation."), tool("t3", "edit_file", { path: "03-Model-Training.md", old_text: "### Cross-validation", new_text: "### Early stopping\n\nStop training when the validation loss has not improved for a few epochs, and keep the best checkpoint.\n\n### Cross-validation" })] },
    { blocks: [text("Added **Early stopping** under *Regularisation* in `03-Model-Training.md:25`.")] },
  ][number - 1] ?? { blocks: [text("Nothing more.")] });
  process.env.TYPENOVA_E2E_CLAUDE_URL = claude.url;
  const app = await startApp({ projects: [folder] });
  try {
    await prepare(app);
    await giveKey(app);
    await prepare(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`document.querySelector('.code-folder small')?.textContent === 'main'`, { what: "the folder with its branch", timeout: 30000 });
    await write(app, "Add a short section on early stopping to the training chapter");
    await app.waitFor(`document.querySelector('.code-tool.is-waiting .code-diff')`, { what: "the question about the change", timeout: 30000 });
    await shot(app, "code");
    await press(app, "/^(Zezwól|Allow)$/");
    await idle(app);
    assert.match(fs.readFileSync(path.join(folder, "03-Model-Training.md"), "utf8"), /Early stopping/);
  } finally { await app.stop(); await claude.close(); }
});

test("the Code page: a task named with #, questions one at a time, and what takes up the context", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-code-more");
  const claude = await startFakeClaude((_body, number) => [
    { blocks: [text("Before I start on the task, three short questions."), tool("q1", "ask_user", { questions: [
      { question: "How many epochs without improvement should early stopping wait?", options: ["3 epochs", "5 epochs", "10 epochs"] },
      { question: "Which metric decides when to stop?", options: ["Validation loss", "Validation accuracy"] },
      { question: "Where should the example go?", options: ["03-Model-Training.md", "A new note"] },
    ] })] },
    { blocks: [text("Thanks. I'll add early stopping with a patience of 5 epochs on the validation loss.")], usage: { input_tokens: 2400, cache_read_input_tokens: 41000, output_tokens: 600 } },
  ][number - 1] ?? { blocks: [text("Nothing more.")] });
  const day = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10), created = new Date().toISOString();
  const task = (id, title, priority, due, tags = []) => ({ id, board: "course", stage: "todo", title, note: "", priority, due, tags, created, closed: null, archived: null });
  const tasks = { version: 1, boards: [{ id: "course", name: "ML course", stages: [{ id: "todo", name: "Todo", closes: false }, { id: "done", name: "Done", closes: true }] }], tasks: [
    { ...task("t1", "Add early stopping to the training chapter", 1, day(2), ["chapter-3"]), note: "Patience, the metric, and an example." },
    task("t2", "Review the deployment checklist", 2, day(6), ["chapter-5"]),
    task("t3", "Explain cross-validation with a figure", 2, null, ["chapter-3"]),
    task("t4", "Proofread the chapter on data analysis", 3, null),
  ] };
  process.env.TYPENOVA_E2E_CLAUDE_URL = claude.url;
  const app = await startApp({ projects: [folder] });
  try {
    await prepare(app);
    fs.mkdirSync(path.join(appData(), "workspace"), { recursive: true });
    fs.writeFileSync(path.join(appData(), "workspace", "tasks.json"), JSON.stringify(tasks));
    await giveKey(app);
    await prepare(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`document.querySelector('.code-folder small')?.textContent === 'main'`, { what: "the folder with its branch", timeout: 30000 });
    await app.evaluate(`document.querySelector('.code-field').focus()`);
    await app.type("Take up #");
    await app.waitFor(`!document.querySelector('.code-names').hidden && document.querySelectorAll('.code-names .code-name').length === 4`, { what: "the tasks offered" });
    // The list belongs to the field: the picture is taken with the field in focus.
    await app.evaluate(`document.querySelectorAll('.typenova-tooltip.visible, #appToast').forEach(e => e.classList.remove('visible')); true`);
    await app.sleep(500);
    await app.screenshot(path.join(OUT, "typenova-code-task.png"));
    await app.key("Enter", "Enter", 13);
    await app.type("and keep it short.");
    await app.key("Enter", "Enter", 13);
    await app.waitFor(`document.querySelector('.code-ask-count')?.textContent === '1/3'`, { what: "the questions", timeout: 30000 });
    await app.evaluate(`document.querySelectorAll('.code-question')[0].querySelectorAll('input[type=radio]')[1].click()`);
    await press(app, "/^(Dalej|Next)$/", ".code-tool.is-waiting");
    await app.waitFor(`document.querySelector('.code-ask-count')?.textContent === '2/3'`, { what: "the second question" });
    await shot(app, "code-questions");
    await app.evaluate(`document.querySelectorAll('.code-question')[1].querySelector('input[type=radio]').click()`);
    await press(app, "/^(Dalej|Next)$/", ".code-tool.is-waiting");
    await app.evaluate(`document.querySelectorAll('.code-question')[2].querySelector('input[type=radio]').click()`);
    await press(app, "/Wyślij odpowiedź|Send the answer/", ".code-tool.is-waiting");
    await idle(app);
    await app.click(".code-meter");
    await app.waitFor(`document.querySelector('dialog.code-context')?.open`, { what: "the window of the context" });
    await shot(app, "code-context");
    await app.key("Escape", "Escape", 27);
  } finally { await app.stop(); await claude.close(); }
});

test("the Code page: a goal checked after every turn, and a loop", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-code-goal");
  const isCheck = body => body.system?.[0]?.text.startsWith("You check whether a goal has been reached");
  let checks = 0;
  const claude = await startFakeClaude(body => {
    const words = body.messages.at(-1).content.filter(block => block.type === "text").map(block => block.text).join("\n");
    if (isCheck(body)) return { blocks: [text(++checks === 1 ? '{"verdict": "not_met", "reason": "The section is there, but no check of the links was run."}' : '{"verdict": "met", "reason": "The section is in the chapter and the check found no broken link."}')] };
    if (words.includes("This message comes from /loop")) return { blocks: [text("No broken links in the notes changed since the last round.")] };
    if (words.includes("The goal is not reached yet")) return { blocks: [text("Ran the check of the links: **0 broken links** in 12 notes.")] };
    return { blocks: [text("Added **Early stopping** under *Regularisation* in `03-Model-Training.md:25`.")] };
  });
  process.env.TYPENOVA_E2E_CLAUDE_URL = claude.url;
  const app = await startApp({ projects: [folder] });
  try {
    await prepare(app);
    await giveKey(app);
    await prepare(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`document.querySelector('.code-folder small')?.textContent === 'main'`, { what: "the folder with its branch", timeout: 30000 });
    await write(app, "/goal The training chapter explains early stopping and no link in the notes is broken");
    await app.waitFor(`/(Cel osiągnięty|The goal is reached)/.test(document.querySelector('.code-entries').innerText)`, { what: "the goal reached", timeout: 30000 });
    await idle(app);
    await write(app, "/loop 30m check the new notes for broken links");
    await idle(app);
    await app.waitFor(`[...document.querySelectorAll('.code-loop-chip')].some(b => b.getBoundingClientRect().height > 0)`, { what: "the chip of the loop" });
    await shot(app, "code-goal");
  } finally { await app.stop(); await claude.close(); }
});

test("the Code page: a session with a local model, and the models of every provider in one menu", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-code-providers");
  const claude = await startFakeClaude(() => ({ blocks: [text("Claude is not asked in this picture.")] }));
  const ollama = await startFakeOpenAi(["qwen2.5-coder:14b", "llama3.1:8b", "deepseek-r1:14b"], body => (body.messages.some(message => message.role === "tool")
    ? { deltas: [words("The chapter in three points:\n\n- **Data**: a fixed split into training, validation and test sets.\n"), words("- **Training**: a learning rate schedule with warm-up.\n- **Stopping**: early stopping on the validation loss.")], usage: { prompt_tokens: 5200, completion_tokens: 70 } }
    : { deltas: [words("I'll read the chapter first."), call("c1", "read_file", { path: "03-Model-Training.md" })] }));
  process.env.TYPENOVA_E2E_CLAUDE_URL = claude.url;
  const app = await startApp({ projects: [folder] });
  try {
    await prepare(app);
    await app.evaluate(`localStorage.setItem('typenova.agent.providers', JSON.stringify({ ollama: { on: true, url: '${ollama.url}' } }))`);
    await giveKey(app);
    await prepare(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`document.querySelector('.code-folder small')?.textContent === 'main'`, { what: "the folder with its branch", timeout: 30000 });
    const menu = "document.querySelectorAll('.code-bar .menu-holder > button')[1]";
    await app.evaluate(`${menu}.click()`);
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].find(b => /Ollama · qwen2\\.5-coder:14b/.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "the local model" });
    await press(app, "/^(Parametry|Parameters)$/", ".code-bar");
    await app.evaluate(`(() => { const row = document.querySelector('.code-sampling-row'); row.querySelector('input[type=checkbox]').click(); row.querySelector('input[type=number]').value = '0.2'; document.querySelector('.code-sampling-dialog button[type=submit]').click(); })()`);
    await write(app, "Sum up the training chapter in three points");
    await idle(app);
    await app.evaluate(`${menu}.click()`);
    await app.waitFor(`document.querySelector('.code-bar .pop-menu:not([hidden])')`, { what: "the menu of the models" });
    await shot(app, "code-providers");
    await app.key("Escape", "Escape", 27);
  } finally { await app.stop(); await ollama.close(); await claude.close(); }
});

test("the Code page: local models found on Hugging Face and run by TypeNova", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-code-local");
  const claude = await startFakeClaude(() => ({ blocks: [text("Claude is not asked in this picture.")] }));
  const GB = 1024 ** 3, file = (path, size) => ({ path, size: Math.round(size * GB) });
  const hub = await startFakeHub({ catalog: {
    repos: [
      { id: "bartowski/Llama-3.2-3B-Instruct-GGUF", downloads: 1_930_000, likes: 184 },
      { id: "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF", downloads: 412_000, likes: 1_120 },
      { id: "unsloth/gemma-3-4b-it-GGUF", downloads: 861_000, likes: 142 },
      { id: "bartowski/Mistral-Small-24B-Instruct-2501-GGUF", downloads: 233_000, likes: 96 },
    ],
    tree: { "bartowski/Llama-3.2-3B-Instruct-GGUF": [file("Llama-3.2-3B-Instruct-Q3_K_M.gguf", 1.57), file("Llama-3.2-3B-Instruct-Q4_K_M.gguf", 1.88), file("Llama-3.2-3B-Instruct-Q5_K_M.gguf", 2.16), file("Llama-3.2-3B-Instruct-Q8_0.gguf", 3.19), file("Llama-3.2-3B-Instruct-f16.gguf", 5.99)] },
  } });
  process.env.TYPENOVA_E2E_CLAUDE_URL = claude.url;
  process.env.TYPENOVA_E2E_HF_URL = hub.base;
  process.env.TYPENOVA_E2E_LLAMA_COMMAND = FAKE_SERVER_COMMAND;
  const app = await startApp({ projects: [folder] });
  try {
    await prepare(app);
    // The engine and a model as if they had been downloaded: the stand-in of the engine plays llama-server, and the model is an empty file of its size.
    const engine = path.join(appData(), "llama", "b13747-cuda"), model = path.join(appData(), "models", "Qwen", "Qwen2.5-Coder-7B-Instruct-GGUF", "qwen2.5-coder-7b-instruct-q4_k_m.gguf");
    fs.mkdirSync(engine, { recursive: true });
    fs.writeFileSync(path.join(engine, "llama-server.exe"), "");
    fs.mkdirSync(path.dirname(model), { recursive: true });
    fs.closeSync(fs.openSync(model, "w"));
    fs.truncateSync(model, Math.round(4.36 * GB));
    await app.evaluate(`localStorage.setItem('typenova.agent.providers', JSON.stringify({ engine: { on: true } }))`);
    await app.click("#sidebarCodeTab");
    await app.evaluate(`document.querySelectorAll('.code-bar .menu-holder > button')[1].click()`);
    await app.waitFor(`(() => { const b = [...document.querySelectorAll('.code-bar .pop-menu:not([hidden]) button')].find(b => /^(Modele lokalne|Local models)…$/.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: "the item of the local models" });
    await app.waitFor(`!!document.querySelector('.code-engine-model')`, { what: "the model on this computer", timeout: 30000 });
    await app.waitFor(`!/Sprawdzam|Checking/.test(document.querySelector('.code-engine-machine').textContent)`, { what: "the hardware", timeout: 30000 });
    await press(app, "/^(Załaduj|Load)$/", ".code-engine-dialog");
    await app.waitFor(`/^(Załadowany|Loaded)$/.test(document.querySelector('.code-engine-chip').textContent)`, { what: "the model to load", timeout: 30000 });
    await app.waitFor(`document.querySelectorAll('.code-engine-repo').length === 4`, { what: "the most downloaded models" });
    await app.evaluate(`document.querySelector('.code-engine-repo-head').click()`);
    await app.waitFor(`document.querySelectorAll('.code-engine-file').length === 5`, { what: "the files of a model" });
    // The files of the model are the subject; the folders above would show the path of the person's data.
    await app.evaluate(`document.querySelector('.code-engine-sorts').parentElement.scrollIntoView({ block: "start" })`);
    await app.sleep(200);
    await shot(app, "code-local-models");
  } finally { delete process.env.TYPENOVA_E2E_HF_URL; delete process.env.TYPENOVA_E2E_LLAMA_COMMAND; await app.stop(); fs.rmSync(path.join(appData(), "models"), { recursive: true, force: true }); await hub.close(); await claude.close(); }
});

test("the Chat page: a conversation with a model, beside the earlier chats", { skip, ...TIMEOUT }, async () => {
  const claude = await startFakeClaude(body => {
    const last = body.messages.at(-1).content.at(-1).text;
    if (/talk/.test(last)) return { blocks: [text("1. **One click back**: rolling back without fear\n2. Small releases, quiet nights\n3. The log that saved the Friday")] };
    return { blocks: [progress("A short comparison with a table and an example."), text("Both bring the work of one branch into another. They differ in the history they leave.\n\n| | Merge | Rebase |\n|---|---|---|\n| History | Kept as it happened | Rewritten as a straight line |\n| New commit | A merge commit | None, the commits are copied |\n| Safe on a shared branch | Yes | No, only on your own |\n\nA typical way: rebase your own branch on `main`, then merge it.\n\n```bash\ngit switch feature\ngit rebase main\ngit switch main\ngit merge --ff-only feature\n```")] };
  });
  process.env.TYPENOVA_E2E_CLAUDE_URL = claude.url;
  const app = await startApp({ projects: [demoVault("shots-chat")] });
  try {
    await prepare(app);
    await giveKey(app);
    await prepare(app);
    const say = async message => {
      await app.waitFor(`document.querySelector('#chatPage .chat-field')?.getBoundingClientRect().height > 0`, { what: "the message field" });
      await app.evaluate(`document.querySelector('#chatPage .chat-field').focus()`);
      await app.type(message);
      await app.key("Enter", "Enter", 13);
      await app.waitFor(`document.querySelectorAll('#chatPage .chat-turn').length > 0 && !document.querySelector('#chatPage .chat-status')`, { what: "the answer", timeout: 30000 });
    };
    await app.click("#sidebarChatTab");
    await say("Three titles for a talk about safe releases");
    await press(app, "/^(Nowy czat|New chat)$/", "#chatPage .chat-list");
    await say("What is the difference between a merge and a rebase?");
    await app.evaluate(`document.querySelector('#chatPage .chat-thought').open = true`);
    await shot(app, "chat");
  } finally { await app.stop(); await claude.close(); }
});

test("the page My team at work, with the flow, a member that asks, and the log", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-code-team");
  const systemOf = body => body.system.map(part => part.text).join("\n");
  const claude = await startFakeClaude(body => {
    const system = systemOf(body);
    if (/You are (Thinker|Pomysłodawca)/.test(system)) return { blocks: [text("**Plan**: a new note `09-Early-Stopping.md` with the rule and a link from *Regularisation* in `03-Model-Training.md`. Check: the links of the notes.")] };
    if (/You are (Coder|Programista)/.test(system)) return { blocks: [text("I write the note first."), tool("w1", "write_file", { path: "09-Early-Stopping.md", text: "# Early stopping\n\nStop the training when the validation loss has not improved for 5 epochs, and keep the best weights.\n\nSee [[03-Model-Training#Regularisation]].\n" })] };
    return { blocks: [text("Looks good.\nVERDICT: PASS")] };
  });
  process.env.TYPENOVA_E2E_CLAUDE_URL = claude.url;
  const app = await startApp({ projects: [folder] });
  const item = words => app.waitFor(`(() => { const b = [...document.querySelectorAll('.pop-menu:not([hidden]) button')].find(b => ${words}.test(b.textContent)); if (!b) return false; b.click(); return true; })()`, { what: String(words) });
  try {
    await prepare(app);
    await giveKey(app);
    await prepare(app);
    await app.click("#sidebarTeamTab");
    await app.waitFor(`document.querySelector('.code-folder small')?.textContent === 'main'`, { what: "the folder with its branch", timeout: 30000 });
    await app.click(".team-choose");
    await item("/(utwórz i ustaw|make and set up)/");
    await app.click(".team-new");
    await item("/(Pomysł → Kod → Recenzja|Idea → Code → Review)/");
    await press(app, "/^(Gotowe|Done)$/", ".team-dialog");
    await app.waitFor(`/(Po kolei|One after another):/.test(document.querySelector('.team-start')?.textContent ?? '')`, { what: "the team chosen" });
    await write(app, "Explain early stopping in the notes");
    await app.waitFor(`!!document.querySelector('.team-board .code-tool.is-waiting')`, { what: "the question of the coder", timeout: 30000 });
    await shot(app, "code-team");
  } finally { await app.stop(); await claude.close(); }
});

test("settings: data and configuration", { skip, ...TIMEOUT }, async () => {
  const app = await startApp({ projects: [demoVault("shots-settings")] });
  try {
    await prepare(app);
    await app.key(",", "Comma", 188, 2);
    await app.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
    await app.evaluate(`document.querySelector('.settings-nav [data-section="data"]').click()`);
    await app.waitFor(`document.querySelector('#dataPlaces [data-store="tasks"]')`, { what: "the data section" });
    await shot(app, "settings-data");
  } finally { await app.stop(); }
});

test("settings: the incognito mode", { skip, ...TIMEOUT }, async () => {
  const vault = demoVault("shots-incognito");
  const app = await startApp({ projects: [vault] });
  try {
    await prepare(app);
    const hidden = [path.join(vault, "advanced"), path.join(vault, "08-Data-Analysis.md")];
    await app.evaluate(`localStorage.setItem('typenova.incognito.hidden', ${JSON.stringify(JSON.stringify(hidden))}); document.dispatchEvent(new CustomEvent('typenova:incognito-changed')); true`);
    await app.key(",", "Comma", 188, 2);
    await app.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
    await app.evaluate(`document.querySelector('.settings-nav [data-section="privacy"]').click(); document.getElementById('incognitoEnabled').click(); true`);
    await app.waitFor(`document.querySelectorAll('#incognitoList .incognito-item').length === 2`, { what: "the hidden list" });
    await shot(app, "incognito");
  } finally { await app.stop(); }
});

test("code blocks with their long lines wrapped", { skip, ...TIMEOUT }, async () => {
  const vault = demoVault("shots-wrap");
  fs.writeFileSync(path.join(vault, "09-Commands.md"), "# Commands\n\nThe whole pipeline in one call, with every option written out:\n\n```bash\npython -m pipeline.run --input data/raw/events.parquet --output data/clean/events.parquet --schema schemas/events.json --drop-duplicates --fill-missing median --log-level info --report reports/clean.html\n```\n\nThe report opens in the browser when the run ends.\n");
  const app = await startApp({ projects: [vault], viewMode: "split" });
  try {
    await prepare(app);
    await app.evaluate(`localStorage.setItem('typenova.wrapCode', 'true'); document.body.classList.add('wrap-code'); true`);
    await openFile(app, "09-Commands");
    await app.waitFor(`document.querySelector('.markdown-body pre.has-code-copy')`, { what: "the code block" });
    await shot(app, "wrap-code");
  } finally { await app.stop(); }
});

const localDay = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

test("the journal and the tasks of the notes on the start page", { skip, ...TIMEOUT }, async () => {
  const vault = demoVault("shots-journal");
  fs.mkdirSync(path.join(vault, "Journal"), { recursive: true });
  for (const offset of [-1, -2, -4, -5, -8, -9, -11]) fs.writeFileSync(path.join(vault, "Journal", `${localDay(offset)}.md`), "# A day\n\nNotes of the day.\n");
  fs.appendFileSync(path.join(vault, "05-Deployment.md"), `\n## Before the release\n\n- [ ] Check the rollback on staging @${localDay(-1)}\n- [ ] Tell the support team @${localDay(1)}\n- [ ] Move the old dashboards @${localDay(5)}\n`);
  const app = await startApp({ projects: [vault] });
  try {
    await prepare(app);
    await app.key("d", "KeyD", 68, 3);
    await app.waitFor(`[...document.querySelectorAll('.editor-tab.active .editor-tab-label')].some(l => l.textContent === '${localDay(0)}.md')`, { what: "today's note" });
    await app.evaluate(`document.getElementById('sidebarStartTab').click()`);
    await app.waitFor(`document.querySelectorAll('.daily-calendar .has-note').length >= 8 && document.querySelectorAll('.start-note-task').length === 3`, { what: "the journal and the tasks of the notes", timeout: 30000 });
    await shot(app, "journal");
  } finally { await app.stop(); }
});

test("the slides of a note", { skip, ...TIMEOUT }, async () => {
  const vault = demoVault("shots-slides");
  fs.writeFileSync(path.join(vault, "10-Release-Review.md"), ["# Release review", "", "What changed in the model this month.", "", "---", "", "## Drift came back", "", "- The input data moved in week 3", "- The alert fired after two days", "- Retraining took one afternoon", "", "---", "", "## Next steps", "", "1. Check the rollback on staging", "2. Tell the support team", ""].join("\n"));
  const app = await startApp({ projects: [vault] });
  try {
    await prepare(app);
    await openFile(app, "10-Release-Review");
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf('The input') } }); v.focus(); })()`);
    await app.key("F5", "F5", 116);
    await app.waitFor(`!!document.querySelector('dialog.slides-dialog[open] .slide-content h2')`, { what: "the slides" });
    await shot(app, "slides");
  } finally { await app.stop(); }
});

test("the check of the links and the comparison of two files", { skip, ...TIMEOUT }, async () => {
  const vault = demoVault("shots-links");
  fs.writeFileSync(path.join(vault, "10-Release-Review.md"), "# Release review\n\nSee [the deployment](05-Deploymnt.md), [the drift part](06-Monitoring.md#drift-alerts) and [[Feature store]].\n\n![The chart](assets/drift-week3.png)\n");
  fs.writeFileSync(path.join(vault, "05-Deployment-old.md"), fs.readFileSync(path.join(vault, "05-Deployment.md"), "utf8").replace(/\n## Rollback rule[\s\S]*$/, "\n").replace("80 ms", "120 ms").replace("- [ ] Runbook reviewed\n", ""));
  const app = await startApp({ projects: [vault] });
  try {
    await prepare(app);
    await app.evaluate(`document.getElementById('checkLinks').click()`);
    await app.waitFor(`document.querySelectorAll('dialog.broken-links-dialog[open] .broken-link').length >= 3`, { what: "the broken links", timeout: 30000 });
    await shot(app, "broken-links");
    await app.evaluate(`document.querySelector('dialog.broken-links-dialog').close()`);
    const menu = async (name, action) => {
      await app.evaluate(`(() => { const e = [...document.querySelectorAll('#projectFiles [data-file-path]')].find(r => r.dataset.filePath.endsWith(${JSON.stringify(name)})); const b = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); })()`);
      await app.waitFor(`!!document.querySelector('[data-tree-context="${action}"]')`, { what: action });
      await app.click(`[data-tree-context="${action}"]`);
    };
    await menu("05-Deployment-old.md", "compare-choose");
    await menu("05-Deployment.md", "compare-with");
    await app.waitFor(`!!document.querySelector('dialog.compare-dialog[open] .compare-text.is-current')`, { what: "the comparison" });
    await app.sleep(1200);
    await shot(app, "compare");
  } finally { await app.stop(); }
});

test("tags, replacing in the project, templates, footnotes and the quick note", { skip, ...TIMEOUT }, async () => {
  const vault = demoVault("shots-tools");
  const front = (name, lines) => { const file = path.join(vault, name); fs.writeFileSync(file, `---\n${lines.join("\n")}\n---\n\n${fs.readFileSync(file, "utf8")}`); };
  front("01-Data-Pipelines.md", ["tags: [data, pipelines]", "status: done", "owner: Ann"]);
  front("02-Feature-Engineering.md", ["tags: [data, features]", "status: in review", "owner: Ben"]);
  front("03-Model-Training.md", ["tags: [model, training]", "status: done", "owner: Ben"]);
  front("04-Evaluation.md", ["tags: [model, quality]", "status: in review", "owner: Ann"]);
  front("05-Deployment.md", ["tags: [release, model]", "status: planned", "owner: Ann"]);
  front("06-Monitoring.md", ["tags: [release, quality]", "status: planned", "owner: Ben"]);
  writeFiles(vault, { "Templates/Meeting.md": "# {title}\n\n{date}, {time}\n\n- {cursor}\n", "Templates/Decision.md": "# {title}\n", "11-Why-Small-Releases.md": "# Why small releases\n\nTeams that release often find their mistakes sooner[^1], and each of them is smaller. A release that waits a month carries the work of ten people[^2], and nobody can say which part broke the site.\n\nThe rule for the shop: one change, one release, and a way back in one click[^3].\n\n[^1]: See the review of the spring releases: nine of ten faults were noticed within an hour.\n[^2]: Counted in the log of the last quarter.\n[^3]: The steps are in *Deployment*, under *Rollback rule*.\n" });
  const app = await startApp({ projects: [vault] });
  const fill = (selector, value) => app.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.value = ${JSON.stringify(value)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  try {
    await prepare(app);
    await openFile(app, "11-Why-Small");
    await app.waitFor(`!!document.querySelector('#preview .footnotes')`, { what: "the footnotes" });
    await shot(app, "footnotes");
    await app.click("#projectTags");
    await app.waitFor(`document.querySelectorAll('.tags-fact').length > 8`, { what: "the tags" });
    await app.evaluate(`[...document.querySelectorAll('.tags-fact')].find(f => f.textContent.startsWith('#model')).click()`);
    await shot(app, "tags");
    await app.evaluate(`document.querySelector('.tags-dialog').close()`);
    await app.click("#replaceInProject");
    await fill(".replace-dialog [name=find]", "model");
    await fill(".replace-dialog [name=replace]", "classifier");
    await app.evaluate(`document.querySelector('.replace-dialog [name=wholeWord]').click()`);
    await app.waitFor(`document.querySelectorAll('.replace-place').length > 5`, { what: "the places" });
    await app.evaluate(`document.querySelectorAll('.replace-file input')[1].click()`);
    await shot(app, "replace");
    await app.evaluate(`document.querySelector('.replace-dialog').close()`);
    await app.evaluate(`(() => { const row = document.querySelector('#projectFiles [data-file-path]'); row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 200 })); })()`);
    await app.evaluate(`[...document.querySelectorAll('#treeContextMenu button')].find(b => /New file/.test(b.textContent)).click()`);
    await app.waitFor(`document.getElementById('newProjectFileDialog').open && !document.getElementById('newProjectFileTemplates').hidden`, { what: "the templates" });
    await fill("#newProjectFileName", "Planning-meeting.md");
    await fill("#newProjectFileTemplate", "Meeting.md");
    await app.evaluate(`document.getElementById('newProjectFileTemplateAlways').click()`);
    await shot(app, "templates");
    await app.evaluate(`document.getElementById('newProjectFileDialog').close()`);
    // The small window of the quick note is a page of its own.
    await app.evaluate(`window.__TAURI_INTERNALS__.invoke('quick_show')`);
    let page;
    for (let i = 0; i < 60 && !page; i++) { page = (await (await fetch(`http://127.0.0.1:${app.port}/json`)).json()).find(item => /quick\.html/.test(item.url)); await app.sleep(200); }
    const socket = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map();
    await new Promise(resolve => { socket.onopen = resolve; });
    socket.onmessage = event => { const message = JSON.parse(event.data); waiting.get(message.id)?.(message.result); };
    let id = 0;
    const send = (method, params = {}) => new Promise(resolve => { waiting.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })); });
    await app.sleep(1500);
    await send("Emulation.setDeviceMetricsOverride", { width: 520, height: 236, deviceScaleFactor: 2, mobile: false });
    await send("Runtime.evaluate", { expression: `(() => { const t = document.getElementById('quickText'); t.value = 'Ask Ann about the date of the spring release'; t.dispatchEvent(new Event('input')); t.blur(); })()` });
    await app.sleep(400);
    fs.writeFileSync(path.join(OUT, "typenova-quick-note.png"), Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
    socket.close();
  } finally { await app.stop(); }
});

test("own snippets and the daily goal of writing", { skip, ...TIMEOUT }, async () => {
  const vault = demoVault("shots-writing");
  const app = await startApp({ projects: [vault] });
  try {
    await prepare(app);
    await app.evaluate(`localStorage.setItem('typenova.writingGoal', '500'); localStorage.setItem('typenova.writingDays', JSON.stringify({ '${localDay(-1)}': { words: 640, minutes: 52, last: 600 }, '${localDay(-2)}': { words: 510, minutes: 40, last: 600 }, '${localDay(0)}': { words: 312, minutes: 48, last: 600 } })); true`);
    await app.stop();
  } catch (error) { await app.stop({ force: true }); throw error; }
  const again = await startApp({ reset: false });
  try {
    await prepare(again);
    await again.key(",", "Comma", 188, 2);
    await again.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
    await again.evaluate(`document.querySelector('.settings-nav [data-section="write"]').click(); true`);
    for (const [name, trigger, body] of [["Meeting", ";meet", "## Meeting {date}\\n\\n- {cursor}\\n"], ["Release note", ";rel", "### Release {date}\\n\\nWhat changed:\\n"], ["Signature", ";sig", "Kind regards"]]) {
      await again.click("#snippetAdd");
      await again.waitFor(`!!document.querySelector('dialog.snippet-dialog[open]')`, { what: "the dialog of a snippet" });
      await again.evaluate(`(() => { const d = document.querySelector('dialog.snippet-dialog[open]'), [n, t] = d.querySelectorAll('.name-dialog-input'); n.value = ${JSON.stringify(name)}; t.value = ${JSON.stringify(trigger)}; d.querySelector('textarea').value = "${body}"; d.querySelector('button.primary').click(); })()`);
      await again.waitFor(`!document.querySelector('dialog.snippet-dialog[open]')`, { what: "the snippet saved" });
    }
    await again.evaluate(`document.getElementById('snippetList').scrollIntoView({ block: 'center' }); true`);
    await shot(again, "snippets");
    await again.evaluate(`document.getElementById('settingsDialog').close(); true`);
    await openFile(again, "06-Monitoring");
    await again.click("#goalStatus");
    await again.waitFor(`!document.getElementById('goalPop').hidden`, { what: "the goal" });
    await again.evaluate(`document.activeElement.blur(); true`);
    await again.screenshot(path.join(OUT, "typenova-writing-goal.png"));
  } finally { await again.stop(); }
});

// Needs the model of speech and a recording: TYPENOVA_WHISPER names a folder with its files and en.wav (see dictation.e2e.mjs).
test("dictation into a note", { skip: skip || (!process.env.TYPENOVA_WHISPER && "the model of speech is not here"), ...TIMEOUT }, async () => {
  const vault = demoVault("shots-dictation"), model = path.join(appData(), "dictation-model");
  fs.writeFileSync(path.join(vault, "10-Meeting.md"), "# Meeting\n\n## What we agreed\n\n");
  process.env.TYPENOVA_E2E_AUDIO = path.join(process.env.TYPENOVA_WHISPER, "en.wav");
  const app = await startApp({ projects: [vault], viewMode: "write" });
  try {
    await prepare(app);
    fs.mkdirSync(model, { recursive: true });
    for (const name of ["tokenizer.json", "encoder_model_int8.onnx", "decoder_model_merged_int8.onnx"]) fs.copyFileSync(path.join(process.env.TYPENOVA_WHISPER, name), path.join(model, name));
    await openFile(app, "10-Meeting");
    await app.click("#modeWrite");
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); })()`);
    await app.key("m", "KeyM", 77, 3);
    await app.waitFor(`document.querySelector('.cm-content').innerText.includes('Friday')`, { what: "the first sentence", timeout: 60000 });
    await shot(app, "dictation");
  } finally { await app.stop({ force: true }); fs.rmSync(model, { recursive: true, force: true }); delete process.env.TYPENOVA_E2E_AUDIO; }
});

// ---- The pictures that were there before

const palette = async (app, words) => {
  await app.key("P", "KeyP", 80, 10);
  await app.waitFor(`document.querySelector('#commandPalette input, .command-palette input, dialog[open] input[type=search], dialog[open] input')`, { what: "the palette" });
  await app.type(words);
  await app.sleep(300);
  await app.key("Enter", "Enter", 13);
  await app.sleep(800);
};
const day = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

/** Tasks, sticky notes and a motto, written where the program keeps them, before it starts again. */
function seedStart(vault) {
  const folder = path.join(appData(), "workspace");
  fs.mkdirSync(folder, { recursive: true });
  const stage = (id, name, closes = false) => ({ id, name, closes });
  const now = new Date().toISOString();
  const task = (id, stageId, title, priority, due, tags = []) => ({ id, board: "work", stage: stageId, title, note: "", priority, due, tags, created: now, closed: null, archived: null });
  fs.writeFileSync(path.join(folder, "tasks.json"), JSON.stringify({ version: 1, boards: [{ id: "work", name: "Work", stages: [stage("idea", "Idea"), stage("todo", "Todo"), stage("doing", "In progress"), stage("done", "Done", true)] }, { id: "home", name: "Home", stages: [stage("h1", "Todo"), stage("h2", "Done", true)] }], tasks: [
    task("t1", "doing", "Write the chapter on drift detection", 1, day(-1), ["handbook"]), task("t2", "todo", "Check the evaluation numbers", 1, day(0), ["review"]),
    task("t3", "todo", "Describe how to restore a backup", 2, null, ["ops"]), task("t4", "idea", "Compare two layouts of the report", 3, null), task("t5", "todo", "Invite people to the review", 2, day(6), ["review"]),
    task("t6", "idea", "A glossary of the terms", 3, null, ["handbook"]),
  ] }, null, 1));
  fs.writeFileSync(path.join(folder, "sticky-notes.json"), JSON.stringify({ version: 1, notes: [
    { id: "n1", text: "Ask Ola about the date of the tests before we confirm the release", colour: "coral", created: now },
    { id: "n2", text: "Rollback rule: one click, then a note", colour: "mint", created: now }, { id: "n3", text: "Buy coffee", colour: "yellow", created: now },
  ] }, null, 1));
  const used = ["05-Deployment", "01-Data-Pipelines", "06-Monitoring", "03-Model-Training", "04-Evaluation"].map((name, index) => ({ path: path.join(vault, `${name}.md`), weight: 9 - index, last: Date.now() - index * 3600000 }));
  fs.writeFileSync(path.join(folder, "usage.json"), JSON.stringify({ version: 1, notes: used }));
  fs.writeFileSync(path.join(folder, "mottos.json"), JSON.stringify({ version: 1, mottos: ["Finish one thing before you start the next."] }));
}

test("the editor: the interface, the groups, the preview, diagrams and formulas", { skip, ...TIMEOUT }, async () => {
  const app = await startApp({ projects: [demoVault("shots-editor")] });
  try {
    await prepare(app);
    await openFile(app, "06-Monitoring");
    await app.evaluate(`document.getElementById('modeWrite').click()`);
    await app.sleep(800);
    await shot(app, "interface");
    await app.evaluate(`document.getElementById('modeSplit').click()`);
    await openFile(app, "04-Evaluation");
    await app.evaluate(`(() => { const pre = [...document.querySelectorAll('#preview .mermaid, #preview svg')][0]; pre?.scrollIntoView({ block: 'center' }); return true; })()`);
    await app.sleep(1500);
    await shot(app, "live-preview");
    // The diagram and the formula editors open on what the caret is in.
    await app.evaluate(`(() => { const lines = document.querySelector('.cm-content').innerText.split('\\n'); return true; })()`);
    await palette(app, "Insert: a diagram");
    await app.waitFor(`document.querySelector('dialog.mermaid-dialog[open]')`, { what: "the diagram editor" });
    await app.sleep(1200);
    await shot(app, "mermaid-editor");
    await app.key("Escape", "Escape", 27);
    await app.sleep(400);
    await palette(app, "Insert: a formula");
    await app.waitFor(`document.querySelector('dialog.formula-dialog[open]')`, { what: "the formula editor" });
    await app.evaluate(`(() => { const box = document.querySelector('dialog.formula-dialog[open] textarea, dialog.formula-dialog[open] .cm-content'); if (box && 'value' in box) { box.value = '\\\\hat{y} = \\\\sigma\\\\left( \\\\sum_{i=1}^{n} w_i x_i + b \\\\right)'; box.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
    await app.sleep(1000);
    await shot(app, "math-editor");
    await app.key("Escape", "Escape", 27);
    // Two groups side by side.
    await openFile(app, "03-Model-Training");
    await app.key("\\", "Backslash", 220, 2);
    await app.sleep(800);
    await openFile(app, "05-Deployment");
    await app.sleep(800);
    await shot(app, "editor-groups");
  } finally { await app.stop(); }
});

test("bookmarks and highlights", { skip, ...TIMEOUT }, async () => {
  const app = await startApp({ projects: [demoVault("shots-marks")] });
  try {
    await prepare(app);
    await openFile(app, "03-Model-Training");
    await app.evaluate(`document.getElementById('modeSplit').click()`);
    const mark = async (line, highlight) => {
      await app.evaluate(`(() => { const lines = [...document.querySelectorAll('.cm-line')]; const target = lines.find(l => l.textContent.includes(${JSON.stringify(line)})); const range = document.createRange(); range.selectNodeContents(target); const s = getSelection(); s.removeAllRanges(); s.addRange(range); document.querySelector('.cm-content').focus(); return true; })()`);
      await app.sleep(200);
      if (highlight) await app.key("H", "KeyH", 72, 10); else await app.key("F2", "F2", 113, 2);
      await app.sleep(500);
    };
    await mark("## Optimisation", false);
    await mark("## Hyperparameter search", false);
    await mark("Learning-rate schedules", true);
    await mark("Cross-validation", true);
    await app.evaluate(`document.getElementById('sidebarDocumentTab').click()`);
    await app.sleep(1000);
    await shot(app, "bookmarks");
    await palette(app, "Highlights: show the highlights panel");
    await app.sleep(1000);
    await shot(app, "highlights");
  } finally { await app.stop(); }
});

test("the start page, the tasks and the search by meaning", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-start");
  let app = await startApp({ projects: [folder] });
  try { await prepare(app); for (const name of ["05-Deployment", "01-Data-Pipelines", "06-Monitoring", "03-Model-Training", "04-Evaluation"]) await openFile(app, name); } finally { await app.stop(); }
  seedStart(folder);
  app = await startApp({ reset: false });
  try {
    await prepare(app);
    await app.evaluate(`document.getElementById('startPage').hidden && document.getElementById('sidebarStartTab').click()`);
    await app.waitFor(`!document.getElementById('startPage').hidden`, { what: "the start page" });
    await app.sleep(1500);
    await shot(app, "start");
    await app.click("#sidebarTasksTab");
    await app.waitFor(`document.querySelector('#tasksPage [data-task]')`, { what: "the board" });
    await shot(app, "tasks");
    await app.click("#sidebarTasksTab");
    await app.key("F", "KeyF", 70, 10);
    await app.sleep(600);
    await app.type("why did the model get worse after release");
    // The model reads the notes in the background; typing again shows the results once all are known.
    for (let round = 0; round < 15 && !await app.evaluate(`/A click shows the passage/.test(document.body.innerText)`); round++) {
      await app.sleep(8000);
      await app.type(" ");
      await app.key("Backspace", "Backspace", 8);
      await app.sleep(1500);
    }
    await app.sleep(1500);
    await shot(app, "note-search");
  } finally { await app.stop(); }
});

test("the Changes view, the map of links and the assistant", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-map");
  fs.appendFileSync(path.join(folder, "05-Deployment.md"), "\nKeep the last three versions ready to go back to.\n");
  fs.appendFileSync(path.join(folder, "06-Monitoring.md"), "\nAlert when the drift score stays high for an hour.\n");
  const app = await startApp({ projects: [folder] });
  try {
    await prepare(app);
    await openFile(app, "05-Deployment");
    await app.evaluate(`document.getElementById('sidebarChangesTab').click()`);
    await app.sleep(2500);
    await shot(app, "changes");
    await app.evaluate(`document.getElementById('sidebarFilesTab').click()`);
    await app.click("#sidebarMapTab");
    await app.waitFor(`!document.getElementById('brainView').hidden`, { what: "the map" });
    await app.sleep(3000);
    await app.evaluate(`document.getElementById('brainFilesButton').click()`);
    await app.sleep(1500);
    await shot(app, "graph-filters");
    await app.evaluate(`document.getElementById('brainCloseFiltersButton')?.click(); document.getElementById('brainTreeModeButton').click()`);
    await app.sleep(2000);
    // A section chosen in the tree: it is shown beside, with the sections related to it.
    await app.evaluate(`(() => { const all = [...document.querySelectorAll('#brainWorkspaceContent *')].filter(e => e.children.length === 0 && e.textContent.trim() === 'Ingestion'); const card = all[0]?.closest('[data-key], [role=treeitem], button, .tree-node, div'); (card ?? all[0])?.dispatchEvent(new MouseEvent('click', { bubbles: true })); (card ?? all[0])?.click?.(); return !!card; })()`);
    await app.sleep(2000);
    await shot(app, "graph-tree");
    await app.evaluate(`document.getElementById('brainExit').click()`);
    // The assistant: on, its options, and the chat beside a document.
    await app.key(",", "Comma", 188, 2);
    await app.evaluate(`document.querySelector('.settings-nav [data-section="ai"]').click(); const t = document.getElementById('aiEnabledToggle'); if (!t.checked) t.click(); true`);
    await app.sleep(500);
    await app.evaluate(`document.getElementById('settingsDialog').close(); true`);
    await app.evaluate(`document.getElementById('aiOpenOptions')?.click(); true`);
    await app.sleep(1500);
    await shot(app, "ai-options");
    await app.key("Escape", "Escape", 27);
    // The chat with a key (it is not sent anywhere here): what goes with a message is listed, the document and the selected section.
    await app.evaluate(`window.__TAURI_INTERNALS__.invoke('secret_store', { name: 'anthropic-api-key', value: 'sk-ant-demo-0000000000' }).then(() => { setTimeout(() => location.reload(), 50); return true; })`);
    await app.sleep(2500);
    await app.ready();
    await openFile(app, "06-Monitoring");
    await app.evaluate(`(() => { const lines = [...document.querySelectorAll('.cm-line')]; const first = lines.find(l => l.textContent.startsWith('## Drift Detection')); const last = lines.find(l => l.textContent.startsWith('Drift means')); const range = document.createRange(); range.setStartBefore(first); range.setEndAfter(last); const s = getSelection(); s.removeAllRanges(); s.addRange(range); document.querySelector('.cm-content').focus(); return true; })()`);
    await app.sleep(400);
    await app.key("M", "KeyM", 77, 10);
    await app.sleep(800);
    await app.evaluate(`(() => { const input = document.getElementById('aiInput'); if (input) { input.value = 'How do I tell covariate drift from concept drift?'; input.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
    await app.sleep(1500);
    await shot(app, "ai-chat");
  } finally { await app.stop(); }
});

test("the Git window: the changes of a commit, and a commit of the work", { skip, ...TIMEOUT }, async () => {
  const folder = demoVault("shots-git");
  fs.appendFileSync(path.join(folder, "06-Monitoring.md"), "\nAlert when the drift score stays high for an hour.\n");
  fs.writeFileSync(path.join(folder, "09-Glossary.md"), "# Glossary\n\n**Drift**: the data seen in production differs from the data seen in training.\n");
  const app = await startApp({ projects: [folder] });
  try {
    await prepare(app);
    await app.evaluate(`localStorage.setItem('typenova.git.layout', 'review'); document.getElementById('sidebarGitHistory').click()`);
    await app.waitFor(`document.querySelector('dialog.git-dialog[open] .git-commits .git-row')`, { what: "the Git window", timeout: 30000 });
    await app.evaluate(`document.querySelector('dialog.git-dialog[open] .git-commits .git-row').click()`);
    await app.waitFor(`document.querySelector('dialog.git-dialog[open] .git-review-middle .git-diff-line.add')`, { what: "the change of the commit" });
    await shot(app, "git-review");
    await app.evaluate(`document.querySelector('dialog.git-dialog[open] .git-work-entry').click()`);
    await app.waitFor(`document.querySelectorAll('dialog.git-dialog[open] .git-work-file').length >= 2`, { what: "the work" });
    await app.evaluate(`(() => { const box = document.querySelector('dialog.git-dialog[open] .git-commit-form textarea'); box.value = 'Alerting rule and a glossary'; return true; })()`);
    await app.sleep(800);
    await shot(app, "git-commit");
  } finally { await app.stop(); }
});
