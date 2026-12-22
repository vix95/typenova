// "Check the links": the links of the notes that lead nowhere (a missing file, a missing section, a [[link]] with no section, a missing picture) are listed by note, working ones are not; "Change to…" fixes a near name in the editor (Ctrl+Z takes it back) and "Show" opens the place.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const docText = "document.querySelector('.cm-content').cmTile.view.state.doc.toString()";

test("broken links are listed, a near name is fixed and a place is shown", { skip }, async () => {
  const plan = ["# Plan", "", "Good: [direction](docs/DIRECTION.md), [part](docs/DIRECTION.md#goals), [[Goals]], [top](#plan).", "Bad: [typo](docs/DIRECTON.md) and [lost part](docs/DIRECTION.md#nowhere).", "", "![picture](img/missing.png) and [[Nothing like this]]", "", "`[code](not-a-link.md)`", ""].join("\n");
  const folder = writeFiles(workspace("broken-links"), { "plan.md": plan, "docs/DIRECTION.md": "# Direction\n\n## Goals\n\nText.\n", "ok.md": "# Ok\n\n[plan](plan.md)\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.evaluate(`document.getElementById('checkLinks').click()`);
    await app.waitFor(`document.querySelectorAll('dialog.broken-links-dialog[open] .broken-link').length === 4`, { what: "four broken links" });
    const rows = await app.evaluate(`[...document.querySelectorAll('.broken-link')].map(r => r.querySelector('code').textContent + ' | ' + r.querySelector('.broken-link-problem').textContent)`);
    assert.deepEqual(rows.map(row => row.split(" | ")[0]), ["docs/DIRECTON.md", "docs/DIRECTION.md#nowhere", "img/missing.png", "[[Nothing like this]]"]);
    assert.match(await app.text("dialog.broken-links-dialog .dialog-title"), /\(4\)/);
    assert.equal(await app.evaluate(`document.querySelectorAll('.broken-link-file').length`), 1, "one note has them all");
    if (shots) await app.screenshot(`${shots}/broken-links.png`);

    // The near name: changed in the editor, and Ctrl+Z takes it back.
    await app.evaluate(`[...document.querySelectorAll('.broken-link button')].find(b => /DIRECTION/.test(b.textContent)).click()`);
    await app.waitFor(`${docText}.includes('[typo](docs/DIRECTION.md)')`, { what: "the link fixed in the editor" });
    await app.waitFor(`document.querySelector('.broken-link.is-fixed') !== null`, { what: "the row told it is changed" });
    await app.evaluate(`document.querySelector('dialog.broken-links-dialog').close()`);
    await app.evaluate(`document.querySelector('.cm-content').focus()`);
    await app.key("z", "KeyZ", 90, 2);
    await app.waitFor(`${docText}.includes('[typo](docs/DIRECTON.md)')`, { what: "Ctrl+Z took the change back" });

    // "Show" opens the note with the target selected.
    await app.evaluate(`document.getElementById('checkLinks').click()`);
    await app.waitFor(`document.querySelectorAll('dialog.broken-links-dialog[open] .broken-link').length === 4`, { what: "the links again" });
    await app.evaluate(`[...document.querySelectorAll('.broken-link')][2].querySelector('.broken-link-actions button:last-child').click()`);
    await app.waitFor(`!document.querySelector('dialog.broken-links-dialog')`, { what: "the dialog closed" });
    assert.equal(await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view, s = v.state.selection.main; return v.state.sliceDoc(s.from, s.to); })()`), "img/missing.png");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
