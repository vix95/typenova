// The search in the notes of all projects (Ctrl+Shift+F and the start page), in the real program with the real language model: other words for the same thing, one click to read, a double click to go there, and how long it takes.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const WORK = {
  "wydania.md": "# Wydania\n\nOgólne zasady.\n\n## Powrót do poprzedniej wersji\n\nJeśli po publikacji rośnie liczba błędów, przywracamy ostatnią działającą wersję w ciągu pięciu minut.\n\n## Komunikat\n\nPo wszystkim piszemy do zespołu.\n",
  "urlopy.md": "# Urlopy\n\nWniosek o wolne składamy dwa tygodnie wcześniej u kierownika.\n",
  "logowanie.md": "# Logowanie\n\nPo trzech nieudanych próbach konto jest blokowane na kwadrans.\n",
};
const HOME = { "kuchnia.md": "# Kuchnia\n\nBlat dębowy kosztuje 2400 zł, montaż w cenie.\n", "zakupy.md": "# Zakupy\n\nMleko, chleb, jajka i kawa.\n" };
const rows = `[...document.querySelectorAll('.note-search-dialog .note-result')]`;
/** The result with a title, when it is among the first two. */
const result = title => `${rows}.slice(0, 2).find(row => row.querySelector('b').textContent === ${JSON.stringify(title)})`;
const ask = (app, text) => app.evaluate(`(() => { const f = document.querySelector('.note-search-dialog input'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
/** Waits until the model has read every note. */
const learned = app => app.waitFor(`window.__TAURI_INTERNALS__.invoke('semantic_search', { query: 'x', limit: 200 }).then(found => new Set(found.map(hit => hit.path)).size >= 5)`, { what: "the notes to be read by the model", timeout: 60000 });

test("a question in other words finds the passage in any project; a click reads it and a double click goes there", { skip, timeout: 120000 }, async () => {
  const base = workspace("note-search"), work = writeFiles(path.join(base, "praca"), WORK), home = writeFiles(path.join(base, "dom"), HOME);
  const app = await startApp({ projects: [work, home] });
  try {
    await app.ready();
    await learned(app);
    await app.key("F", "KeyF", 70, 2 | 8);
    await app.waitFor(`document.querySelector('.note-search-dialog')?.open && document.activeElement.matches('.note-search-dialog input')`, { what: "the window of the search" });

    for (const [question, title, from] of [["jak cofnąć nieudane wdrożenie", "Powrót do poprzedniej wersji", "praca"], ["ile zapłacę za nowe meble", "Kuchnia", "dom"], ["nie mogę się dostać na swoje konto", "Logowanie", "praca"]]) {
      await ask(app, question);
      await app.waitFor(`!!${result(title)}`, { what: `${title} at the top for: ${question}` });
      assert.ok((await app.evaluate(`${result(title)}.querySelector('small').textContent`)).startsWith(from), "the result names its project");
    }

    await ask(app, "jak cofnąć nieudane wdrożenie");
    const wanted = result("Powrót do poprzedniej wersji");
    await app.waitFor(`!!${wanted}`, { what: "the results again" });
    await app.sleep(600);
    assert.match(await app.evaluate(`${wanted}.querySelector('p').textContent`), /przywracamy ostatnią działającą wersję/, "the introduction is the text of the passage");
    await app.evaluate(`${rows}[2].click()`);
    await app.evaluate(`${wanted}.click()`);
    await app.waitFor(`document.querySelector('.note-search-dialog .is-found h2')?.textContent === 'Powrót do poprzedniej wersji'`, { what: "the text around the passage" });
    assert.match(await app.evaluate(`document.querySelector('.note-search-dialog .note-search-page').textContent`), /Ogólne zasady.*Po wszystkim piszemy do zespołu/s, "with what is before and after it");
    assert.equal(await app.evaluate(`document.querySelector('.note-search-dialog').open`), true, "one click only reads");

    await app.evaluate(`${wanted}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await app.waitFor(`!document.querySelector('.note-search-dialog').open && document.querySelector('.editor-tab.active .editor-tab-label')?.textContent === 'wydania.md'`, { what: "the note" });
    const line = await app.evaluate(`(() => { const s = document.querySelector('.editor-group.is-focused .cm-content, .cm-content').cmTile.view.state; return s.doc.lineAt(s.selection.main.head).text; })()`);
    assert.equal(line, "## Powrót do poprzedniej wersji", "the caret is at the passage");

    // A note written outside the program is found without a restart; one that is deleted is not.
    fs.writeFileSync(path.join(work, "rower.md"), "# Rower\n\nWymienić łańcuch i klocki hamulcowe przed sezonem.\n");
    fs.rmSync(path.join(home, "kuchnia.md"));
    await app.key("F", "KeyF", 70, 2 | 8);
    for (let tries = 0; tries < 40; tries++) { await ask(app, "klocki hamulcowe"); await app.sleep(300); if (await app.evaluate(`${rows}[0]?.querySelector('b').textContent === 'Rower'`)) break; }
    assert.equal(await app.evaluate(`${rows}[0]?.querySelector('b').textContent`), "Rower");
    await ask(app, "blat dębowy kosztuje");
    await app.sleep(800);
    assert.equal(await app.evaluate(`${rows}.some(row => row.querySelector('b').textContent === 'Kuchnia')`), false);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});

