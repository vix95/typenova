// The buttons of the status bar beside the microphone: slides (only for a Markdown document) and the incognito mode (with nothing chosen it opens its settings), and a tooltip whose shortcut can be read in every look.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem, openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;

/** The contrast of the shortcut in the tooltip with what is behind it, its opacity counted in. */
const CONTRAST = `(() => {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgb = colour => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = colour; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const key = document.querySelector('.typenova-tooltip-shortcut'), back = rgb(getComputedStyle(key.parentElement).backgroundColor), share = Number(getComputedStyle(key).opacity);
  const front = rgb(getComputedStyle(key).color).map((value, index) => value * share + back[index] * (1 - share));
  const light = colour => { const [r, g, b] = colour.map(value => { const v = value / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const [high, low] = [light(front), light(back)].sort((a, b) => b - a);
  return (high + .05) / (low + .05);
})()`;

test("slides and the incognito mode start from the status bar, and the shortcut of a tooltip can be read", { skip }, async () => {
  const folder = writeFiles(workspace("status-buttons"), { "note.md": "# One\n\n## Two\n", "data.json": "{}\n" });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await openNote(app, "note.md", "One");
    for (const [theme, contrast] of [["dark", false], ["light", false], ["dark", true]]) {
      await app.evaluate(`(() => { const s = document.getElementById('lookModeSelect'); s.value = '${theme}'; s.dispatchEvent(new Event('change', { bubbles: true })); const c = document.getElementById('contrastToggle'); if (c.checked !== ${contrast}) c.click(); return true; })()`);
      const at = await app.evaluate(`(() => { const r = document.getElementById('dictationToggle').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await app.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 500, y: 300 });
      await app.sleep(300);
      await app.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
      await app.waitFor(`document.querySelector('.typenova-tooltip.visible .typenova-tooltip-shortcut')?.textContent.includes('Alt')`, { what: "the tooltip of the microphone" });
      const ratio = await app.evaluate(CONTRAST);
      assert.ok(ratio >= 4.5, `${theme}${contrast ? " high contrast" : ""}: the shortcut can be read (${ratio.toFixed(2)})`);
      if (shots) await app.screenshot(`${shots}/status-${theme}${contrast ? "-contrast" : ""}.png`);
    }

    await app.click("#slidesStart");
    await app.waitFor(`document.querySelector('dialog.slides-dialog')?.open`, { what: "the slides" });
    await app.key("Escape", "Escape", 27);
    await openNote(app, "data.json", "{}");
    await app.waitFor(`document.getElementById('slidesStart').hidden`, { what: "no slides for a file that is not Markdown" });

    // Nothing is chosen yet: the button leads to where it is chosen.
    await app.click("#incognitoToggle");
    await app.waitFor(`document.getElementById('settingsDialog').open && document.activeElement.id === 'incognitoAddFolder'`, { what: "the settings of the incognito mode" });
    assert.equal(await app.evaluate(`document.getElementById('incognitoToggle').getAttribute('aria-pressed')`), "false");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), [], "nothing in the console");
  } finally { await app.stop({ force: true }); }
});
