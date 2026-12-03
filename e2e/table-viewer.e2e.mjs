// A wide table of the preview opened at full size: the icon beside it, the window over the whole program, Escape, the focus, both languages.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const row = i => `| Planet ${i} | ${i * 7} moons, two of them large | ${(i * 1.37).toFixed(2)} AU from its star | a thin atmosphere of nitrogen and argon | yes | no | ${i * 3} km | rings seen from the inner moons |`;
const NOTE = `# Sky\n\n## Planets of the sample\n\n| Planet | Moons | Distance | Atmosphere | Water | Life | Mountains | Notes |\n|---|---|---|---|---|---|---|---|\n${Array.from({ length: 40 }, (_, i) => row(i + 1)).join("\n")}\n\nAfter the table.\n`;

test("a table opens at full size from its icon, shows every column in full and closes with Escape", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("table"), { "planets.md": NOTE })] });
  try {
    await app.ready();
    await openNote(app, "planets.md", "Planets of the sample");
    await app.waitFor(`!!document.querySelector('#preview .table-frame .table-expand')`, { what: "the icon beside the table" });
    const icon = await app.evaluate(`(() => { const b = document.querySelector('#preview .table-expand'); return { label: b.getAttribute('aria-label'), tooltip: b.dataset.tooltip, svg: !!b.querySelector('svg'), text: b.textContent.trim() }; })()`);
    assert.deepEqual(icon, { label: "Show the table at full size", tooltip: "Show the table at full size", svg: true, text: "" });

    // A long table scrolls in its own box, never taller than the preview: its horizontal scrollbar can be seen together with the table, not only below the last row.
    const box = await app.evaluate(`(() => { const t = document.querySelector('#preview .table-frame > table'), r = t.getBoundingClientRect(), p = document.getElementById('preview').getBoundingClientRect();
      return { wide: t.scrollWidth > t.clientWidth, tall: t.scrollHeight > t.clientHeight, fitsInPane: r.height <= p.height, sticky: getComputedStyle(t.querySelector('thead th')).position }; })()`);
    assert.deepEqual(box, { wide: true, tall: true, fitsInPane: true, sticky: "sticky" });
    const inPane = await app.evaluate(`document.querySelector('#preview table').getBoundingClientRect().width`);
    await app.click("#preview .table-expand");
    await app.waitFor(`document.querySelector('dialog.table-viewer')?.open`, { what: "the window of the table" });
    await app.sleep(400); // the opening animation of a dialog
    const shown = await app.evaluate(`(() => { const d = document.querySelector('dialog.table-viewer'), t = d.querySelector('table'), b = d.getBoundingClientRect();
      return { box: [Math.round(b.left), Math.round(b.right)], title: d.querySelector('.table-viewer-title').textContent, rows: t.rows.length, columns: t.rows[0].cells.length, width: Math.round(t.getBoundingClientRect().width), dialog: Math.round(b.width), window: document.documentElement.clientWidth, focus: document.activeElement.classList.contains('table-viewer-body'),
        wrapped: [...t.rows[1].cells].some(c => c.getBoundingClientRect().height > 2 * parseFloat(getComputedStyle(c).lineHeight) + 20) }; })()`);
    assert.equal(shown.title, "Planets of the sample", "the window is named after the heading above the table");
    assert.deepEqual([shown.rows, shown.columns], [41, 8]);
    assert.ok(shown.dialog >= shown.window - 40, `the window covers the program: ${shown.dialog} of ${shown.window} ${shown.box}`);
    assert.ok(shown.width > inPane, `the table is wider than in the preview pane (${shown.width} > ${inPane})`);
    assert.equal(shown.wrapped, false, "no cell is squeezed into many lines");
    assert.equal(shown.focus, true, "the table can be scrolled with the keyboard at once");
    if (process.env.SHOT) await app.screenshot(process.env.SHOT);

    await app.key("Escape", "Escape", 27);
    await app.waitFor(`!document.querySelector('dialog.table-viewer').open`, { what: "Escape to close the window" });
    assert.equal(await app.evaluate(`document.activeElement.classList.contains('table-expand')`), true, "the focus returns to the icon");
    assert.equal(await app.evaluate(`document.querySelector('dialog.table-viewer table')`), null, "the copy of the table is gone");

    await app.evaluate(`document.getElementById('languageSelect').value = 'pl'; document.getElementById('languageSelect').dispatchEvent(new Event('change'))`);
    await app.waitFor(`document.querySelector('#preview .table-expand').getAttribute('aria-label') === 'Pokaż tabelę na całym oknie'`, { what: "the Polish name of the icon" });
    await app.click("#preview .table-expand");
    await app.waitFor(`document.querySelector('dialog.table-viewer')?.open`, { what: "the window again" });
    assert.equal(await app.evaluate(`document.querySelector('.table-viewer-close').getAttribute('aria-label')`), "Zamknij tabelę");
    await app.click(".table-viewer-close");
    await app.waitFor(`!document.querySelector('dialog.table-viewer').open`, { what: "the cross to close the window" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
