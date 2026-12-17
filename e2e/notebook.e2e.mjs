// A Jupyter notebook opens as cells and runs: outputs come under the cells and are saved into the .ipynb, the source can be
// shown and edited, a new cell runs with Shift+Enter, a long cell can be interrupted and the kernel started again.
// It needs a Python on the computer (E2E_NB_VENV: an environment with IPython and matplotlib, linked as the .venv of the project).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { clickTreeFile } from "./helpers.mjs";

const hasPython = (() => { try { execSync(process.platform === "win32" ? "py -0p" : "python3 --version", { stdio: "ignore" }); return true; } catch { return !!process.env.E2E_NB_VENV; } })();
const skip = (!exeExists() && "the end-to-end build is missing (npm run e2e:build)") || (!hasPython && "no Python on this computer");
const shots = process.env.E2E_SHOTS;
const notebook = { cells: [
  { cell_type: "markdown", metadata: {}, source: ["# Report\n", "Some **bold** words."] },
  { cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: ["x = 21\n", "print('hello')\n", "x * 2"] },
  { cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: ["1/0"] },
], metadata: { kernelspec: { name: "python3" } }, nbformat: 4, nbformat_minor: 5 };
const cells = `[...document.querySelectorAll('.notebook-view .nb-cell')].map(c => ({ kind: c.classList.contains('nb-markdown') ? 'md' : 'code', count: c.querySelector('.nb-count')?.textContent ?? null, out: c.querySelector('.nb-outputs:not([hidden])')?.innerText ?? '', page: c.querySelector('.nb-page h1')?.textContent ?? null }))`;
const ready = `/Ready|Gotowe/.test(document.querySelector('.nb-status')?.textContent ?? '')`;
const button = name => `[...document.querySelectorAll('.nb-toolbar button')].find(b => b.getAttribute('aria-label') === ${JSON.stringify(name)} || b.textContent.trim() === ${JSON.stringify(name)})`;

