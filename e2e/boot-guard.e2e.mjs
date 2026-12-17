// A start that did not finish makes the next one careful: the reading mode goes back to Split, and after a second one the last files stay closed.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";

test("after a start that never finished the reading mode is not restored, and after two the open files are put aside", { skip }, async () => {
  const app = await startApp();
  try {
    await app.ready();
    // As if the last start had frozen while it laid out a book.
    await app.evaluate(`window.addEventListener('pagehide', () => { localStorage.setItem('typenova.viewMode', 'read'); localStorage.setItem('typenova.reading.layout', 'book'); localStorage.setItem('typenova.startsUnfinished', '1'); }); true`);
    await app.evaluate(`setTimeout(() => location.reload(), 50); true`);
    await app.sleep(2500);
    await app.ready();
    assert.deepEqual(await app.evaluate(`[localStorage.getItem('typenova.viewMode'), localStorage.getItem('typenova.reading.layout')]`), ["split", "page"]);
    await app.waitFor(`/did not finish|nie skończyło/.test(document.getElementById('appToast')?.textContent ?? '')`, { what: "the message about the careful start", timeout: 15000 });
    await app.waitFor(`localStorage.getItem('typenova.startsUnfinished') === null`, { what: "the start counted as finished" });
    // Two in a row: the list of open files is put aside, not deleted.
    await app.evaluate(`window.addEventListener('pagehide', () => { localStorage.setItem('typenova.startsUnfinished', '2'); localStorage.setItem('typenova.openSession.v1', '{"marker":1}'); }); true`);
    await app.evaluate(`setTimeout(() => location.reload(), 50); true`);
    await app.sleep(2500);
    await app.ready();
    assert.equal(await app.evaluate(`localStorage.getItem('typenova.openSession.v1.aside')`), '{"marker":1}');
  } finally { await app.stop(); }
});
