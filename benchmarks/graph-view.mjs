// Measures the section graph in the real program (the isolated end-to-end build): opening the Graph view, one full redraw, hovering, and the Tree view.
// Usage: npm run e2e:build, then node benchmarks/graph-view.mjs [files] — a made-up project of `files` notes with 12 headings each and links between them.
import { startApp, workspace, writeFiles } from "../e2e/harness.mjs";

const FILES = Number(process.argv[2] ?? 300);
const note = i => {
  const lines = [`# Topic ${i}`, "", `About topic ${i}, see [[Topic ${(i * 7 + 3) % FILES}]].`, ""];
  for (let h = 1; h <= 4; h++) {
    lines.push(`## Part ${i}.${h}`, "", `Text of part ${h}, close to [[Part ${(i + h) % FILES}.${h}]].`, "");
    for (let k = 1; k <= 2; k++) lines.push(`### Detail ${i}.${h}.${k}`, "", "A few words.", "");
  }
  lines.push(`## Summary ${i}`, "", "The end.", "");
  return lines.join("\n");
};
const files = Object.fromEntries(Array.from({ length: FILES }, (_, i) => [`notes/topic-${String(i).padStart(4, "0")}.md`, note(i)]));
const app = await startApp({ projects: [writeFiles(workspace("graph-bench"), files)] });
const result = {};
try {
  await app.ready();
  let start = Date.now();
  await app.evaluate(`document.getElementById('sidebarBrainTab').click()`);
  await app.waitFor(`/\\d/.test(document.getElementById('brainStatus')?.textContent ?? '') && !!document.querySelector('#brainGraph canvas')`, { timeout: 180000, what: "the graph" });
  result.firstGraphMs = Date.now() - start;
  await app.waitFor(`!document.getElementById('brainIndexProgress') || document.getElementById('brainIndexProgress').hidden`, { timeout: 180000, what: "the index" });
  result.indexedMs = Date.now() - start;
  await app.sleep(1500);
  result.status = await app.text("#brainStatus");
  const redraw = `(() => { const c = document.querySelector('#brainGraph canvas'); const times = []; for (let i = 0; i < 15; i++) { const t = performance.now(); c.__typenovaUpdateLabels(); times.push(performance.now() - t); } times.sort((a, b) => a - b); return +times[7].toFixed(1); })()`;
  result.redrawFitMs = await app.evaluate(redraw);
  const box = await app.evaluate(`(() => { const r = document.getElementById('brainGraph').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
  for (let i = 0; i < 8; i++) await app.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: box.x, y: box.y, deltaX: 0, deltaY: -240 });
  await app.sleep(800);
  result.redrawZoomedMs = await app.evaluate(redraw);
  await app.evaluate(`(() => { window.__frames = []; let last = performance.now(); const f = t => { window.__frames.push(t - last); last = t; if (window.__frames.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); })()`);
  for (let i = 0; i < 120; i++) await app.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x - box.w / 3 + (i % 60) * box.w / 90, y: box.y - box.h / 4 + Math.floor(i / 60) * box.h / 3 });
  await app.sleep(300);
  result.hoverFrames = await app.evaluate(`(() => { const f = window.__frames.slice(2).sort((a, b) => a - b); return { p50: +f[Math.floor(f.length / 2)].toFixed(1), p95: +f[Math.floor(f.length * .95)].toFixed(1), worst: +f.at(-1).toFixed(1) }; })()`);
  start = Date.now();
  await app.evaluate(`document.getElementById('brainTreeModeButton').click()`);
  await app.waitFor(`document.querySelectorAll('#brainTree .brain-tree-node, #brainTree [data-section-id]').length > 0`, { timeout: 120000, what: "the tree" });
  await app.sleep(300);
  result.openTreeMs = Date.now() - start;
  result.treeDomNodes = await app.evaluate(`document.getElementById('brainTree').getElementsByTagName('*').length`);
  console.log(JSON.stringify(result, null, 2));
} finally { await app.stop({ force: true }); }
