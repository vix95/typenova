// End-to-end harness: starts the real TypeNova program (the Rust host, the real file system scope, real shells) and drives its window through the
// WebView2 debugging port. It needs the isolated build made by `npm run e2e:build` (another identifier, so it never touches a running TypeNova).
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const EXE = path.join(ROOT, "src-tauri", "target-e2e", "debug", "typenova.exe");
/** The identifier of the isolated build: its settings and WebView data live in folders of this name only. */
const IDENTIFIER = "pl.itvix.typenova.e2e";
export const WORK = path.join(ROOT, ".e2e-work");
/** The windows stay beside the screens and never take the focus from the person at the computer; `E2E_VISIBLE=1` shows them. */
const BACKGROUND = !process.env.E2E_VISIBLE;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export const exeExists = () => fs.existsSync(EXE);
/** Answers a test prepares for the next file dialogs of the program (a debug build reads them; see `test_dialog_answer`). */
export const DIALOG_ANSWERS = path.join(WORK, "dialog-answers.txt");
export function answerFileDialog(kind, answer) { fs.appendFileSync(DIALOG_ANSWERS, `${kind}\t${answer}\n`); }

/** A program ended by force can leave a WebView process behind that holds the profile. Only those of the isolated profile (by the path of it in their command line) and a left program of the isolated build (by its path) are ended. */
function endLeftWebViews() {
  if (process.platform !== "win32") return;
  const profile = ["", IDENTIFIER, "EBWebView"].join(path.sep);
  const script = `Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${profile}') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Get-CimInstance Win32_Process -Filter "Name='typenova.exe'" | Where-Object { $_.ExecutablePath -eq '${EXE}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  try { execSync(`powershell -NoProfile -EncodedCommand ${Buffer.from(script, "utf16le").toString("base64")}`, { stdio: "ignore" }); } catch { /* the next try tells */ }
}

/** The WebView of the previous run may still be letting go of its files. The retries of `rmSync` do not cover every refusal (EPERM comes at once), so it is asked again.
 * Another program (a virus scanner, the index of the system) can hold the folder itself for longer: an empty one is as good as none. */
function removeFolder(folder) {
  const deadline = Date.now() + 60000;
  const isEmpty = () => { try { return fs.readdirSync(folder).length === 0; } catch { return false; } };
  for (;;) {
    try { fs.rmSync(folder, { recursive: true, force: true }); return; }
    catch (error) { if (isEmpty()) return; if (Date.now() > deadline) throw error; endLeftWebViews(); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300); }
  }
}

/** Forgets what the isolated build stored (its WebView profile, its settings); never touches anything of the real application. */
export function resetAppData() {
  for (const base of [process.env.LOCALAPPDATA, process.env.APPDATA]) {
    if (!base) continue;
    const folder = path.join(base, IDENTIFIER);
    if (!folder.endsWith(".e2e")) throw new Error("refusing to delete " + folder);
    removeFolder(folder);
  }
}

/** Where the isolated build keeps the data of the person. */
export const appData = () => path.join(process.env.APPDATA ?? "", IDENTIFIER);

/** A fresh folder for a test's files (under .e2e-work, which is ignored by Git). */
export function workspace(name) {
  const folder = path.join(WORK, `${name}-${Date.now()}`);
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}

let nextPort = 9700 + Math.floor(Math.random() * 200);

async function readPort(file, timeout = 60000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try { const port = Number(fs.readFileSync(file, "utf8").split("\n")[0]); if (port > 0) return port; } catch { /* not written yet */ }
    await sleep(150);
  }
  throw new Error("the TypeNova window did not open its debugging port");
}

async function findTarget(port, timeout = 60000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = targets.find(target => target.type === "page" && /tauri\.localhost|localhost/.test(target.url));
      if (page) return page;
    } catch { /* not up yet */ }
    await sleep(300);
  }
  throw new Error("the TypeNova window did not appear on the debugging port");
}

/**
 * Starts the program with `args` (files or folders, like a double click) and returns a handle to its window.
 * `reset` forgets stored settings first; pass false to see what a second start restores.
 */
export async function startApp({ args = [], reset = true, projects = [], exe = EXE, viewMode = "split" } = {}) {
  if (reset) fs.writeFileSync(DIALOG_ANSWERS, "");
  if (!fs.existsSync(exe)) throw new Error(exe === EXE ? "the end-to-end build is missing: run `npm run e2e:build`" : `no program at ${exe}`);
  if (reset) resetAppData();
  // The isolated build opens its port by its configuration and writes the number into its profile: WebView2 ignores arguments from the environment in a program
  // that runs as an administrator (as on the machines of GitHub). An installed program is given one in the environment.
  const isolated = exe === EXE;
  let port = nextPort++;
  const portFile = path.join(process.env.LOCALAPPDATA ?? "", IDENTIFIER, "EBWebView", "DevToolsActivePort");
  if (isolated) fs.rmSync(portFile, { force: true });
  const child = spawn(exe, args, { env: { ...process.env, ...(isolated ? {} : { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` }), ...(BACKGROUND ? { TYPENOVA_E2E_BACKGROUND: "1" } : {}), ...(projects.length ? { TYPENOVA_E2E_FOLDERS: projects.join(path.delimiter) } : {}), TYPENOVA_E2E_DIALOGS: DIALOG_ANSWERS }, stdio: "ignore", detached: false });
  let target;
  try { if (isolated) port = await readPort(portFile); target = await findTarget(port); }
  catch (error) { try { execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: "ignore" }); } catch { /* gone */ } throw error; }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error("cannot connect to the window")); });
  let id = 0;
  const pending = new Map(), problems = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) { const { resolve, reject } = pending.get(message.id); pending.delete(message.id); message.error ? reject(new Error(message.error.message)) : resolve(message.result); }
    else if (message.method === "Runtime.exceptionThrown") problems.push("exception: " + (message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text));
    else if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") problems.push("console.error: " + message.params.args.map(arg => arg.value ?? arg.description).join(" "));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mine = ++id; pending.set(mine, { resolve, reject }); socket.send(JSON.stringify({ id: mine, method, params })); });
  await send("Runtime.enable"); await send("Page.enable");
  // A window without the focus of the system is a page without focus: typing and focus rules then differ from real use.
  if (BACKGROUND) await send("Emulation.setFocusEmulationEnabled", { enabled: true });

  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const app = {
    port, problems, evaluate, send, sleep,
    /** Waits until `expression` (run in the window) gives something truthy; returns it. */
    async waitFor(expression, { timeout = 20000, what = expression } = {}) {
      const deadline = Date.now() + timeout;
      let last;
      while (Date.now() < deadline) { try { last = await evaluate(expression); if (last) return last; } catch { /* the page is changing */ } await sleep(150); }
      throw new Error(`timed out waiting for: ${what}`);
    },
    click: selector => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) throw new Error('no element ' + ${JSON.stringify(selector)}); e.click(); return true; })()`),
    text: selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`),
    /** Presses a key with the real input pipeline (modifiers: 1 Alt, 2 Ctrl, 4 Meta, 8 Shift). */
    async key(key, code, vk, modifiers = 0) { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers }); await sleep(120); },
    type: text => send("Input.insertText", { text }),
    /** Calls a Tauri command of the Rust host. */
    // A rejected command is turned into an Error carrying its message (a rejected promise would reach us only as "Uncaught (in promise)").
    async invoke(command, args = {}) {
      const answer = await evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then(value => ({ ok: true, value }), error => ({ ok: false, error: String(error) }))`);
      if (!answer.ok) throw new Error(answer.error);
      return answer.value;
    },
    /** Boot finished: the interface is usable. */
    ready: () => app.waitFor(`document.body && !document.body.classList.contains('booting') && !!document.getElementById('layout')`, { timeout: 60000, what: "the interface to start" }),
    /**
     * Closes the program the way a user does (the window is asked to close, so that settings kept in the WebView are written to disk), and ends it by force only if it does not go.
     * A forced end loses what the WebView had not written yet, which is what a test of "after a restart" must not do.
     */
    /** Saves a picture of the window (for looking at the real result; the tests do not compare pictures). */
    async screenshot(file) { const { data } = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(file, Buffer.from(data, "base64")); },
    async stop({ force = false } = {}) {
      try { socket.close(); } catch { /* closed */ }
      const alive = () => { try { process.kill(child.pid, 0); return true; } catch { return false; } };
      if (!force) {
        try { execSync(`powershell -NoProfile -Command "(Get-Process -Id ${child.pid}).CloseMainWindow() | Out-Null"`, { stdio: "ignore" }); } catch { /* gone */ }
        for (let waited = 0; alive() && waited < 15000; waited += 250) await sleep(250);
      }
      if (alive()) { try { execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: "ignore" }); } catch { /* gone */ } }
      // The browser of the isolated profile may outlive a program that was killed; one started meanwhile would join it and never write its own port.
      if (force && isolated && process.platform === "win32") { try { execSync(`powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"name='msedgewebview2.exe'\\" | Where-Object { $_.CommandLine -like '*${IDENTIFIER}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"`, { stdio: "ignore" }); } catch { /* none left */ } }
      await sleep(500);
    },
  };
  // Project folders: granted by the host (see grant_e2e_folders) and remembered like the folders of a previous session; the page is loaded again so that its restore sees them.
  // The tests read the source and the preview together, so they start in the split mode; a test of another mode (or a profile that has chosen one) asks for its own.
  await app.waitFor(`document.readyState === 'complete' && !!window.__TAURI_INTERNALS__`, { timeout: 60000, what: "the first load" });
  const modeSet = await evaluate(`!localStorage.getItem('typenova.viewMode') && (localStorage.setItem('typenova.viewMode', ${JSON.stringify(viewMode)}), true)`);
  if (projects.length || modeSet) {
    // The program hands the files it was started with to the page once: they must be open (and so in the stored session) before the page is loaded again.
    const files = args.filter(arg => fs.existsSync(arg) && fs.statSync(arg).isFile()).map(arg => path.basename(arg));
    for (const name of files) await app.waitFor(`(localStorage.getItem('typenova.openSession.v1') ?? '').includes(${JSON.stringify(name)})`, { what: `${name} opened at the start` });
    if (projects.length) await evaluate(`localStorage.setItem('typenova.projectRoots', ${JSON.stringify(JSON.stringify(projects))})`);
    await send("Page.reload");
    await sleep(1500);
  }
  return app;
}

/** Files for a test: `files` maps relative paths to text. */
export function writeFiles(folder, files) {
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(folder, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  return folder;
}

export const readText = file => fs.readFileSync(file, "utf8");
export const tempOutside = () => fs.mkdtempSync(path.join(os.tmpdir(), "typenova-e2e-outside-"));
