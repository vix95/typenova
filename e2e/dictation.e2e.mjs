// Dictation, with the real model of speech and a recording in the place of the microphone (nobody's room is listened to): the model is downloaded after the
// person agreed (from a server on this computer), what is said comes to the caret after each pause, ending keeps the last words, and the model can be removed.
// Runs only where the model is: TYPENOVA_WHISPER names a folder with its three files and pl.wav (16 kHz, 16 bits, mono, two sentences).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const MODEL = process.env.TYPENOVA_WHISPER;
const skip = (!exeExists() && "the end-to-end build is missing (npm run e2e:build)") || (!MODEL && "the model of speech is not here (TYPENOVA_WHISPER)");
const shots = process.env.E2E_SHOTS;
const docText = "document.querySelector('.cm-content').cmTile.view.state.doc.toString()";
const pressed = "document.getElementById('dictationToggle').getAttribute('aria-pressed')";

test("speech comes to the caret, after the model was downloaded with consent", { skip }, async () => {
  const asked = [];
  let slow = true;
  const server = http.createServer((request, response) => {
    const file = path.join(MODEL, path.basename(request.url));
    asked.push(path.basename(request.url));
    response.setHeader("Content-Length", fs.statSync(file).size);
    // The first time the second file never comes to its end, so that there is something to cancel.
    if (slow && file.includes("encoder")) { response.write(Buffer.alloc(3_000_000)); setTimeout(() => response.write(Buffer.alloc(3_000_000)), 500); } else fs.createReadStream(file).pipe(response);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  process.env.TYPENOVA_E2E_WHISPER_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.TYPENOVA_E2E_AUDIO = path.join(MODEL, "pl.wav");
  const folder = writeFiles(workspace("dictation"), { "note.md": "# Notatka\n\nWstęp.\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "note.md", "Notatka");
    await app.evaluate(`(() => { const v = document.querySelector('.cm-content').cmTile.view; v.dispatch({ selection: { anchor: v.state.doc.length - 1 } }); v.focus(); })()`);

    await app.key("m", "KeyM", 77, 3);
    await app.waitFor(`document.querySelector('dialog.dictation-dialog')?.open`, { what: "the question about the download" });
    assert.deepEqual(asked, [], "nothing is downloaded before the person agrees");
    assert.match(await app.text("dialog.dictation-dialog"), /huggingface\.co/);
    if (shots) await app.screenshot(`${shots}/dictation-ask.png`);
    await app.click("dialog.dictation-dialog .primary");
    await app.waitFor(`document.querySelector('.dictation-dialog progress').value > 2500000`, { what: "the progress" });
    if (shots) await app.screenshot(`${shots}/dictation-progress.png`);
    await app.key("Escape", "Escape", 27);
    await app.waitFor(`!document.querySelector('dialog.dictation-dialog') && ${pressed} === 'false'`, { what: "the download cancelled" });

    slow = false;
    await app.waitFor(`window.__TAURI_INTERNALS__.invoke('dictation_state').then(s => s.installed === false)`, { what: "no model yet" });
    await app.sleep(500);
    asked.length = 0;
    await app.click("#dictationToggle");
    await app.waitFor(`document.querySelector('dialog.dictation-dialog')?.open`, { what: "the question again" });
    await app.click("dialog.dictation-dialog .primary");
    await app.waitFor(`!document.querySelector('dialog.dictation-dialog') && ${pressed} === 'true'`, { what: "the download done and the microphone open", timeout: 60000 });
    assert.deepEqual(asked, ["encoder_model_int8.onnx", "decoder_model_merged_int8.onnx"], "what was complete is not downloaded again");
    await app.waitFor(`/Dziś na spotkaniu ustaliliśmy nowy termin/.test(${docText})`, { what: "the first sentence while the dictation goes on", timeout: 60000 });
    assert.equal(await app.evaluate(pressed), "true");
    if (shots) await app.screenshot(`${shots}/dictation-on.png`);
    await app.waitFor(`/Raport trzeba wysłać do piątku/.test(${docText})`, { what: "the second sentence", timeout: 60000 });
    await app.key("m", "KeyM", 77, 3);
    await app.waitFor(`${pressed} === 'false'`, { what: "the end of the dictation", timeout: 30000 });
    const text = (await app.evaluate(docText)).split("\n")[2];
    assert.equal(text, "Wstęp. Dziś na spotkaniu ustaliliśmy nowy termin. Raport trzeba wysłać do piątku.");

    // Ended in the middle of the first sentence: what was said until then is still written.
    await app.key("m", "KeyM", 77, 3);
    await app.waitFor(`document.getElementById('dictationToggle').classList.contains('is-hearing')`, { what: "speech heard", timeout: 20000 });
    await app.sleep(700);
    await app.key("m", "KeyM", 77, 3);
    await app.waitFor(`${pressed} === 'false'`, { what: "the end", timeout: 30000 });
    assert.ok((await app.evaluate(docText)).split("\n")[2].length > text.length + 5, "the last words are kept");

    await app.key(",", "Comma", 188, 2);
    await app.waitFor(`document.getElementById('settingsDialog').open`, { what: "the settings" });
    await app.evaluate(`document.querySelector('.settings-nav [data-section="write"]').click(); document.getElementById('dictationModelButton').scrollIntoView({ block: 'center' })`);
    assert.equal(await app.evaluate(`document.getElementById('dictationModelButton').dataset.installed`), "true");
    if (shots) { await app.sleep(300); await app.screenshot(`${shots}/dictation-settings.png`); }
    await app.click("#dictationModelButton");
    await app.waitFor(`document.getElementById('appPromptDialog').open`, { what: "the question about removing" });
    await app.click("#appPromptConfirm");
    await app.waitFor(`document.getElementById('dictationModelButton').dataset.installed === 'false'`, { what: "the model removed" });
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); server.closeAllConnections(); server.close(); delete process.env.TYPENOVA_E2E_AUDIO; delete process.env.TYPENOVA_E2E_WHISPER_URL; }
});
