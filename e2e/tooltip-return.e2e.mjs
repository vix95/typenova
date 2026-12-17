// Coming back to the window gives the focus back to the element that had it; its tooltip does not show then. A focus by the keyboard still shows it.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shown = `!!document.querySelector('.typenova-tooltip.visible')`;

test("no tooltip when the window comes back, one when the focus is moved", { skip }, async () => {
  const app = await startApp();
  try {
    await app.ready();
    const button = `document.getElementById('sidebarFoldButton') ?? document.querySelector('#sideFootFold')`;
    // Focused by the person: the tooltip comes after its delay.
    await app.evaluate(`(${button}).focus(); true`);
    await app.waitFor(shown, { what: "the tooltip of a focused button" });
    await app.evaluate(`(${button}).blur(); true`);
    await app.waitFor(`!${shown}`, { what: "the tooltip gone" });
    // The window was left and comes back: the focus returns to the same button, without a tooltip.
    await app.evaluate(`window.dispatchEvent(new Event('blur')); (${button}).focus(); window.dispatchEvent(new Event('focus')); true`);
    await app.sleep(700);
    assert.equal(await app.evaluate(shown), false, "no tooltip after coming back");
  } finally { await app.stop(); }
});
