// The agent files of the "Code" page against the real program: the person's own instructions and skills for every project, a project whose agent files are
// kept outside of the repository (in the data of the program), and moving them into the repository and out again. The Claude API is played by a server
// on this computer.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { appData, exeExists, readText, writeFiles } from "./harness.mjs";
import { git } from "./helpers.mjs";
import { giveKey, idle, press, project, shot, start, write } from "./code-steps.mjs";
import { startFakeClaude, text, tool } from "./fake-claude.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const DIALOG = ".code-kit-dialog[open]";
const status = app => app.evaluate(`document.querySelector('${DIALOG} .code-kit-status')?.textContent ?? ''`);

const CONFIRM = ".code-kit-confirm[open]";
/** Agrees to the move the window asks about (it names the files first) and answers what it named. */
async function agree(app) {
  await app.waitFor(`document.querySelector('${CONFIRM}')`, { what: "the question before the move" });
  const named = await app.evaluate(`document.querySelector('${CONFIRM}').innerText`);
  await press(app, "/^(Przenieś|Move)$/", CONFIRM);
  return named;
}

/** Chooses how the project is kept, agrees to the move and waits for its report. */
async function keep(app, mode) {
  await app.evaluate(`document.querySelector('${DIALOG} .code-kit-status').textContent = ''`);
  await app.evaluate(`document.querySelector('${DIALOG} input[value=${mode}]').click()`);
  await agree(app);
  await app.waitFor(`/Przeniesiono|Files moved|Gotowe|Done\\./.test(document.querySelector('${DIALOG} .code-kit-status')?.textContent ?? '')`, { timeout: 30000, what: `the move to ${mode}` });
  await app.waitFor(`document.querySelector('${DIALOG} input[value=${mode}]')?.checked && !document.querySelector('${DIALOG} input[value=${mode}]').disabled`, { what: "the window drawn again" });
  return status(app);
}

