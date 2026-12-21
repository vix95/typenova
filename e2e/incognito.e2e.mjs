// The incognito mode: a project and a file chosen in the settings disappear from the tree, the tabs, the recent files, the search and the start
// page while it is on, and everything is back when it is turned off; nothing is closed or forgotten.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { answerFileDialog, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const roots = `[...document.querySelectorAll('#projectFiles [data-project-root="true"] .tree-entry-label')].map(e => e.textContent.trim())`;
const names = `[...document.querySelectorAll('#projectFiles .tree-entry')].map(e => e.dataset.filePath ?? '')`;
const tabs = `[...document.querySelectorAll('.editor-tab-list .editor-tab')].map(t => t.textContent.trim())`;

test("the incognito mode hides the chosen project and file everywhere, and brings them back", { skip }, async () => {
  const base = workspace("incognito");
  const work = writeFiles(path.join(base, "work"), { "plan.md": "# Plan\n\nThe zebra plan.\n", "salary.md": "# Salary\n\nThe zebra salary.\n" });
  const diary = writeFiles(path.join(base, "diary"), { "today.md": "# Today\n\nA zebra day.\n" });
  const app = await startApp({ projects: [work, diary] });
  try {
    await app.ready();
    await app.waitFor(`${roots}.length === 2`, { what: "two projects" });
    await openNote(app, "today.md", "A zebra day");
    await openNote(app, "salary.md", "The zebra salary");
    await openNote(app, "plan.md", "The zebra plan");
    // The project "diary" and the file salary.md are hidden in the settings; the button of the title bar appears.
    await app.key(",", "Comma", 188, 2);
    await app.evaluate(`document.querySelector('.settings-nav [data-section="privacy"]').click()`);
    answerFileDialog("open", diary);
    await app.evaluate(`document.getElementById('incognitoAddFolder').click()`);
    await app.waitFor(`document.querySelectorAll('#incognitoList .incognito-item').length === 1`, { what: "the hidden folder listed" });
    answerFileDialog("open", path.join(work, "salary.md"));
    await app.evaluate(`document.getElementById('incognitoAddFile').click()`);
    await app.waitFor(`document.querySelectorAll('#incognitoList .incognito-item').length === 2`, { what: "the hidden file listed" });
    assert.equal(await app.evaluate(`document.getElementById('incognitoToggle').hidden`), false);
    // Nothing is hidden before the mode is on.
    assert.equal((await app.evaluate(roots)).length, 2);
    await app.evaluate(`document.getElementById('incognitoEnabled').click()`);
    if (shots) await app.screenshot(path.join(shots, "incognito-settings.png"));
    await app.evaluate(`document.getElementById('settingsDialog').close(); true`);
    await app.waitFor(`${roots}.length === 1`, { what: "the hidden project gone from the tree" });
    assert.ok(!(await app.evaluate(names)).some(name => /salary|today/.test(name)), "no hidden file in the tree");
    const shownTabs = await app.evaluate(tabs);
    assert.ok(!shownTabs.some(tab => /salary|today/.test(tab)) && shownTabs.some(tab => /plan/.test(tab)), `the hidden tabs are not shown (${shownTabs})`);
    assert.equal(await app.evaluate(`document.getElementById('incognitoToggle').getAttribute('aria-pressed')`), "true");
    // The search finds only what is not hidden.
    await app.evaluate(`document.getElementById('commandButton').click()`);
    await app.waitFor(`document.getElementById('commandDialog').open`, { what: "the search" });
    await app.type("zebra");
    await app.waitFor(`/plan/i.test(document.getElementById('commandDialog').innerText)`, { what: "the shown note found" });
    assert.doesNotMatch(await app.evaluate(`document.getElementById('commandDialog').innerText`), /salary|today/i);
    await app.key("Escape", "Escape", 27);
    if (shots) await app.screenshot(path.join(shots, "incognito.png"));
    // Turned off from the title bar: everything is back, the tabs too.
    await app.evaluate(`document.getElementById('incognitoToggle').click()`);
    await app.waitFor(`${roots}.length === 2`, { what: "the project back" });
    await app.waitFor(`${tabs}.some(tab => /salary/.test(tab)) && ${tabs}.some(tab => /today/.test(tab))`, { what: "the tabs back" });
  } finally { await app.stop(); }
});
