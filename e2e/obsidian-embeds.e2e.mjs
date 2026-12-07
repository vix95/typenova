// Obsidian-style notes in the preview: a picture embedded by its name from anywhere in the project, a note and a part of a note shown inside
// another (a title that opens it, an embed of itself refused), and callouts (coloured, titled, folded or not).
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { clickTreeFile, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#5a8"/></svg>';
const TODAY = [
  "# Today", "",
  "Logo: ![[logo.svg|20]]", "",
  "![[Plans#Spring]]", "",
  "![[Plans]]", "",
  "![[today]]", "",
  "> [!warning] Mind the gap", "> Look **both** ways.", "",
  "> [!tip]- More to read", "> Folded text.", "",
  "> A plain quote.", "",
].join("\n");
const PLANS = ["# Plans", "", "Intro of the plans.", "", "## Spring", "", "Sow seeds.", "", "## Summer", "", "Harvest.", ""].join("\n");

test("pictures found by name, notes shown inside notes, and callouts", { skip }, async () => {
  const folder = writeFiles(workspace("obsidian"), { "notes/today.md": TODAY, "archive/Plans.md": PLANS, "attachments/logo.svg": ICON });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await clickTreeFile(app, "notes");
    await openNote(app, "today.md", "Mind the gap");

    // The picture is not beside the note: it is found in attachments/ by its name.
    await app.waitFor(`(() => { const i = document.querySelector('#preview img[data-embed="logo.svg"]'); return i && i.complete && i.naturalWidth > 0; })()`, { what: "the embedded picture", timeout: 20000 });
    const logo = await app.evaluate(`(() => { const i = document.querySelector('#preview img[data-embed="logo.svg"]'); return { path: i.dataset.localPath.replace(/\\\\/g, '/').split('/').slice(-2).join('/'), width: Math.round(i.getBoundingClientRect().width) }; })()`);
    assert.deepEqual(logo, { path: "attachments/logo.svg", width: 20 });

    // A section of another note, the whole note, and the note itself refused.
    await app.waitFor(`document.querySelectorAll('#preview .note-embed[data-embed-state="done"]').length === 3`, { what: "the embedded notes", timeout: 20000 });
    const embeds = await app.evaluate(`[...document.querySelectorAll('#preview .note-embed')].map(e => ({ title: e.querySelector('.note-embed-title')?.textContent ?? '', text: (e.querySelector('.note-embed-body')?.innerText ?? e.innerText).replace(/\\s+/g, ' ').trim(), missing: e.classList.contains('is-missing') }))`);
    assert.deepEqual(embeds[0], { title: "Plans#Spring", text: "Spring Sow seeds.", missing: false });
    assert.equal(embeds[1].title, "Plans"); assert.match(embeds[1].text, /^Plans Intro of the plans\. Spring Sow seeds\. Summer Harvest\.$/);
    assert.equal(embeds[2].missing, true, "a note does not show itself inside itself");
    const label = await app.evaluate(`document.querySelector('#preview .note-embed-title').getAttribute('aria-label')`);
    assert.ok(label === "Open Plans#Spring" || label === "Otwórz Plans#Spring", label);

    // Callouts: the kind, the title (with its formatting), the body; a folded one opens on a click; a plain quote stays a quote.
    const callouts = await app.evaluate(`[...document.querySelectorAll('#preview .callout')].map(c => ({ tag: c.tagName, kind: c.dataset.callout, title: c.querySelector('.callout-title').innerText.trim(), icon: !!c.querySelector('.callout-title svg'), body: c.querySelector('.callout-content').textContent.trim(), open: c.open ?? null }))`);
    assert.deepEqual(callouts, [
      { tag: "DIV", kind: "warning", title: "Mind the gap", icon: true, body: "Look both ways.", open: null },
      { tag: "DETAILS", kind: "tip", title: "More to read", icon: true, body: "Folded text.", open: false },
    ]);
    assert.equal(await app.evaluate(`document.querySelectorAll('#preview blockquote').length`), 1);
    await app.click("#preview details.callout > summary");
    assert.equal(await app.evaluate(`document.querySelector('#preview details.callout').open`), true);
    const edge = await app.evaluate(`getComputedStyle(document.querySelector('#preview .callout-warning')).borderLeftColor`);
    assert.notEqual(edge, await app.evaluate(`getComputedStyle(document.querySelector('#preview .callout-tip')).borderLeftColor`), "each kind has its colour");

    // The title of an embedded note opens it.
    await app.click("#preview .note-embed-title");
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('Intro of the plans')`, { what: "the embedded note opened in the editor", timeout: 15000 });
  } finally {
    await app.stop();
  }
});
