// The cursor of a terminal stays at the prompt after a change of the width, also on Windows 10, whose host of the shells keeps its rows as they were.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { exeExists, ROOT, startApp, workspace, writeFiles } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const PROMPT_MS = 90000;

test("a screen that is told of Windows 10 keeps the cursor at the prompt; one that is not loses it", { skip }, async () => {
  const library = await build({ stdin: { contents: `import { Terminal } from "@xterm/xterm"; globalThis.TestTerminal = Terminal;`, resolveDir: ROOT }, bundle: true, format: "iife", write: false });
  const app = await startApp();
  try {
    await app.ready();
    await app.evaluate(`${library.outputFiles[0].text};0`);
    /** How many rows below the prompt the cursor is, when the host of the shell puts it in the row it had before the change. */
    const offBy = pty => app.evaluate(`(async () => {
      const host = document.body.appendChild(document.createElement("div"));
      const term = new TestTerminal({ cols: 80, rows: 28, windowsPty: ${JSON.stringify(pty)} });
      term.open(host);
      const put = text => new Promise(done => term.write(text, done));
      for (let i = 0; i < 7; i++) await put("x".repeat(120) + "\\r\\n");
      await put("a file\\r\\n".repeat(13) + "PS C:\\\\work>");
      const row = term.buffer.active.cursorY, column = term.buffer.active.cursorX;
      term.resize(130, 28);
      await put("\\x1b[" + (row + 1) + ";" + (column + 1) + "H");
      const shown = term.buffer.active;
      const prompt = Array.from({ length: term.rows }, (_, i) => shown.getLine(shown.viewportY + i)?.translateToString(true) ?? "").findIndex(text => text.startsWith("PS C:"));
      const off = shown.cursorY - prompt;
      term.dispose(); host.remove();
      return off;
    })()`);
    assert.equal(await offBy({ backend: "conpty" }), 7, "the fault: the screen broke the seven long lines anew, the host did not");
    assert.equal(await offBy({ backend: "conpty", buildNumber: 19041 }), 0);
  } finally { await app.stop(); }
});

/** How many rows a line of 300 letters takes in the terminal of the program, narrow and then wide. */
async function rowsOfLongLine(platformVersion) {
  const app = await startApp({ projects: [writeFiles(workspace("term-version"), { "note.md": "# T\n" })] });
  try {
    await app.ready();
    const text = `[...document.querySelectorAll('#terminalBody .xterm-rows > div')].map(row => row.innerText.trim())`;
    const size = async width => { await app.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }); await app.sleep(1000); };
    if (platformVersion) {
      const userAgent = await app.evaluate(`navigator.userAgent`);
      await app.send("Emulation.setUserAgentOverride", { userAgent, userAgentMetadata: { platform: "Windows", platformVersion, architecture: "x86", model: "", mobile: false } });
      assert.equal(await app.evaluate(`navigator.userAgentData.getHighEntropyValues(["platformVersion"]).then(told => told.platformVersion)`), platformVersion);
    }
    await size(800);
    await app.key("`", "Backquote", 192, 2);
    await app.waitFor(`/[>$#]$/.test(${text}.filter(Boolean).at(-1) ?? '')`, { timeout: PROMPT_MS, what: "a prompt" });
    await app.evaluate(`document.querySelector('#terminalBody .xterm-helper-textarea').focus()`);
    await app.type("'q' * 300");
    await app.key("Enter", "Enter", 13);
    await app.waitFor(`${text}.filter(row => /^q+$/.test(row)).length > 1`, { timeout: PROMPT_MS, what: "the long line" });
    // The shell is ended first: the one of the Windows this test runs on would send its own picture of the screen after the change.
    await app.type("exit");
    await app.key("Enter", "Enter", 13);
    await app.waitFor(`${text}.some(row => /Press Enter|Naciśnij Enter/.test(row))`, { timeout: PROMPT_MS, what: "the end of the shell" });
    const count = () => app.evaluate(`${text}.filter(row => /^q+$/.test(row)).length`);
    const narrow = await count();
    await size(1900);
    return [narrow, await count()];
  } finally { await app.stop(); }
}

test("the program tells the screen which Windows it runs on", { skip: skip || process.platform !== "win32", timeout: 400000 }, async () => {
  const [narrow, wide] = await rowsOfLongLine("10.0.0");
  assert.equal(wide, narrow, "Windows 10: the lines are left as they were");
  const [before, after] = await rowsOfLongLine("15.0.0");
  assert.ok(after < before, `Windows 11: the lines use the new width (${before} rows, then ${after})`);
});
