// The person's own snippets: added in Settings › Writing, put in with their word and Tab (today's date and the caret where the snippet says), from the "/" menu and from the dialog of snippets; a wrong word is refused.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const today = () => { const d = new Date(), two = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const docText = "document.querySelector('.cm-content').cmTile.view.state.doc.toString()";

/** Fills the dialog of a snippet and saves it. */
async function addSnippet(app, name, trigger, body) {
  await app.click("#snippetAdd");
  await app.waitFor(`!!document.querySelector('dialog.snippet-dialog[open]')`, { what: "the dialog of a snippet" });
  await app.evaluate(`(() => { const d = document.querySelector('dialog.snippet-dialog[open]'), [n, t] = d.querySelectorAll('.name-dialog-input'), b = d.querySelector('textarea'); n.value = ${JSON.stringify(name)}; t.value = ${JSON.stringify(trigger)}; b.value = ${JSON.stringify(body)}; d.querySelector('button.primary').click(); })()`);
}

test("own snippets are added in the settings and put in with their word, the / menu and the dialog", { skip }, async () => {
  const folder = writeFiles(workspace("own-snippets"), { "note.md": "# Note\n\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.key(",", "Comma", 188, 2);
    await app.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
    await app.evaluate(`document.querySelector('.settings-nav [data-section="write"]').click()`);
    await addSnippet(app, "Meeting", ";meet", "## Meeting {date}\n\n- {cursor}\n");
    await app.waitFor(`!document.querySelector('dialog.snippet-dialog[open]') && document.querySelectorAll('#snippetList .snippet-item').length === 1`, { what: "the snippet in the list" });
    await addSnippet(app, "Bad", "two words", "x");
    await app.waitFor(`!document.querySelector('dialog.snippet-dialog[open] .name-dialog-error').hidden`, { what: "the word with a space refused" });
    assert.match(await app.text("dialog.snippet-dialog[open] .name-dialog-error"), /spac/);
    await app.evaluate(`document.querySelector('dialog.snippet-dialog[open]').close()`);
    await addSnippet(app, "Signature", ";sig", "Kind regards");
    await app.waitFor(`document.querySelectorAll('#snippetList .snippet-item').length === 2`, { what: "two snippets" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('#snippetList .snippet-name')].map(n => n.textContent)`), ["Meeting", "Signature"]);
    if (shots) { await app.evaluate(`document.getElementById('snippetList').scrollIntoView({ block: 'center' })`); await app.sleep(300); await app.screenshot(`${shots}/own-snippets-settings.png`); }
    await app.evaluate(`document.getElementById('settingsDialog').close(); true`);

    await openNote(app, "note.md", "Note");
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); })()`);
    await app.type(";meet");
    await app.waitFor(`${docText}.endsWith(';meet')`, { what: "the word typed" });
    await app.key("Tab", "Tab", 9);
    await app.waitFor(`${docText}.includes('## Meeting ${today()}')`, { what: "the snippet put in with its date" });
    await app.type("first point");
    assert.equal(await app.evaluate(docText), `# Note\n\n## Meeting ${today()}\n\n- first point\n`, "the caret was where {cursor} was");

    // Tab after a word that is not a snippet's still does what it always does.
    await app.type(" word;sig");
    await app.waitFor(`${docText}.includes('first point word;sig')`, { what: "the glued word typed" });
    await app.key("Tab", "Tab", 9);
    assert.equal(await app.evaluate(`${docText}.includes('Kind regards')`), false, "a word glued to text brings nothing");

    // The "/" menu in the Write mode offers the own snippets first, with their words.
    await app.evaluate(`document.getElementById('modeWrite').click()`);
    await app.waitFor(`document.body.classList.contains('writer-mode')`, { what: "the Write mode" });
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ changes: { from: v.state.doc.length, insert: '\\n' }, selection: { anchor: v.state.doc.length + 1 } }); v.focus(); })()`);
    await app.type("/sig");
    await app.waitFor(`!document.getElementById('slashMenu').hidden && document.querySelector('#slashMenu .side-row kbd')?.textContent === ';sig'`, { what: "the own snippet in the / menu" });
    await app.key("Enter", "Enter", 13);
    await app.waitFor(`${docText}.endsWith('\\nKind regards')`, { what: "the snippet from the / menu" });

    // The dialog of snippets lists them above the built-in ones.
    await app.evaluate(`document.getElementById('insertSnippet').click()`);
    await app.waitFor(`document.getElementById('snippetDialog').open`, { what: "the dialog of snippets" });
    assert.deepEqual(await app.evaluate(`[...document.querySelectorAll('#snippetSelect optgroup.own-snippets option')].map(o => o.textContent)`), ["Meeting · ;meet", "Signature · ;sig"]);
    await app.evaluate(`document.getElementById('snippetDialog').close()`);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
