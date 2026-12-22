// The daily goal of writing: set in Settings › Writing, the status bar counts the words written today (typing yes, opening a file no, deleting takes them back), the window of details shows the time and the days in a row, and the count stays after a restart.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const status = app => app.evaluate(`({ hidden: document.getElementById('goalStatus').hidden, text: document.getElementById('goalStatusText').textContent, fill: document.getElementById('goalStatusFill').style.width })`);

test("the daily goal counts the words written today and keeps them", { skip }, async () => {
  const folder = writeFiles(workspace("writing-goal"), { "long.md": `# Long\n\n${"word ".repeat(300)}\n`, "note.md": "# Note\n\n" });
  let app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    assert.equal((await status(app)).hidden, true, "no goal: nothing in the status bar");
    await app.key(",", "Comma", 188, 2);
    await app.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
    await app.evaluate(`document.querySelector('.settings-nav [data-section="write"]').click(); document.getElementById('writingGoalInput').focus()`);
    await app.type("10");
    await app.evaluate(`document.getElementById('settingsDialog').close(); true`);
    await app.waitFor(`!document.getElementById('goalStatus').hidden`, { what: "the goal in the status bar" });
    assert.match((await status(app)).text, /^0 \/ 10 (words|słów)$/);

    await openNote(app, "long.md", "Long");
    assert.match((await status(app)).text, /^0 \//, "opening a file is not writing");
    await openNote(app, "note.md", "Note");
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); })()`);
    await app.type("one two three four five six");
    await app.waitFor(`document.getElementById('goalStatusText').textContent.startsWith('6 /')`, { what: "six words counted" });
    assert.equal((await status(app)).fill, "60%");
    await app.key("Backspace", "Backspace", 8);
    await app.key("Backspace", "Backspace", 8);
    await app.key("Backspace", "Backspace", 8);
    await app.key("Backspace", "Backspace", 8);
    await app.waitFor(`document.getElementById('goalStatusText').textContent.startsWith('5 /')`, { what: "a deleted word taken back" });
    await app.type(" seven eight nine ten eleven");
    await app.waitFor(`document.getElementById('goalStatusText').textContent.startsWith('10 /') && document.getElementById('goalStatus').classList.contains('is-reached')`, { what: "the goal reached" });

    await app.click("#goalStatus");
    await app.waitFor(`!document.getElementById('goalPop').hidden`, { what: "the details" });
    assert.equal(await app.evaluate(`document.getElementById('goalStatus').getAttribute('aria-expanded')`), "true");
    assert.match(await app.text("#goalPopWords"), /^10 (z|of) 10$/);
    assert.match(await app.text("#goalPopTime"), /^\d+ min$/);
    assert.match(await app.text("#goalPopStreak"), /^1 (dzień|day)$/);
    if (shots) await app.screenshot(`${shots}/writing-goal.png`);
    await app.key("Escape", "Escape", 27);
    await app.waitFor(`document.getElementById('goalPop').hidden`, { what: "the details closed" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
    await app.stop();

    app = await startApp({ reset: false });
    await app.ready();
    await app.waitFor(`document.getElementById('goalStatusText').textContent.startsWith('10 / 10')`, { what: "the count after a restart" });
  } finally { await app.stop({ force: true }); }
});