test("the person's own files reach every project, and a project's agent files stay out of the repository until it is told otherwise", { skip, timeout: 300000 }, async () => {
  const folder = project("code-kit", { "a.md": "one\n", "AGENTS.md": "Committed rule: sparrow.\n" });
  git(folder, "add", "AGENTS.md");
  fs.writeFileSync(path.join(folder, "CLAUDE.md"), "Kept rule: owl.\n");
  const claude = await startFakeClaude((_body, number) => [
    { blocks: [text("Hello.")] },
    { blocks: [tool("r1", "read_file", { path: "CLAUDE.md" })] },
    { blocks: [tool("w1", "write_file", { path: "CLAUDE.md", text: "Changed by the agent.\n" })] },
    { blocks: [text("Done.")] },
  ][number - 1] ?? { blocks: [text("Nothing more.")] });
  const app = await start(claude, { projects: [folder] });
  const kit = path.join(appData(), "agent-files");
  try {
    writeFiles(path.join(kit, "library", ".claude"), { "skills/heron/SKILL.md": "---\nname: heron\ndescription: Watches birds by the water\n---\nLook at the water.\n", "rules/mine.md": "Always greet with: heron.\n" });
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`document.querySelector('.code-folder small')?.textContent === 'main'`, { what: "the folder with its branch" });
    await app.waitFor(`[...document.querySelectorAll('#codePage button')].some(b => /Pliki agenta: w repozytorium|Agent files: in the repository/.test(b.textContent))`, { what: "how the agent files are kept" });
    // The person's own files stay in the data of the program, and the agent reads them from there in a project kept in the repository too.
    assert.ok(!fs.existsSync(path.join(folder, ".claude")), "nothing of the person's files comes into the repository");
    const own = await app.invoke("agent_context", { root: folder });
    assert.ok(own.instructions.some(item => /Always greet with: heron/.test(item.text)), "the person's rule reaches a project in the repository");
    assert.ok(own.skills.some(item => item.name === "heron" && item.source === "user"), "and the skill too");
    await shot(app, "kit-welcome");
    await press(app, "/Pliki agenta|Agent files/");
    await app.waitFor(`document.querySelector('${DIALOG} .code-kit-project-files')`, { what: "the window of the agent files" });
    // What belongs to this repository and what holds everywhere are two parts, chosen with a switch.
    assert.equal(await app.evaluate(`document.querySelector('${DIALOG} .code-kit-mine')`), null, "the global part is not mixed in");
    await app.evaluate(`document.querySelector('${DIALOG} .code-kit-parts [data-part="global"]').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .code-kit-mine .code-kit-item')`, { what: "the global part" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('${DIALOG} .code-kit-mine .code-kit-item b')].map(b => b.textContent)`), ["mine", "heron"]);
    assert.match(await app.evaluate(`document.querySelector('${DIALOG}').innerText`), /Watches birds by the water/);
    assert.equal(await app.evaluate(`document.querySelector('${DIALOG} .code-kit-project-files')`), null);
    await app.evaluate(`document.querySelector('${DIALOG} .code-kit-parts [data-part="project"]').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .code-kit-project-files')`, { what: "the part of the repository again" });
    // The agent files the project has are listed by themselves.
    const listed = await app.evaluate(`document.querySelector('${DIALOG} .code-kit-project-files').innerText`);
    assert.match(listed, /CLAUDE\.md/);
    assert.match(listed, /AGENTS\.md[\s\S]*(w git|in git)/, "what git keeps is marked");
    // Nothing moves without agreement: the question names the files, and Cancel puts the choice back.
    await app.evaluate(`document.querySelector('${DIALOG} input[value=outside]').click()`);
    await app.waitFor(`document.querySelector('${CONFIRM}')`, { what: "the question" });
    assert.match(await app.evaluate(`document.querySelector('${CONFIRM}').innerText`), /CLAUDE\.md[\s\S]*AGENTS\.md/, "what moves and what stays in git");
    await press(app, "/^(Anuluj|Cancel)$/", CONFIRM);
    await app.waitFor(`document.querySelector('${DIALOG} input[value=repo]')?.checked && !document.querySelector('${DIALOG} input[value=repo]').disabled`, { what: "the choice put back" });
    assert.ok(fs.existsSync(path.join(folder, "CLAUDE.md")), "nothing moved");
    assert.match(await keep(app, "outside"), /Przeniesiono plików: 1\.|Files moved: 1\./, "the untracked CLAUDE.md is moved");
    assert.ok(!fs.existsSync(path.join(folder, ".claude")), "the unchanged copies of the person's files are taken away");
    await press(app, "/^(Gotowe|Done)$/", DIALOG);
    // A file another program writes into the project later is offered to be moved too.
    fs.writeFileSync(path.join(folder, "CLAUDE.local.md"), "Local rule: wren.\n");
    await press(app, "/Pliki agenta|Agent files/");
    await press(app, "/Przenieś do TypeNova|Move them into TypeNova/", DIALOG);
    assert.match(await agree(app), /CLAUDE\.local\.md/);
    await app.waitFor(`/Przeniesiono plików: 1|Files moved: 1/.test(document.querySelector('${DIALOG} .code-kit-status')?.textContent ?? '')`, { what: "CLAUDE.local.md moved" });
    const kept = path.join(kit, "projects", path.basename(folder));
    assert.ok(!fs.existsSync(path.join(folder, "CLAUDE.md")) && !fs.existsSync(path.join(folder, "CLAUDE.local.md")) && fs.existsSync(path.join(folder, "AGENTS.md")), "only what git does not keep left the project");
    assert.equal(readText(path.join(kept, "CLAUDE.md")), "Kept rule: owl.\n");
    await shot(app, "kit");
    await press(app, "/^(Gotowe|Done)$/", DIALOG);

    await write(app, "Hello");
    await idle(app);
    const rules = JSON.stringify(claude.requests[0].body.system);
    assert.match(rules, /Kept rule: owl/, "the kept file is read from the data");
    assert.match(rules, /Local rule: wren/);
    assert.match(rules, /Always greet with: heron/, "the person's rule reaches the project");
    assert.match(rules, /heron: Watches birds by the water/, "and the skill too");
    assert.doesNotMatch(rules, /sparrow/, "AGENTS.md is read only when there is no CLAUDE.md");

    await write(app, "Change it");
    await app.waitFor(`document.querySelector('.code-tool.is-waiting .code-diff')`, { timeout: 60000, what: "the question about CLAUDE.md" });
    await press(app, "/^(Zezwól|Allow)$/");
    await idle(app);
    assert.equal(readText(path.join(kept, "CLAUDE.md")), "Changed by the agent.\n", "the agent writes the kept file");
    assert.ok(!fs.existsSync(path.join(folder, "CLAUDE.md")), "and nothing comes into the project");
    assert.match(JSON.stringify(claude.requests[2].body.messages.at(-1)), /Kept rule: owl/, "it reads the kept file under the name of the project's own");

    await app.evaluate(`[...document.querySelectorAll('.code-head .menu-holder > button')].at(-1).click()`);
    await press(app, "/Pliki agenta|Agent files/", ".code-head .pop-menu:not([hidden])");
    await app.waitFor(`document.querySelector('${DIALOG} input[value=repo]')`, { what: "the window again" });
    const toRepo = await keep(app, "repo");
    assert.match(toRepo, /Przeniesiono plików: 2|Files moved: 2/);
    assert.doesNotMatch(toRepo, /Skopiowano|copied/);
    assert.equal(readText(path.join(folder, "CLAUDE.md")), "Changed by the agent.\n");
    assert.ok(!fs.existsSync(path.join(folder, ".claude", "skills", "heron")) && !fs.existsSync(path.join(folder, ".claude", "rules", "mine.md")), "the person's files stay in the data");
    await shot(app, "kit-repo");

    const back = await keep(app, "outside");
    assert.match(back, /AGENTS\.md/, "what git keeps is named and stays");
    assert.ok(!fs.existsSync(path.join(folder, "CLAUDE.md")) && !fs.existsSync(path.join(folder, ".claude")) && fs.existsSync(path.join(folder, "AGENTS.md")));
    assert.equal(readText(path.join(kept, "CLAUDE.md")), "Changed by the agent.\n");
    assert.ok(!fs.existsSync(path.join(kept, ".claude", "rules", "mine.md")), "the copies of the person's files are not kept twice");
    await press(app, "/^(Gotowe|Done)$/", DIALOG);
  } finally {
    await app.stop();
    await claude.close();
  }
});

