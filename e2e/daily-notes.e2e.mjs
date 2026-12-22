// The daily notes: Ctrl+Alt+D makes today's note in the folder of the first project and opens it, the calendar of the start page marks the days with a note and opens a day, and the pattern of names and the template come from the settings.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, takeFromRecycleBin } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const two = n => String(n).padStart(2, "0");
const key = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

test("today's note is made and opened, and the calendar opens the days", { skip }, async () => {
  const folder = writeFiles(workspace("daily-notes"), { "README.md": "# Readme\n", "template.md": "# {title}\n\n## Plan ({date})\n\n" });
  const today = key(new Date()), yesterdayDate = new Date(); yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = key(yesterdayDate);
  const noTrash = path.join(workspace("daily-no-trash"), "sign");
  process.env.TYPENOVA_E2E_NO_TRASH = noTrash;
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    const journal = await app.evaluate(`document.documentElement.lang === 'pl' ? 'Dziennik' : 'Journal'`);
    await app.key("d", "KeyD", 68, 3);
    const file = path.join(folder, journal, `${today}.md`);
    await app.waitFor(`[...document.querySelectorAll('.editor-tab.active .editor-tab-label')].some(l => l.textContent === '${today}.md')`, { what: "today's note open" });
    assert.ok(fs.existsSync(file), "the note is on the disk");
    assert.match(fs.readFileSync(file, "utf8"), /^# \S.*\d{4}\n\n$/, "a heading with the day in words");
    // Again: the same note, not a second one.
    await app.key("d", "KeyD", 68, 3);
    await app.sleep(500);
    assert.deepEqual(fs.readdirSync(path.join(folder, journal)), [`${today}.md`]);

    // The template and the pattern of names from the settings.
    await app.key(",", "Comma", 188, 2);
    await app.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
    await app.evaluate(`document.querySelector('.settings-nav [data-section="files"]').click(); document.getElementById('dailyPatternInput').focus(); document.getElementById('dailyPatternInput').select()`);
    await app.type("YYYY/MM");
    await app.waitFor(`!document.getElementById('dailyPatternError').hidden`, { what: "a pattern without the day refused" });
    await app.evaluate(`document.getElementById('dailyPatternInput').select()`);
    await app.type("DD.MM.YYYY");
    await app.waitFor(`document.getElementById('dailyPatternError').hidden`, { what: "the right pattern taken" });
    await app.evaluate(`document.getElementById('settingsDialog').close(); true`);
    await app.evaluate(`localStorage.setItem('typenova.daily.template', ${JSON.stringify(path.join(folder, "template.md"))}); true`);

    await app.evaluate(`document.getElementById('sidebarStartTab').click()`);
    await app.waitFor(`document.querySelectorAll('.daily-calendar .daily-day').length === 42`, { what: "the calendar" });
    assert.equal(await app.evaluate(`document.querySelector('.daily-calendar [aria-current="date"]').dataset.day`), today);
    const [y, m, d] = yesterday.split("-");
    // On the first day of a month yesterday is in the month before.
    if (!await app.evaluate(`!!document.querySelector('.daily-calendar [data-day="${yesterday}"]')`)) await app.evaluate(`document.querySelector('.daily-months button').click()`);
    await app.evaluate(`document.querySelector('.daily-calendar [data-day="${yesterday}"]').click()`);
    const second = path.join(folder, journal, `${d}.${m}.${y}.md`);
    await app.waitFor(`[...document.querySelectorAll('.editor-tab.active .editor-tab-label')].some(l => l.textContent === '${d}.${m}.${y}.md')`, { what: "yesterday's note open" });
    assert.match(fs.readFileSync(second, "utf8"), new RegExp(`^# \\S.*\\n\\n## Plan \\(${yesterday}\\)\\n\\n$`), "the template filled in");

    await app.evaluate(`document.getElementById('sidebarStartTab').click()`);
    await app.waitFor(`document.querySelector('.daily-calendar [data-day="${yesterday}"]')?.classList.contains('has-note')`, { what: "yesterday marked with a dot" });
    assert.match(await app.evaluate(`document.querySelector('.daily-calendar [data-day="${yesterday}"]').getAttribute('aria-label')`), /notatka|note/);
    // Arrows move the focus between the days.
    await app.evaluate(`document.querySelector('.daily-calendar [tabindex="0"]').focus()`);
    const before = await app.evaluate(`document.activeElement.dataset.day`);
    await app.key("ArrowRight", "ArrowRight", 39);
    const after = await app.evaluate(`document.activeElement.dataset.day`);
    assert.notEqual(before, after, "the focus moved");
    if (shots) await app.screenshot(`${shots}/daily-notes.png`);

    // The menu of a day: no deletes nothing, yes deletes the file, closes its tab and takes the dot away.
    const dayButton = `document.querySelector('.daily-calendar [data-day="${yesterday}"]')`;
    const rightClick = () => app.evaluate(`(() => { const b = ${dayButton}, r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); })()`);
    await rightClick();
    await app.waitFor(`document.querySelectorAll('.terminal-menu [role="menuitem"]').length === 2`, { what: "the menu of the day" });
    if (shots) await app.screenshot(`${shots}/daily-menu.png`);
    await app.evaluate(`document.querySelectorAll('.terminal-menu [role="menuitem"]')[1].click()`);
    await app.waitFor(`document.getElementById('appPromptDialog').open`, { what: "the question" });
    await app.click("#appPromptCancel");
    await app.sleep(500);
    assert.ok(fs.existsSync(second), "no: the note stays");
    await app.evaluate(`${dayButton}.focus()`);
    await app.key("Delete", "Delete", 46);
    await app.waitFor(`document.getElementById('appPromptDialog').open`, { what: "the question after Delete" });
    assert.match(await app.text("#appPromptMessage"), /kosza|trash/);
    if (shots) await app.screenshot(`${shots}/daily-trash.png`);
    // Where the trash does not take the file (a network folder has none), deleting for good is a question of its own.
    fs.writeFileSync(noTrash, "");
    await app.click("#appPromptConfirm");
    await app.waitFor(`document.getElementById('appPromptDialog').open && /no trash here/.test(document.getElementById('appPromptMessage').textContent)`, { what: "the second question" });
    await app.click("#appPromptCancel");
    await app.sleep(400);
    assert.ok(fs.existsSync(second), "no: the note stays");
    fs.rmSync(noTrash);
    await app.evaluate(`${dayButton}.focus()`);
    await app.key("Delete", "Delete", 46);
    await app.waitFor(`document.getElementById('appPromptDialog').open`, { what: "the question once more" });
    await app.click("#appPromptConfirm");
    await app.waitFor(`${dayButton} && !${dayButton}.classList.contains('has-note')`, { what: "the dot gone" });
    assert.equal(fs.existsSync(second), false, "the file is gone from the folder");
    if (process.platform === "win32") assert.deepEqual(takeFromRecycleBin(folder).map(name => name.replace(/\.md$/, "")), [`${d}.${m}.${y}`], "and is in the Recycle Bin");
    assert.equal(await app.evaluate(`[...document.querySelectorAll('.editor-tab-label')].some(l => l.textContent === '${d}.${m}.${y}.md')`), false, "its tab is closed");
    assert.ok(fs.existsSync(file), "the other note stays");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); delete process.env.TYPENOVA_E2E_NO_TRASH; }
});
