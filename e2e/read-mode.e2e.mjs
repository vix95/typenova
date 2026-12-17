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
  const folder = writeFiles(workspace("read-mode"), { "note.md": "# Title\n\nSome **bold** words.\n\n" + Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}: the words of a long note go on and on, so that it fills a number of pages of a book.`).join("\n\n") + "\n\nThe last zebraword.\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "note.md", "# Title");
    await app.evaluate(`document.getElementById('modeRead').click()`);
    await app.waitFor(`document.querySelector('#preview h1')?.textContent === 'Title' && document.body.classList.contains('reading-mode') && !document.getElementById('readingView').hidden`, { what: "the finished text" });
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
    // A book: two numbered pages, turned forward and back; the search finds a word on a later page and turns to it.
    await app.evaluate(`document.getElementById('modeRead').click()`);
    await app.waitFor(`!document.getElementById('readingView').hidden`, { what: "the reading view" });
    await app.evaluate(`document.querySelector('.reading-layout[data-layout="book"]').click()`);
    await app.waitFor(`document.querySelector('.book-where')?.textContent.startsWith('1–2')`, { what: "pages 1 and 2" });
    const pages = await app.evaluate(`Number(document.querySelector('.book-where').textContent.split(' ').pop())`);
    assert.ok(pages >= 6, `the long note takes several pages (${pages})`);
    assert.equal(await app.evaluate(`document.querySelector('.book-number-left').textContent + '|' + document.querySelector('.book-number-right').textContent`), "1|2");
    await app.key("ArrowRight", "ArrowRight", 39);
    await app.waitFor(`document.querySelector('.book-where').textContent.startsWith('3–4')`, { what: "pages 3 and 4" });
    // The leaf turns once its animation is switched on (here the system asks for less motion, so it starts off), and the choice is shown.
    const animate = `document.querySelector('.book-animate')`;
    if (await app.evaluate(`${animate}.getAttribute('aria-pressed')`) === "false") await app.evaluate(`${animate}.click()`);
    assert.equal(await app.evaluate(`${animate}.getAttribute('aria-pressed')`), "true");
    await app.key("ArrowRight", "ArrowRight", 39);
    await app.waitFor(`document.querySelector('.book-leaf')`, { timeout: 2000, what: "the leaf turning" });
    if (shots) await app.screenshot(path.join(shots, "read-book-turning.png"));
    await app.waitFor(`document.querySelector('.book-where').textContent.startsWith('5–6') && !document.querySelector('.book-leaf')`, { what: "pages 5 and 6" });
    await app.key("ArrowLeft", "ArrowLeft", 37);
    await app.waitFor(`document.querySelector('.book-where').textContent.startsWith('3–4') && !document.querySelector('.book-leaf')`, { what: "pages 3 and 4" });
    if (shots) await app.screenshot(path.join(shots, "read-book.png"));
    await app.key("ArrowLeft", "ArrowLeft", 37);
    await app.waitFor(`document.querySelector('.book-where').textContent.startsWith('1–2') && !document.querySelector('.book-leaf')`, { what: "back to pages 1 and 2" });
    await app.key("f", "KeyF", 70, 2);
    await app.waitFor(`document.activeElement?.closest('.reading-find')`, { what: "the search of the book" });
    await app.type("zebraword");
    await app.waitFor(`document.querySelector('.reading-find-count').textContent === '1/1' && document.querySelector('mark.reading-hit.is-current')`, { what: "one match, marked" });
    await app.sleep(200);
    const shown = await app.evaluate(`(() => { const hit = document.querySelector('mark.reading-hit.is-current').getBoundingClientRect(), window_ = document.querySelector('.book-window').getBoundingClientRect(); return hit.left >= window_.left && hit.right <= window_.right && !document.querySelector('.book-where').textContent.startsWith('1–2'); })()`);
    assert.ok(shown, "the book turned to the page of the match");
    if (shots) await app.screenshot(path.join(shots, "read-book-find.png"));
    await app.key("Escape", "Escape", 27);
    assert.equal(await app.evaluate(`document.querySelectorAll('mark.reading-hit').length`), 0, "the marks go with the search");
    // The accent is the colour chosen in the settings, here too: focus rings and links take the marker, in every look.
    const accent = `(() => { const probe = document.createElement('a'); probe.style.cssText = 'color: var(--link); outline-color: var(--ui-focus-ring); background: var(--mark)'; document.body.append(probe); const s = getComputedStyle(probe); const r = [s.color, s.outlineColor, s.backgroundColor]; probe.remove(); return r; })()`;
    for (const marker of ["yellow", "mint", "coral"]) {
      await app.evaluate(`document.documentElement.dataset.marker = '${marker}'`);
      const [link, ring, mark] = await app.evaluate(accent);
      assert.equal(link, mark, `${marker}: links take the marker in the dark look`);
      assert.equal(ring, mark, `${marker}: focus rings take the marker`);
    }
    await app.evaluate(`document.documentElement.dataset.theme = 'light'; document.documentElement.dataset.marker = 'mint'`);
    const [lightLink] = await app.evaluate(accent);
    const [r, g, b] = lightLink.match(/[\d.]+/g).map(Number);
    assert.ok(g > r && g >= b - 30, `the light look uses a deep shade of the mint marker for links (${lightLink})`);
    // Remembered after a restart, as the other modes are.
    await app.evaluate(`document.getElementById('modeRead').click()`);
    await app.sleep(300);
    // The start has counted as finished (a quick close right after a start would make the next one careful).
    await app.waitFor(`localStorage.getItem('typenova.startsUnfinished') === null`, { what: "the start counted as finished" });
    await app.sleep(1000);
  } finally { await app.stop(); }
  const again = await startApp({ projects: [folder], reset: false });
  try {
    await again.ready();
    await again.waitFor(`document.getElementById('modeRead')?.getAttribute('aria-pressed') === 'true'`, { what: "the mode remembered" });
  } finally { await again.stop(); }
});