test("the search is fast in a large project, and typing is not slowed down while the notes are read", { skip, timeout: 240000 }, async () => {
  const words = ["plan", "zespół", "wersja", "klient", "raport", "serwer", "umowa", "termin", "budżet", "projekt", "test", "wynik", "spotkanie", "zmiana", "dokument", "ryzyko"];
  const text = seed => Array.from({ length: 60 }, (_, at) => words[(seed * 7 + at * (seed % 5 + 1)) % words.length]).join(" ");
  const files = Object.fromEntries(Array.from({ length: 120 }, (_, file) => [`n/${file}.md`, `# Notatka ${file}\n\n${Array.from({ length: 6 }, (_, part) => `## Część ${file}.${part}\n\n${text(file * 6 + part)}.\n`).join("\n")}`]));
  files["igla.md"] = "# Awaria\n\nCertyfikat wygasł w nocy i nikt nie dostał ostrzeżenia.\n";
  const app = await startApp({ projects: [writeFiles(workspace("note-search-large"), files)] });
  try {
    await app.ready();
    await app.sleep(8000);
    // While the model is busy with the passages: the longest the window was held up in two seconds.
    const held = await app.evaluate(`new Promise(done => { let last = performance.now(), worst = 0; const end = last + 2000; const tick = now => { worst = Math.max(worst, now - last); last = now; now < end ? requestAnimationFrame(tick) : done(Math.round(worst)); }; requestAnimationFrame(tick); })`);
    console.log(`longest pause while the notes are read: ${held} ms`);
    assert.ok(held < 250, `the window is not held up (${held} ms)`);
    await app.key("F", "KeyF", 70, 2 | 8);
    await app.waitFor(`document.querySelector('.note-search-dialog')?.open`, { what: "the window of the search" });
    await app.waitFor(`/left/.test(document.querySelector('.note-search-dialog .note-search-status').textContent)`, { what: "the reading to begin", timeout: 30000 });
    await app.waitFor(`/Klik|click/.test(document.querySelector('.note-search-dialog .note-search-status').textContent)`, { what: "all notes to be read", timeout: 200000 });
    const measure = question => app.evaluate(`new Promise(done => {
      const f = document.querySelector('.note-search-dialog input'), list = document.querySelector('.note-search-dialog .note-search-list'), from = performance.now(), times = [];
      const watch = new MutationObserver(() => { times.push(Math.round(performance.now() - from)); }); watch.observe(list, { childList: true });
      f.value = ${JSON.stringify(question)}; f.dispatchEvent(new Event('input', { bubbles: true }));
      setTimeout(() => { watch.disconnect(); done({ first: times[0], last: times.at(-1), title: list.querySelector('b')?.textContent }); }, 1800);
    })`);
    await measure("raport dla klienta");
    const found = [await measure("dlaczego strona przestała działać"), await measure("termin umowy"), await measure("certyfikat wygasł")];
    console.log("results after (ms):", JSON.stringify(found));
    assert.equal(found[2].title, "Awaria");
    for (const { first, last } of found) assert.ok(first < 400 && last < 900, `first ${first} ms, complete ${last} ms`);
  } finally { await app.stop({ force: true }); }
});
