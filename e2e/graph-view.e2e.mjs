// The section graph and tree on a large project: the colour mode can be switched (and is named in both languages), the legend follows it,
// and the tree draws only the cards near the view, drawing more as it is panned or walked with the keyboard.
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const FILES = 150;
const note = i => {
  const lines = [`# Topic ${i}`, "", `See [[Topic ${(i * 7 + 3) % FILES}]].`, ""];
  for (let h = 1; h <= 4; h++) { lines.push(`## Part ${i}.${h}`, "", "Words.", ""); for (let k = 1; k <= 2; k++) lines.push(`### Detail ${i}.${h}.${k}`, "", "Words.", ""); }
  return lines.join("\n");
};
const cards = `document.querySelectorAll('#brainTree .brain-tree-node').length`;

test("the graph colours switch by mode and the tree draws only what is near the view", { skip }, async () => {
  const folder = writeFiles(workspace("graph-view"), Object.fromEntries(Array.from({ length: FILES }, (_, i) => [`n/t${i}.md`, note(i)])));
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.evaluate(`document.getElementById('sidebarBrainTab').click()`);
    await app.waitFor(`/\\d/.test(document.getElementById('brainStatus')?.textContent ?? '') && !!document.querySelector('#brainGraph .brain-canvas')`, { what: "the graph", timeout: 120000 });

    // The colour mode: by level (the default) with a legend of the levels, then by file, then one colour, then back.
    const mode = () => app.evaluate(`({ label: document.getElementById('brainColorModeLabel').textContent, aria: document.getElementById('brainColorModeButton').getAttribute('aria-label'),
      tip: document.getElementById('brainColorModeButton').dataset.tooltip, keys: [...document.querySelectorAll('#brainColorLegend .brain-level-key')].map(k => k.textContent),
      legendHidden: document.getElementById('brainColorLegend').hidden, stored: localStorage.getItem('typenova.graph.colorMode') })`);
    const start = await mode();
    assert.deepEqual(start.keys, ["H1", "H2", "H3", "H4+"], "the legend shows the levels");
    assert.ok(start.aria && start.aria === start.tip, "the button has a label and the same tooltip");
    const sizes = await app.evaluate(`[...document.querySelectorAll('#brainColorLegend .brain-level-dot')].map(d => d.getBoundingClientRect().width)`);
    assert.ok(sizes[0] > sizes[1] && sizes[1] > sizes[2], `a higher heading has a larger dot (${sizes})`);
    const pixel = () => app.evaluate(`(() => { const c = document.querySelector('#brainGraph .brain-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) >>> 0; return h; })()`);
    const before = await pixel();
    await app.evaluate(`document.getElementById('brainColorModeButton').click()`);
    const byFile = await mode();
    assert.equal(byFile.stored, "file"); assert.equal(byFile.keys.length, 0); assert.equal(byFile.legendHidden, false);
    assert.notEqual(await pixel(), before, "the graph is drawn in the new colours");
    await app.evaluate(`document.getElementById('brainColorModeButton').click()`);
    assert.equal((await mode()).legendHidden, true, "one colour needs no legend");
    await app.evaluate(`document.getElementById('brainColorModeButton').click()`);
    assert.equal((await mode()).stored, "level");

    // The other language names the mode too.
    const lang = await app.evaluate(`document.documentElement.lang`);
    await app.evaluate(`document.documentElement.lang = '${lang === "en" ? "pl" : "en"}'; document.getElementById('brainColorModeButton').click(); document.getElementById('brainColorModeButton').click(); document.getElementById('brainColorModeButton').click();`);
    const other = await mode();
    assert.notEqual(other.label, start.label, "the label follows the language");
    await app.evaluate(`document.documentElement.lang = '${lang}'`);

    // The tree: 1950 sections, a few hundred cards at most, each with the dot of its level.
    await app.evaluate(`document.getElementById('brainTreeModeButton').click()`);
    await app.waitFor(`${cards} > 0`, { what: "the tree", timeout: 30000 });
    const first = await app.evaluate(`({ count: ${cards}, dots: document.querySelectorAll('#brainTree .brain-tree-node-dot').length, h1: getComputedStyle(document.querySelector('#brainTree .brain-tree-node.level-1 .brain-tree-node-dot')).width })`);
    assert.ok(first.count < 400, `only the cards near the view are drawn (${first.count})`);
    assert.equal(first.dots, first.count);
    assert.equal(first.h1, "9px");

    // Panning far down draws the cards that come into view and takes away those left behind.
    const firstIds = await app.evaluate(`[...document.querySelectorAll('#brainTree .brain-tree-node')].map(n => n.dataset.sectionId)`);
    await app.evaluate(`(() => { const t = document.getElementById('brainTree'), r = t.getBoundingClientRect(), x = r.left + 30, y = r.top + r.height - 30;
      const fire = (type, cy) => t.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: cy }));
      fire('pointerdown', y); for (let i = 1; i <= 10; i++) fire('pointermove', y - i * 300); fire('pointerup', y - 3000); })()`);
    await app.sleep(400);
    const moved = await app.evaluate(`[...document.querySelectorAll('#brainTree .brain-tree-node')].map(n => n.dataset.sectionId)`);
    assert.ok(moved.length > 0 && moved.length < 400, `still only the cards near the view (${moved.length})`);
    assert.ok(moved.some(id => !firstIds.includes(id)), "new cards came into view");

    // The keyboard walks the whole tree: the next card is drawn and brought into view.
    await app.evaluate(`document.querySelector('#brainTree .brain-tree-node-card').focus()`);
    const walk = [];
    for (let i = 0; i < 30; i++) { await app.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 }); await app.send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 }); }
    await app.sleep(300);
    walk.push(await app.evaluate(`(() => { const card = document.activeElement, t = document.getElementById('brainTree').getBoundingClientRect(), r = card.getBoundingClientRect();
      return { isCard: card.classList.contains('brain-tree-node-card'), inView: r.top >= t.top - 1 && r.bottom <= t.bottom + 1 }; })()`));
    assert.deepEqual(walk[0], { isCard: true, inView: true }, "the focused card is drawn and in view");
  } finally {
    await app.stop({ force: true });
  }
});