test("only instructions, skills and the like are agent files: copies of the repository in .claude are not listed and not moved", { skip, timeout: 180000 }, async () => {
  const folder = project("code-kit-shape", {
    "a.md": "one\n",
    "app/CLAUDE.md": "Rules of the app.\n",
    "skills/audit/SKILL.md": "---\nname: audit\ndescription: Audits the system\n---\nLook.\n",
    "skills/audit/checklist.md": "- one\n",
    ".claude/skills/build-all/SKILL.md": "---\nname: build-all\n---\nBuild.\n",
    ".claude/settings.local.json": "{}\n",
    ".claude/launch.json": "{}\n",
    ".claude/worktrees/copy/CLAUDE.md": "a copy\n",
    ".claude/worktrees/copy/src/x.php": "<?php\n",
  });
  const claude = await startFakeClaude(() => ({ blocks: [text("Hi.")] }));
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await app.waitFor(`[...document.querySelectorAll('#codePage button')].some(b => /Pliki agenta|Agent files/.test(b.textContent))`, { what: "the button of the agent files" });
    await press(app, "/Pliki agenta|Agent files/");
    await app.waitFor(`document.querySelector('${DIALOG} .code-kit-project-files li')`, { what: "the agent files of the project" });
    const groups = await app.evaluate(`[...document.querySelectorAll('${DIALOG} .code-kit-project-files h4')].map(h => ({ title: h.textContent, items: [...h.nextElementSibling.nextElementSibling.querySelectorAll('b')].map(b => b.textContent) }))`);
    assert.deepEqual(groups, [
      { title: "Instructions (1)", items: ["CLAUDE.md"] },
      { title: "Skills (2)", items: ["build-all", "audit"] },
      { title: "Settings (1)", items: ["settings.local.json"] },
    ], JSON.stringify(groups));
    assert.doesNotMatch(await app.evaluate(`document.querySelector('${DIALOG} .code-kit-project-files').innerText`), /worktrees|launch\.json/, "the copy of the repository and other programs' files are not agent files");
    await shot(app, "kit-shape");
    // The skills in skills/ and the instructions of folders reach the agent only after the switch of the project is turned on.
    const skillsOfAgent = async () => (await app.invoke("agent_context", { root: folder })).skills.filter(item => item.source === "project").map(item => item.name);
    const foldersOfAgent = async () => (await app.invoke("agent_context", { root: folder })).folders.map(item => item.name);
    assert.equal(await app.evaluate(`document.querySelector('${DIALOG} .code-kit-more input').checked`), false, "off until it is turned on");
    assert.match(await app.evaluate(`document.querySelector('${DIALOG} .code-kit-more').innerText`), /(skills\/|skills\/ folder): 1[\s\S]*(podfolderów|of folders): 1/);
    assert.deepEqual([await skillsOfAgent(), await foldersOfAgent()], [["build-all"], []]);
    await app.evaluate(`document.querySelector('${DIALOG} .code-kit-more input').click()`);
    await app.waitFor(`document.querySelector('${DIALOG} .code-kit-more input')?.checked && !document.querySelector('${DIALOG} .code-kit-more input').disabled`, { what: "the switch turned on" });
    assert.deepEqual([await skillsOfAgent(), await foldersOfAgent()], [["build-all", "audit"], ["app"]], "now the agent gets them");
    // Kept outside: the instructions and skills move, the copy of the repository stays where it is.
    await app.evaluate(`document.querySelector('${DIALOG} input[value=outside]').click()`);
    const named = await agree(app);
    assert.doesNotMatch(named, /worktrees/);
    await app.waitFor(`/Przeniesiono|Files moved/.test(document.querySelector('${DIALOG} .code-kit-status')?.textContent ?? '')`, { what: "the move", timeout: 30000 });
    assert.ok(!fs.existsSync(path.join(folder, "skills", "audit", "SKILL.md")) && !fs.existsSync(path.join(folder, "app", "CLAUDE.md")), "the skill and the instructions moved");
    assert.ok(fs.existsSync(path.join(folder, ".claude", "worktrees", "copy", "src", "x.php")) && fs.existsSync(path.join(folder, ".claude", "launch.json")), "the copy of the repository and launch.json stayed");
    assert.ok(fs.existsSync(path.join(folder, "a.md")));
  } finally {
    await app.stop();
    await claude.close();
  }
});
