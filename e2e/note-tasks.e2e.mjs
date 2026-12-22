// Tasks with a date in notes (`- [ ] … @2026-12-24`): the reminder at the start, the card "To take up" of the start page, the column "From the notes" of the tasks page that opens the note at the task, and the label of the day in the Write mode.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const two = n => String(n).padStart(2, "0");
const day = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

test("dated tasks of the notes are reminded, listed and opened", { skip }, async () => {
  const plan = ["# Plan", "", "Some text.", "", `- [ ] Send the report @${day(-2)}`, `- [ ] Book the room @${day(2)}`, `- [x] Fix the slides @${day(-3)}`, `- [ ] Far away @${day(40)}`, "```", `- [ ] In code @${day(0)}`, "```", ""].join("\n");
  const folder = writeFiles(workspace("note-tasks"), { "plan.md": plan, "other.md": `# Other\n\n- [ ] Call the bank @${day(0)}\n` });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    // The reminder: two open tasks are due today or late (the closed one and the one in code do not count).
    await app.waitFor(`/2 (zadania|tasks)/.test(document.getElementById('appToast')?.textContent ?? '')`, { what: "the reminder", timeout: 30000 });
    await app.evaluate(`document.querySelector('#appToast .app-toast-action').click()`);
    await app.waitFor(`[...document.querySelectorAll('.start-tasks .start-row b')].map(b => b.textContent).join('|') === 'Send the report|Call the bank|Book the room'`, { what: "the tasks of the notes on the start page, by their day" });
    assert.match(await app.evaluate(`document.querySelector('.start-tasks .start-row .is-late').textContent`), /2 (dni po terminie|days overdue)/);

    await app.evaluate(`document.getElementById('sidebarTasksTab').click()`);
    // No project of the board is needed for the tasks of the notes.
    await app.waitFor(`!!document.querySelector('.task-stage-notes')`, { what: "the column from the notes" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('.task-stage-notes .task-title')].map(t => t.textContent)`), ["Send the report", "Call the bank", "Book the room", "Far away"]);
    if (shots) await app.screenshot(`${shots}/note-tasks.png`);
    await app.evaluate(`document.querySelector('.task-stage-notes .task-card').click()`);
    await app.waitFor(`[...document.querySelectorAll('.editor-tab.active .editor-tab-label')].some(l => l.textContent === 'plan.md')`, { what: "the note of the task" });
    await app.waitFor(`document.querySelector('.cm-content').cmTile.view.state.doc.lineAt(document.querySelector('.cm-content').cmTile.view.state.selection.main.head).number === 5`, { what: "the caret at the task" });

    // In the Write mode the day is a label while the caret is elsewhere.
    await app.evaluate(`document.getElementById('modeWrite').click()`);
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: 0 } }); })()`);
    await app.waitFor(`document.querySelectorAll('.cm-writer-due').length >= 3`, { what: "the labels of the days" });
    assert.equal(await app.evaluate(`document.querySelectorAll('.cm-writer-due.is-late').length`), 1, "only the open late task is late");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