test("a notebook opens as cells, runs, keeps its outputs in the file and can be edited as source", { skip, timeout: 240000 }, async () => {
  const folder = writeFiles(workspace("notebook"), { "report.ipynb": JSON.stringify(notebook, null, 1) });
  if (process.env.E2E_NB_VENV) execSync(`cmd /c mklink /J "${path.join(folder, ".venv")}" "${process.env.E2E_NB_VENV}"`);
  const file = path.join(folder, "report.ipynb");
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await clickTreeFile(app, "report.ipynb");
    await app.waitFor(`document.querySelectorAll('.notebook-view .nb-cell').length === 3`, { what: "the cells", timeout: 20000 });
    let now = await app.evaluate(cells);
    assert.deepEqual(now.map(cell => cell.kind), ["md", "code", "code"]);
    assert.equal(now[0].page, "Report", "a text cell is read as a page");
    assert.equal(await app.evaluate(`document.getElementById('modeWrite').getAttribute('aria-pressed')`), "true", "a notebook opens as a notebook");
    await app.waitFor(`!/Looking|Szukam/.test(document.querySelector('.nb-python').textContent)`, { what: "a Python", timeout: 30000 });

    await app.evaluate(`${button("Run all")}.click()`);
    await app.waitFor(`${ready} && ${cells}[2].out.includes('ZeroDivisionError')`, { what: "the outputs", timeout: 90000 });
    now = await app.evaluate(cells);
    assert.equal(now[1].out.replace(/\s+/g, " ").trim(), "hello 42", "printed text and the value of the last line");
    assert.deepEqual([now[1].count, now[2].count], ["[1]", "[2]"]);
    if (shots) await app.screenshot(path.join(shots, "notebook-run.png"));

    // Saved: the outputs and the numbers are in the file, in the format of Jupyter.
    await app.key("s", "KeyS", 83, 2);
    await app.waitFor(`!document.querySelector('.editor-tab.active').classList.contains('dirty')`, { what: "the save" });
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(saved.cells[1].execution_count, 1);
    assert.deepEqual(saved.cells[1].outputs.map(output => output.output_type), ["stream", "execute_result"]);
    assert.deepEqual(saved.cells[1].outputs[1].data["text/plain"], ["42"]);
    assert.equal(saved.cells[2].outputs[0].output_type, "error");
    assert.deepEqual(saved.cells[0].source, ["# Report\n", "Some **bold** words."], "the text stays as it was");

    // The source of the file, edited there, and the notebook again.
    await app.evaluate(`document.getElementById('modeSource').click()`);
    await app.waitFor(`!document.querySelector('.notebook-view') && document.querySelector('.cm-content')?.innerText.includes('"cells"')`, { what: "the source" });
    // Typed over the whole source, as a person would replace it.
    const edited = fs.readFileSync(file, "utf8").replace("# Report", "# Summary");
    await app.evaluate(`document.querySelector('.editor .cm-content').focus()`);
    await app.key("a", "KeyA", 65, 2);
    await app.type(edited);
    await app.evaluate(`document.getElementById('modeWrite').click()`);
    await app.waitFor(`${cells}[0].page === 'Summary'`, { what: "the notebook from the edited source" });

    // A new cell, typed and run with Shift+Enter; the variables of earlier cells are there.
    await app.evaluate(`[...document.querySelectorAll('.nb-add button')].find(b => /Code|Kod/.test(b.textContent)).click()`);
    await app.waitFor(`document.activeElement?.closest('.nb-cell') === [...document.querySelectorAll('.nb-cell')].at(-1)`, { what: "the new cell in focus" });
    await app.type("x + 1");
    await app.key("Enter", "Enter", 13, 8);
    await app.waitFor(`${cells}[3]?.out.trim() === '22'`, { what: "the new cell's output", timeout: 30000 });
    assert.equal((await app.evaluate(cells)).length, 5, "Shift+Enter on the last cell adds an empty one below");

    // A long cell is interrupted; after a restart the variables are gone.
    await app.evaluate(`(() => { const last = [...document.querySelectorAll('.nb-cell')].at(-1); last.querySelector('.cm-content').focus(); })()`);
    await app.type("import time\nfor i in range(300):\n    time.sleep(0.1)");
    await app.key("Enter", "Enter", 13, 2);
    await app.waitFor(`document.querySelector('.nb-cell.is-running')`, { what: "the running cell", timeout: 20000 });
    await app.sleep(800);
    await app.evaluate(`${button("Interrupt the running cell")}.click()`);
    await app.waitFor(`${ready} && ${cells}[4].out.includes('KeyboardInterrupt')`, { what: "the interrupt", timeout: 20000 });
    await app.evaluate(`${button("Restart the kernel (the variables are lost)")}.click()`);
    await app.waitFor(`!${ready}`, { what: "the old kernel gone" });
    await app.waitFor(ready, { what: "the kernel again", timeout: 60000 });
    await app.evaluate(`[...document.querySelectorAll('.nb-cell')][3].querySelector('.nb-run').click()`);
    await app.waitFor(`${cells}[3].out.includes('NameError')`, { what: "x is gone", timeout: 30000 });
    assert.equal((await app.evaluate(cells))[3].count, "[1]", "the numbers start again");
  } finally { await app.stop({ force: true }); }
});

