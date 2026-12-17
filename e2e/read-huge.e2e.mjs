// Reading a text of megabytes (code, formulas, tables, many headings) is quick: the page draws only what is on screen and the book lays out only
// a part of the text; turning, jumping to the end and searching stay quick too.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;

function hugeText() {
  const parts = ["# A very long notebook", ""];
  for (let section = 0; section < 1400; section++) {
    parts.push(`## Section ${section}`, "", `Some words about the topic number ${section}, with **bold** and *italic* parts and \`code\` in a line. `.repeat(6), "");
    parts.push("```python", ...Array.from({ length: 12 }, (_, i) => `value_${i} = compute(${section}, ${i})  # a comment`), "```", "");
    parts.push("$$", `E_${section} = m c^2 + \\sum_{i=0}^{${section}} x_i`, "$$", "");
    parts.push("| a | b | c |", "|---|---|---|", ...Array.from({ length: 6 }, (_, i) => `| ${i} | ${section} | text ${i} |`), "");
  }
  parts.push("The end with the word zebraquest.", "");
  return parts.join("\n");
}

test("a text of megabytes is read as a page and as a book without waiting", { skip }, async () => {
  const text = hugeText();
  assert.ok(text.length > 1_500_000, `a large text (${text.length} characters)`);
  const folder = writeFiles(workspace("read-huge"), { "huge.md": text });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.evaluate(`[...document.querySelectorAll('#projectFiles .tree-entry')].find(e => e.textContent.includes('huge.md')).click()`);
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('A very long notebook')`, { what: "the text open", timeout: 60000 });
    // The page: the time from the press to the drawn heading.
    const page = await app.evaluate(`new Promise(resolve => { const begin = performance.now(); document.getElementById('modeRead').click(); document.querySelector('.reading-layout[data-layout="page"]')?.click(); const check = () => document.querySelector('#preview h1, #preview h2') && !document.getElementById('readingView').hidden ? resolve(Math.round(performance.now() - begin)) : requestAnimationFrame(check); check(); })`);
    assert.ok(page < 1500, `the page shows in ${page} ms`);
    // The book: laid out at once, turned quickly, and the end reached at once.
    const book = await app.evaluate(`new Promise(resolve => { localStorage.setItem('typenova.reading.turn', 'off'); const begin = performance.now(); document.querySelector('.reading-layout[data-layout="book"]').click(); const check = () => /^1–2/.test(document.querySelector('.book-where')?.textContent ?? '') ? resolve(Math.round(performance.now() - begin)) : requestAnimationFrame(check); check(); })`);
    assert.ok(book < 1500, `the book is laid out in ${book} ms`);
    const where = await app.evaluate(`document.querySelector('.book-where').textContent`);
    assert.match(where, /~\d+/, `a guessed number of pages (${where})`);
    if (shots) await app.screenshot(path.join(shots, "read-huge-book.png"));
    const turns = await app.evaluate(`(async () => { const begin = performance.now(); for (let i = 0; i < 40; i++) { document.querySelector('.book-next').click(); await new Promise(r => requestAnimationFrame(r)); } return Math.round((performance.now() - begin) / 40); })()`);
    assert.ok(turns < 120, `a turn takes ${turns} ms, also past the laid-out part`);
    const end = await app.evaluate(`new Promise(resolve => { const begin = performance.now(); document.getElementById('readingView').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); requestAnimationFrame(() => resolve([Math.round(performance.now() - begin), document.querySelector('.book-next').disabled])); })`);
    assert.ok(end[0] < 1500 && end[1], `the end in ${end[0]} ms`);
    // The search counts the whole text and goes to the last word.
    await app.key("f", "KeyF", 70, 2);
    await app.waitFor(`document.activeElement?.closest('.reading-find')`, { what: "the search" });
    await app.type("zebraquest");
    await app.waitFor(`document.querySelector('.reading-find-count').textContent === '1/1' && document.querySelector('mark.reading-hit.is-current')`, { what: "the word found and marked", timeout: 10000 });
    await app.key("Escape", "Escape", 27);
    await app.key("Home", "Home", 36);
    await app.waitFor(`/^1–2/.test(document.querySelector('.book-where').textContent)`, { what: "back at the start" });
  } finally { await app.stop(); }
});
