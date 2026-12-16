// The tabs of the terminals: a double click renames one (also a tab that is not in use yet), and a tab dragged along the strip
// makes the others step aside to show where it lands, then takes that place.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const names = `[...document.querySelectorAll('#terminalTabs .terminal-tab')].map(t => t.querySelector('.terminal-tab-name')?.textContent ?? '(editing)')`;
const box = index => `(() => { const b = document.querySelectorAll('#terminalTabs .terminal-tab')[${index}].getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width }; })()`;

test("a double click renames a terminal and a dragged tab glides to its place", { skip }, async () => {
  const app = await startApp();
  const mouse = (type, x, y, extra = {}) => app.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1, ...extra });
  try {
    await app.ready();
    await app.key("`", "Backquote", 192, 2);
    await app.waitFor(`document.querySelectorAll('#terminalTabs .terminal-tab').length === 1`, { what: "the first terminal" });
    for (let i = 0; i < 2; i++) { await app.evaluate(`document.getElementById('terminalNew').click()`); await app.sleep(300); }
    await app.waitFor(`document.querySelectorAll('#terminalTabs .terminal-tab').length === 3`, { what: "three terminals" });
    const start = await app.evaluate(names);

    // A double click on a tab that is not in use: the first click makes it the one in use and draws the tabs again.
    const first = await app.evaluate(box(0));
    await mouse("mousePressed", first.x, first.y, { buttons: 1 }); await mouse("mouseReleased", first.x, first.y);
    await mouse("mousePressed", first.x, first.y, { buttons: 1, clickCount: 2 }); await mouse("mouseReleased", first.x, first.y, { clickCount: 2 });
    await app.waitFor(`document.activeElement?.classList.contains('terminal-tab-rename')`, { what: "the field for the name" });
    await app.evaluate(`document.activeElement.value = 'server'`);
    await app.key("Enter", "Enter", 13);
    await app.waitFor(`${names}[0] === 'server'`, { what: "the new name" });

    // Dragging the first tab past the third: the tabs step aside while it is dragged, and it ends last.
    const from = await app.evaluate(box(0)), to = await app.evaluate(box(2));
    await mouse("mouseMoved", from.x, from.y); await mouse("mousePressed", from.x, from.y, { buttons: 1 });
    // Past the middle of the last tab, still on the strip.
    const end = to.x + to.w * 0.3;
    for (const step of [0.2, 0.5, 0.8, 1]) await mouse("mouseMoved", from.x + (end - from.x) * step, from.y, { buttons: 1 });
    await app.sleep(250);
    const during = await app.evaluate(`({ faded: !!document.querySelector('#terminalTabs .terminal-tab.is-drag-source'), moved: [...document.querySelectorAll('#terminalTabs .terminal-tab')].filter(t => t.style.transform).length, line: !!document.querySelector('.terminal-tab-drop-line') })`);
    assert.deepEqual(during, { faded: true, moved: 3, line: false }, "the others step aside and the dragged one waits at its new place");
    await mouse("mouseReleased", end, from.y);
    await app.waitFor(`${names}.at(-1) === 'server'`, { what: "the new order" });
    assert.deepEqual(await app.evaluate(names), [start[1], start[2], "server"]);
    assert.equal(await app.evaluate(`[...document.querySelectorAll('#terminalTabs .terminal-tab')].some(t => t.style.transform || t.classList.contains('is-drag-source'))`), false, "nothing is left shifted");
  } finally { await app.stop(); }
});
