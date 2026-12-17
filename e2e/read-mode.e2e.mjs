// The mode "Read": a Markdown document as the finished text alone, on the whole width, without the editor; keys do not change the hidden text;
// the other modes stay and come back as they were.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const look = `(() => { const pane = id => { const e = document.getElementById(id); return e && getComputedStyle(e).display !== 'none' && !e.classList.contains('hidden') ? Math.round(e.getBoundingClientRect().width) : 0; };
  return { editor: pane('editorPane'), preview: pane('previewPane'), layout: Math.round(document.getElementById('layout').getBoundingClientRect().width), heading: document.querySelector('#preview h1')?.textContent ?? null,
    pressed: [...document.querySelectorAll('#modeSwitch button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.id) }; })()`;

test("a Markdown document can be read as the finished text alone, and the other modes stay", { skip }, async () => {
  const folder = writeFiles(workspace("read-mode"), { "note.md": "# Title\n\nSome **bold** words.\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "note.md", "# Title");
    await app.evaluate(`document.getElementById('modeRead').click()`);
    await app.waitFor(`document.querySelector('#preview h1')?.textContent === 'Title' && document.body.classList.contains('reading-mode')`, { what: "the finished text" });
    let now = await app.evaluate(look);
    assert.equal(now.editor, 0, "no editor");
    assert.ok(now.preview >= now.layout - 4, `the text takes the whole width (${now.preview} of ${now.layout})`);
    assert.deepEqual(now.pressed, ["modeRead"]);
    // Typing reaches no hidden editor.
    await app.type("typed while reading");
    assert.doesNotMatch(await app.evaluate(`document.querySelector('.cm-content').innerText`), /typed while reading/);
    if (shots) await app.screenshot(path.join(shots, "read-mode.png"));
    for (const [id, editor, preview] of [["modeSplit", true, true], ["modeSource", true, false], ["modeWrite", true, false]]) {
      await app.evaluate(`document.getElementById('${id}').click()`);
      await app.sleep(300);
      now = await app.evaluate(look);
      assert.deepEqual([now.editor > 0, now.preview > 0, now.pressed], [editor, preview, [id]], id);
    }
    // Remembered after a restart, as the other modes are.
    await app.evaluate(`document.getElementById('modeRead').click()`);
    await app.sleep(300);
  } finally { await app.stop(); }
  const again = await startApp({ projects: [folder], reset: false });
  try {
    await again.ready();
    await again.waitFor(`document.getElementById('modeRead')?.getAttribute('aria-pressed') === 'true'`, { what: "the mode remembered" });
  } finally { await again.stop(); }
});
