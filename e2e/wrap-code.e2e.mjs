// Settings › Writing › Wrap code blocks: a long line of a code block goes on in the next line in the preview and in the writing mode, and scrolls
// sideways again when the setting is off; the choice is remembered.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const long = `${"a long line of code that does not fit ".repeat(12)}end`;
const sideways = selector => `(() => { const pre = document.querySelector(${JSON.stringify(selector)}); return pre ? pre.scrollWidth > pre.clientWidth + 4 : null; })()`;

test("code blocks wrap their long lines when the setting is on", { skip }, async () => {
  const folder = writeFiles(path.join(workspace("wrap-code"), "notes"), { "code.md": `# Code\n\n\`\`\`text\n${long}\nshort\n\`\`\`\n\nAfter.\n` });
  const app = await startApp({ projects: [folder], viewMode: "split" });
  try {
    await app.ready();
    await openNote(app, "code.md", "Code");
    const preview = ".markdown-body pre";
    await app.waitFor(`${sideways(preview)} === true`, { what: "the long line scrolls sideways first" });
    await app.key(",", "Comma", 188, 2);
    await app.evaluate(`document.querySelector('.settings-nav [data-section="write"]').click(); document.getElementById('wrapCodeToggle').click(); document.getElementById('settingsDialog').close(); true`);
    await app.waitFor(`${sideways(preview)} === false`, { what: "the long line wrapped in the preview" });
    if (shots) await app.screenshot(path.join(shots, "wrap-code.png"));
    // The writing mode draws the block as a widget: wrapped too.
    await app.evaluate(`document.getElementById('modeWrite').click()`);
    await app.waitFor(`${sideways(".cm-writer-code-widget pre")} === false`, { what: "the long line wrapped in the writing mode" });
    assert.equal(await app.evaluate(`localStorage.getItem('typenova.wrapCode')`), "true");
    // Off again: sideways again.
    await app.evaluate(`document.getElementById('wrapCodeToggle').click()`);
    await app.waitFor(`${sideways(".cm-writer-code-widget pre")} === true`, { what: "the long line scrolls again" });
  } finally { await app.stop(); }
});