// Downloads ipykernel and matplotlib from PyPI: run with E2E_NETWORK=1.
test("an environment .venv is made from the menu of the notebook, with Jupyter in it", { skip: skip || (!process.env.E2E_NETWORK && "set E2E_NETWORK=1 to download packages"), timeout: 600000 }, async () => {
  const folder = writeFiles(workspace("notebook-venv"), { "plot.ipynb": JSON.stringify({ cells: [{ cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: ["import matplotlib.pyplot as plt\n", "%matplotlib inline\n", "plt.plot([1, 2])\n", "plt.show()"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 }) });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await clickTreeFile(app, "plot.ipynb");
    await app.waitFor(`!/Looking|Szukam/.test(document.querySelector('.nb-python')?.textContent ?? 'Looking')`, { what: "a Python", timeout: 30000 });
    await app.evaluate(`document.querySelector('.nb-python').click()`);
    await app.waitFor(`[...document.querySelectorAll('.pop-menu button')].some(b => /Create an environment/.test(b.textContent))`, { what: "the menu" });
    await app.evaluate(`[...document.querySelectorAll('.pop-menu button')].find(b => /Create an environment/.test(b.textContent)).click()`);
    await app.waitFor(`!!document.querySelector('.nb-work-dialog[open]')`, { what: "the progress" });
    await app.waitFor(`!document.querySelector('.nb-work-dialog .primary').disabled`, { what: "the end of the work", timeout: 540000 });
    const log = await app.text(".nb-work-log");
    assert.match(log, /Done\./, log.slice(-600));
    if (shots) await app.screenshot(path.join(shots, "notebook-venv.png"));
    await app.evaluate(`document.querySelector('.nb-work-dialog .primary').click()`);
    await app.waitFor(`/\\.venv/.test(document.querySelector('.nb-python').textContent)`, { what: "the new environment chosen" });
    assert.ok(fs.existsSync(path.join(folder, ".venv")), "the environment is in the folder of the notebook");
    await app.evaluate(`${button("Run all")}.click()`);
    await app.waitFor(`document.querySelector('.nb-cell .nb-count')?.textContent === '[1]' && ${ready}`, { what: "the cell to run", timeout: 120000 });
    assert.ok(await app.evaluate(`!!document.querySelector('.nb-image img')`), `a figure under the cell (${await app.text(".nb-outputs")})`);
    assert.doesNotMatch(await app.text(".nb-status"), /without Jupyter/, "Jupyter is there: % commands work");
  } finally { await app.stop({ force: true }); }
});

// Downloads the official Python (about 15 MB): run with E2E_NETWORK=1.
test("Python is downloaded from the menu of the notebook and runs its cells", { skip: (!exeExists() && "the end-to-end build is missing (npm run e2e:build)") || (!process.env.E2E_NETWORK && "set E2E_NETWORK=1 to download Python"), timeout: 600000 }, async () => {
  const folder = writeFiles(workspace("notebook-python"), { "hello.ipynb": JSON.stringify({ cells: [{ cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: ["import sys\n", "sys.version.split()[0]"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 }) });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await clickTreeFile(app, "hello.ipynb");
    await app.waitFor(`!/Looking|Szukam/.test(document.querySelector('.nb-python')?.textContent ?? 'Looking')`, { what: "the list of Pythons", timeout: 30000 });
    await app.evaluate(`document.querySelector('.nb-python').click()`);
    await app.waitFor(`[...document.querySelectorAll('.pop-menu button')].some(b => /Download Python/.test(b.textContent))`, { what: "the item to download Python" });
    await app.evaluate(`[...document.querySelectorAll('.pop-menu button')].find(b => /Download Python/.test(b.textContent)).click()`);
    await app.waitFor(`!document.querySelector('.nb-work-dialog .primary')?.disabled`, { what: "the end of the download", timeout: 540000 });
    assert.match(await app.text(".nb-work-log"), /Done\./, await app.text(".nb-work-log"));
    await app.evaluate(`document.querySelector('.nb-work-dialog .primary').click()`);
    // The downloaded one is chosen from the menu, and the cell runs with it.
    await app.evaluate(`document.querySelector('.nb-python').click()`);
    await app.waitFor(`[...document.querySelectorAll('.pop-menu button')].some(b => /downloaded by TypeNova/.test(b.textContent))`, { what: "the downloaded Python in the menu" });
    await app.evaluate(`[...document.querySelectorAll('.pop-menu button')].find(b => /downloaded by TypeNova/.test(b.textContent)).click()`);
    await app.evaluate(`${button("Run all")}.click()`);
    await app.waitFor(`${ready} && /3\\.12\\.10/.test(document.querySelector('.nb-outputs')?.innerText ?? '')`, { what: "the cell run by the downloaded Python", timeout: 120000 });
  } finally { await app.stop({ force: true }); }
});

test("the wheel over the code of a cell scrolls the notebook", { skip: !exeExists() && "the end-to-end build is missing (npm run e2e:build)" }, async () => {
  const many = Array.from({ length: 30 }, (_, index) => ({ cell_type: "code", metadata: {}, execution_count: null, outputs: [], source: [`value_${index} = ${index}\n`, "for i in range(3):\n", "    print(i)\n", "\n", `value_${index}`] }));
  const folder = writeFiles(workspace("notebook-scroll"), { "long.ipynb": JSON.stringify({ cells: many, metadata: {}, nbformat: 4, nbformat_minor: 5 }) });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await clickTreeFile(app, "long.ipynb");
    await app.waitFor(`document.querySelectorAll('.notebook-view .nb-cell').length === 30`, { what: "the cells" });
    const at = await app.evaluate(`(() => { const b = document.querySelectorAll('.nb-editor .cm-content')[1].getBoundingClientRect(); return { x: b.left + 80, y: b.top + 20 }; })()`);
    await app.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (let i = 0; i < 4; i++) await app.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: 200 });
    await app.waitFor(`document.querySelector('.nb-scroll').scrollTop > 300`, { what: "the notebook scrolled under the wheel" });
  } finally { await app.stop({ force: true }); }
});
