// The panes scrolled together: the start and the end of one bring the other to its start and end, and a small step near the end is a small step of the other pane.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { clickTreeFile, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const list = Array.from({ length: 40 }, (_, i) => `- Item ${i} with **bold** and \`code/path-${i}.txt\`\n  continued on the next line`).join("\n");
const table = Array.from({ length: 14 }, (_, i) => `| \`key_${i}\` | A longer description of row ${i}, which takes more than one line in the narrow preview | ${i},99 |`).join("\n");
const NOTE = `# Scroll\n\nFirst words.\n\n${list}\n\n## Table\n\n| Key | Text | Price |\n|---|---|---|\n${table}\n\n## Last part\n\n${list.split("\n").slice(0, 10).join("\n")}\n\nThe end.\n`;
const positions = `(() => { const p = document.getElementById('preview'), e = document.querySelector('.cm-scroller'); return { p: p.scrollTop, pMax: p.scrollHeight - p.clientHeight, e: e.scrollTop, eMax: e.scrollHeight - e.clientHeight }; })()`;
const near = (a, b, text) => assert.ok(Math.abs(a - b) <= 2, `${text}: ${a} and ${b}`);

test("the editor and the preview reach their start and end together, without jumps", { skip }, async () => {
  const folder = writeFiles(workspace("scroll"), { "scroll.md": NOTE });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "scroll.md", "First words."); await app.sleep(1500);
    const middle = selector => app.evaluate(`(() => { const b = document.querySelector('${selector}').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    const wheel = async (at, delta, times, gap = 40) => { for (let i = 0; i < times; i++) { await app.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: delta }); await app.sleep(gap); } await app.sleep(700); };
    const editor = await middle(".cm-scroller"), preview = await middle("#preview");

    await wheel(editor, 120, 60);
    let now = await app.evaluate(positions);
    near(now.e, now.eMax, "the editor is at its end"); near(now.p, now.pMax, "the editor brought the preview to its end");
    await wheel(editor, -120, 60);
    now = await app.evaluate(positions);
    near(now.e, 0, "the editor is at its start"); near(now.p, 0, "the editor brought the preview to its start");

    await wheel(preview, 120, 80);
    now = await app.evaluate(positions);
    near(now.p, now.pMax, "the preview is at its end"); near(now.e, now.eMax, "the preview brought the editor to its end");
    await wheel(editor, -20, 1);
    const after = await app.evaluate(positions);
    assert.ok(after.p < now.p && now.p - after.p < 150, `a small step of the editor near the end is a small step of the preview: ${now.p - after.p}`);
    await wheel(editor, 120, 2);
    now = await app.evaluate(positions);
    near(now.p, now.pMax, "and the end is reached again");

    // Neither pane goes back while the other is scrolled on.
    for (const [at, pane] of [[editor, "preview"], [preview, "editor"]]) {
      await wheel(at, -120, 80);
      await app.evaluate(`(() => { const e = document.querySelector('${pane === "preview" ? "#preview" : ".cm-scroller"}'); window.__back = 0; let last = e.scrollTop; const f = () => { if (e.scrollTop < last - 2) window.__back++; last = e.scrollTop; window.__watch = requestAnimationFrame(f); }; f(); })()`);
      await wheel(at, 60, 90, 60);
      assert.equal(await app.evaluate(`(cancelAnimationFrame(window.__watch), window.__back)`), 0, `the ${pane} never goes back`);
    }
  } finally { await app.stop({ force: true }); }
});

test("renaming selects a folder's name whole and a file's without its extension", { skip }, async () => {
  const folder = writeFiles(workspace("rename"), { "com.example.app/a.md": "# a\n", "page.xhtml": "x\n", "data.config.json": "{}\n", "archive.tar.gz": "x" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    for (const [name, selected] of [["com.example.app", "com.example.app"], ["page.xhtml", "page"], ["data.config.json", "data.config"], ["archive.tar.gz", "archive"]]) {
      await app.waitFor(`[...document.querySelectorAll('#projectFiles [data-file-path]')].some(r => r.dataset.filePath.replace(/\\\\/g, '/').endsWith('/${name}'))`, { what: name });
      await app.evaluate(`[...document.querySelectorAll('#projectFiles [data-file-path]')].find(r => r.dataset.filePath.replace(/\\\\/g, '/').endsWith('/${name}')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 220 }))`);
      await app.waitFor(`!!document.querySelector('[data-tree-context="rename"]')`, { what: "Rename" });
      await app.click('[data-tree-context="rename"]');
      await app.waitFor(`!!document.querySelector('.name-dialog[open] input')`, { what: "the dialog" });
      assert.equal(await app.evaluate(`(() => { const i = document.querySelector('.name-dialog[open] input'); return i.value.slice(i.selectionStart, i.selectionEnd); })()`), selected);
      await app.evaluate(`[...document.querySelectorAll('.name-dialog[open] button')].find(b => /Cancel|Anuluj/.test(b.textContent)).click()`);
    }
  } finally { await app.stop({ force: true }); }
});
