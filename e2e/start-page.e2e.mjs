// The start page and the tasks in the real program: the notes used most, the last versions of the projects, sticky notes, mottos, and a board whose cards are dragged, closed and archived. All of it is there after a restart.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appData, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { git, ignorableProblem, makeRepo, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const write = (app, selector, text) => app.evaluate(`(() => { const f = document.querySelector(${JSON.stringify(selector)}); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const column = (app, index) => app.evaluate(`[...document.querySelectorAll('.task-stage')][${index}] ? [...[...document.querySelectorAll('.task-stage')][${index}].querySelectorAll('.task-title')].map(t => t.textContent) : null`);
const press = (app, selector, text) => app.evaluate(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find(b => ${text}.test(b.textContent)); b.click(); return true; })()`);
async function dragCard(app, title, to) {
  const box = selector => app.evaluate(`(() => { const r = (${selector}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const from = await box(`[...document.querySelectorAll('.task-card')].find(c => c.querySelector('.task-title').textContent === ${JSON.stringify(title)})`), end = await box(to);
  const mouse = (type, x, y) => app.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  await mouse("mousePressed", from.x, from.y);
  for (let step = 1; step <= 8; step++) await mouse("mouseMoved", from.x + (end.x - from.x) * step / 8, from.y + (end.y - from.y) * step / 8);
  await app.sleep(80);
  await mouse("mouseReleased", end.x, end.y);
  await app.sleep(150);
}

test("the start page shows the notes used most, the last versions, the notes on paper and a motto, also after a restart", { skip, timeout: 150000 }, async () => {
  const { work } = makeRepo("start-page", { "often.md": "# Often\n", "once.md": "# Once\n" });
  for (const subject of ["Second", "Third", "Fourth"]) { fs.appendFileSync(path.join(work, "often.md"), `${subject}\n`); git(work, "commit", "-q", "-am", subject); }
  // Outside of this repository: a folder that really is in no repository.
  const plain = writeFiles(fs.mkdtempSync(path.join(os.tmpdir(), "typenova-plain-")), { "p.md": "# P\n" });
  const second = makeRepo("start-second", { "s.md": "# S\n" }).work;
  let app = await startApp({ projects: [work, plain, second] });
  try {
    await app.ready();
    await openNote(app, "once.md", "Once"); await app.sleep(3500);
    await openNote(app, "often.md", "Often"); await app.sleep(3500);
    await app.click("#sidebarStartTab");
    await app.waitFor(`document.querySelectorAll('.start-notes .start-row').length === 2 && document.querySelectorAll('.start-project:first-of-type .start-row').length === 3`, { what: "the notes and the versions" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.start-notes .start-row b')].map(b => b.textContent)`), ["often", "once"]);
    assert.equal(await app.evaluate(`document.querySelectorAll('.start-project').length`), 2, "both projects with git, and not the folder without it");
    assert.equal(await app.evaluate(`document.querySelector('.start-commits').textContent.includes(${JSON.stringify(path.basename(plain))})`), false);
    assert.deepEqual(await app.evaluate(`[...document.querySelector('.start-project').querySelectorAll('.start-row b')].map(b => b.textContent)`), ["Fourth", "Third", "Second"], "the last three of the project");
    if (process.env.SHOT) await app.screenshot(process.env.SHOT);

    await app.click(".sticky-stack");
    await app.waitFor(`document.activeElement.matches('.sticky-spread textarea')`, { what: "a new sheet to write on" });
    await app.type("Call the shop");
    await app.click(".sticky-new"); await app.type("Second note");
    await app.click(".sticky-new"); await app.key("Escape", "Escape", 27);
    await app.waitFor(`!document.querySelector('.sticky-dialog').open && document.querySelectorAll('.sticky-stack .sticky-sheet').length === 2`, { what: "the stack of two, without the empty sheet" });
    assert.equal(await app.evaluate(`document.querySelector('.sticky-stack').lastElementChild.textContent`), "Second note", "the newest is on top");

    await press(app, ".start-motto button", "/motto/");
    await write(app, ".motto-dialog textarea", "One thing at a time\n\nSlow is smooth\nOne thing at a time");
    await app.click(".motto-dialog .primary");
    const motto = () => app.evaluate(`document.querySelector('.start-motto p').textContent`);
    const first = await motto();
    await press(app, ".start-motto button", "/Next|Następne/");
    assert.deepEqual([first, await motto()].sort(), ["One thing at a time", "Slow is smooth"]);

    await app.evaluate(`document.querySelectorAll('.start-notes .start-row')[1].click()`);
    await app.waitFor(`document.getElementById('startPage').hidden && document.querySelector('.editor-tab.active .editor-tab-label').textContent === 'once.md'`, { what: "the note opened from the page" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
    await app.sleep(500);
  } finally { await app.stop(); }
  app = await startApp({ reset: false });
  try {
    await app.ready();
    await app.click("#sidebarStartTab");
    await app.waitFor(`document.querySelectorAll('.start-notes .start-row').length === 2 && document.querySelectorAll('.sticky-stack .sticky-sheet').length === 2 && !!document.querySelector('.start-motto p')`, { what: "everything after the restart" });
  } finally { await app.stop({ force: true }); }
});

test("tasks are written, dragged, closed and archived after three days, and the most urgent are on the start page", { skip, timeout: 150000 }, async () => {
  let app = await startApp();
  const todo = `[...document.querySelectorAll('.task-stage')][1].querySelector('.task-add')`, stage = index => `[...document.querySelectorAll('.task-list')][${index}]`;
  try {
    await app.ready();
    await app.click("#sidebarTasksTab");
    await press(app, ".page-empty button", "/Work|Praca/");
    await app.waitFor(`document.querySelectorAll('.task-stage').length === 4`, { what: "the four stages" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.task-stage h2')].map(h => h.textContent)`), ["Idea", "Todo", "In progress", "Done"]);
    await app.evaluate(`${todo}.click()`);
    for (const text of ["Feature XYZ P1 #release", "Check A P2", "Third", "Fourth P3", "Fifth", "Sixth P3"]) { await app.type(text); await app.key("Enter", "Enter", 13); await app.sleep(60); }
    await app.key("Escape", "Escape", 27);
    assert.deepEqual(await column(app, 1), ["Feature XYZ", "Check A", "Third", "Fourth", "Fifth", "Sixth"]);

    await dragCard(app, "Check A", stage(2));
    assert.deepEqual([await column(app, 1), await column(app, 2)], [["Feature XYZ", "Third", "Fourth", "Fifth", "Sixth"], ["Check A"]]);
    await dragCard(app, "Third", stage(3));
    assert.deepEqual(await column(app, 3), ["Third"]);
    assert.match(await app.evaluate(`${stage(3)}.querySelector('.task-meta').textContent`), /closed today|zamknięte dzisiaj/, "the closing date by itself");
    assert.equal(await app.evaluate(`!!document.querySelector('dialog[open], .task-ghost, .task-drop-mark, .is-dragging')`), false, "a drop does not open the card and leaves nothing behind");
    // The keyboard moves a card too.
    await app.evaluate(`[...document.querySelectorAll('.task-card')].find(c => /Check A/.test(c.textContent)).focus()`);
    await app.key("ArrowLeft", "ArrowLeft", 37, 1);
    assert.deepEqual(await column(app, 2), []);

    await app.evaluate(`[...document.querySelectorAll('.task-card')].find(c => /Fourth/.test(c.textContent)).click()`);
    await app.evaluate(`(() => { document.getElementById('taskDue').value = '2020-01-01'; document.getElementById('taskTags').value = 'home, later'; document.querySelector('.task-dialog [data-value="1"]').click(); document.querySelector('.task-dialog .primary').click(); })()`);
    assert.match(await app.evaluate(`[...document.querySelectorAll('.task-card')].find(c => /Fourth/.test(c.textContent)).textContent`), /P1.*(overdue|po terminie).*#home#later/);
    if (process.env.SHOT) await app.screenshot(process.env.SHOT.replace(".png", "-board.png"));

    await app.click("#sidebarStartTab");
    const urgent = await app.evaluate(`[...document.querySelectorAll('.start-tasks .start-row b')].map(b => b.textContent)`);
    assert.deepEqual(urgent, ["Fourth", "Feature XYZ", "Fifth", "Check A", "Sixth"].sort((a, b) => urgent.indexOf(a) - urgent.indexOf(b)));
    assert.deepEqual(urgent.slice(0, 2), ["Fourth", "Feature XYZ"], "overdue P1, then P1");
    assert.equal(urgent.includes("Third"), false, "a closed task needs nothing");
    await app.sleep(500);
  } finally { await app.stop(); }

  // Four days later: the closed task has left the board and is in the archive, from where it can be brought back.
  const file = path.join(appData(), "workspace", "tasks.json"), stored = JSON.parse(fs.readFileSync(file, "utf8"));
  // One P2 has waited for two months by now, and a seventh task was written: the order is by priority and age, and only five are shown.
  const ago = days => new Date(Date.now() - days * 86_400_000).toISOString();
  stored.tasks.find(task => task.title === "Fifth").created = ago(60);
  stored.tasks.find(task => task.title === "Sixth").created = ago(10);
  stored.tasks.push({ ...stored.tasks.find(task => task.title === "Sixth"), id: "seventh", title: "Seventh", created: ago(0) });
  for (const task of stored.tasks) if (task.closed) task.closed = new Date(Date.now() - 4 * 86_400_000).toISOString();
  fs.writeFileSync(file, JSON.stringify(stored));
  app = await startApp({ reset: false });
  try {
    await app.ready();
    await app.click("#sidebarTasksTab");
    await app.waitFor(`document.querySelectorAll('.task-card').length === 6`, { what: "the open tasks" });
    assert.deepEqual(await column(app, 3), [], "the closed one is gone from the board");
    await app.click("#sidebarStartTab");
    await app.waitFor(`document.querySelectorAll('.start-tasks .start-row').length > 0`, { what: "the tasks on the start page" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.start-tasks .start-row')].map(r => r.querySelector('.start-priority').textContent + ' ' + r.querySelector('b').textContent)`), ["P1 Fourth", "P2 Fifth", "P1 Feature XYZ", "P2 Check A", "P3 Sixth"], "overdue P1, a P2 that waited two months before a fresh P1, and of two P3 the older one");
    await app.click("#sidebarTasksTab");
    await press(app, ".page-bar .quiet-button", "/^(Archive|Archiwum)$/");
    await app.waitFor(`document.querySelector('.task-archive-row b')?.textContent === 'Third'`, { what: "the task in the archive" });
    await app.click(".task-archive-row .plain-button");
    await press(app, ".task-archive .dialog-actions button", "/Close|Zamknij/");
    assert.deepEqual(await column(app, 0), ["Third"], "back in the first stage");
    await app.sleep(500);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});

test("a closed task stays until the third day is over, and then leaves the board while the program is open", { skip, timeout: 120000 }, async () => {
  let app = await startApp();
  try {
    await app.ready();
    await app.click("#sidebarTasksTab");
    await press(app, ".page-empty button", "/Work|Praca/");
    await app.evaluate(`[...document.querySelectorAll('.task-stage')][3].querySelector('.task-add').click()`);
    for (const text of ["Nearly three days", "Closed yesterday"]) { await app.type(text); await app.key("Enter", "Enter", 13); await app.sleep(80); }
    await app.key("Escape", "Escape", 27);
    await app.sleep(500);
  } finally { await app.stop(); }
  const file = path.join(appData(), "workspace", "tasks.json"), stored = JSON.parse(fs.readFileSync(file, "utf8")), day = 86_400_000, over = Date.now() + 30_000;
  stored.tasks.find(task => task.title === "Nearly three days").closed = new Date(over - 3 * day).toISOString();
  stored.tasks.find(task => task.title === "Closed yesterday").closed = new Date(Date.now() - day).toISOString();
  fs.writeFileSync(file, JSON.stringify(stored));
  app = await startApp({ reset: false });
  try {
    await app.ready();
    await app.click("#sidebarTasksTab");
    await app.waitFor(`document.querySelectorAll('.task-card').length === 2`, { what: "both closed tasks on the board" });
    assert.ok(Date.now() < over, "the third day is not over yet");
    await app.evaluate(`window.dispatchEvent(new Event('focus'))`);
    assert.equal((await column(app, 3)).length, 2, "before the time nothing is archived");
    await app.sleep(over - Date.now() + 1000);
    await app.evaluate(`window.dispatchEvent(new Event('focus'))`);
    assert.deepEqual(await column(app, 3), ["Closed yesterday"], "the time has passed: one is archived, the other stays");
    await press(app, ".page-bar .quiet-button", "/^(Archive|Archiwum)$/");
    await app.waitFor(`document.querySelector('.task-archive-row b')?.textContent === 'Nearly three days'`, { what: "the task in the archive" });
  } finally { await app.stop({ force: true }); }
});
