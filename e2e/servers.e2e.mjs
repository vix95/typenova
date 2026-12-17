// The servers page against a small FTP server of the test: connecting, folders on both sides, sending and fetching files and folders,
// renaming, a new folder, removing, a file of the server edited and sent back on save, and a saved server whose password is not written out.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { appData, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { startFtpServer } from "./ftp-server.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const rows = side => `[...document.querySelectorAll('.server-pane[data-side="${side}"] .server-row')].map(row => row.dataset.name)`;
const has = (side, name) => `${rows(side)}.includes(${JSON.stringify(name)})`;
const row = (side, name) => `document.querySelector('.server-pane[data-side="${side}"] .server-row[data-name=${JSON.stringify(name)}]')`;
const pick = (side, name) => `(() => { const row = ${row(side, name)}; row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return true; })()`;

test("files go to a server and back, folders with them, and a file of the server is edited in place", { skip }, async () => {
  const root = workspace("ftp-root"), folder = workspace("ftp-local");
  const big = Buffer.alloc(3 * 1024 * 1024, 7);
  writeFiles(root, { "index.html": "<h1>Hi</h1>\n", "site/a.txt": "first line\n" });
  fs.writeFileSync(path.join(root, "big.bin"), big);
  writeFiles(folder, { "local.md": "# Local\n", "docs/b.md": "# B\n", "docs/deep/c.md": "# C\n" });
  const server = await startFtpServer({ root });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.click("#sidebarServersTab");
    await app.waitFor(`${has("local", "local.md")}`, { what: "the open folder on the left" });
    // Without a connection the side of the server and Send cannot be used.
    assert.deepEqual(await app.evaluate(`[document.querySelector('.server-fetch').disabled, document.querySelector('.server-send').disabled, document.querySelector('.server-pane[data-side="remote"] .server-path').disabled, document.querySelector('.server-pane[data-side="remote"] .server-refresh').disabled]`), [true, true, true, true]);
    // A server that does not offer TLS is not used when encryption is required: nothing is sent unencrypted.
    await app.evaluate(`(() => { const set = (selector, value) => { const box = document.querySelector(selector); box.value = value; box.dispatchEvent(new Event('input', { bubbles: true })); }; const boxes = document.querySelectorAll('.server-quick input'); set('.server-quick input:nth-child(1)', '127.0.0.1'); boxes[1].value = 'tester'; boxes[2].value = 'secret'; boxes[3].value = '${server.port}'; return true; })()`);
    await app.evaluate(`document.querySelector('.server-connect').click()`);
    await app.waitFor(`document.querySelector('.server-pane[data-side="remote"] .server-note')?.classList.contains('is-error')`, { what: "the refusal of a plain server" });
    assert.ok(!server.commands.includes("PASS ***"), "no password went to a server without TLS");
    await app.evaluate(`(() => { const select = document.querySelector('.server-quick select'); select.value = 'none'; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await app.evaluate(`document.querySelector('.server-connect').click()`);
    await app.waitFor(`${has("remote", "index.html")} && ${has("remote", "site")} && ${has("remote", "big.bin")}`, { what: "the folder of the server" });
    assert.match(await app.evaluate(`document.querySelector('.server-status').textContent`), /127\.0\.0\.1/);
    assert.equal(await app.evaluate(`document.querySelector('.server-fetch').disabled`), false, "usable once connected");
    assert.deepEqual(await app.evaluate(rows("remote")), ["site", "big.bin", "index.html"], "folders first");
    // Into a folder and back.
    await app.evaluate(`${row("remote", "site")}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await app.waitFor(`${has("remote", "a.txt")} && document.querySelector('.server-pane[data-side="remote"] .server-path').value === '/site'`, { what: "the folder site" });
    // The first row of a folder that has one above is "..": opened, it goes up.
    assert.equal(await app.evaluate(`${rows("remote")}[0]`), "..");
    await app.evaluate(`${row("remote", "..")}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await app.waitFor(`${has("remote", "index.html")} && !${has("remote", "..")}`, { what: "back at the root" });

    // Sending a file and a folder with all it holds.
    await app.evaluate(pick("local", "local.md"));
    await app.evaluate(`document.querySelector('.server-send').click()`);
    await app.waitFor(`${has("remote", "local.md")}`, { what: "the sent file on the server", timeout: 30000 });
    assert.equal(fs.readFileSync(path.join(root, "local.md"), "utf8"), "# Local\n");
    await app.evaluate(pick("local", "docs"));
    await app.evaluate(`document.querySelector('.server-send').click()`);
    await app.waitFor(`${has("remote", "docs")} && [...document.querySelectorAll('.server-job')].every(job => job.dataset.state === 'done')`, { what: "the folder sent", timeout: 30000 });
    assert.equal(fs.readFileSync(path.join(root, "docs", "deep", "c.md"), "utf8"), "# C\n");

    // Fetching a large file: its progress ends at 100.
    await app.evaluate(pick("remote", "big.bin"));
    await app.evaluate(`document.querySelector('.server-fetch').click()`);
    await app.waitFor(`${has("local", "big.bin")} && [...document.querySelectorAll('.server-job')].every(job => job.dataset.state === 'done')`, { what: "the fetched file", timeout: 60000 });
    assert.ok(fs.readFileSync(path.join(folder, "big.bin")).equals(big), "the same bytes");
    assert.equal(await app.evaluate(`document.querySelector('.server-job:last-child .server-job-bar').getAttribute('aria-valuenow')`), "100");
    if (shots) await app.screenshot(path.join(shots, "servers.png"));
    // In Polish every label of the page is Polish, and the light look keeps it readable.
    await app.evaluate(`(() => { const s = document.getElementById('languageSelect'); s.value = 'pl'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await app.waitFor(`document.querySelector('.server-send')?.textContent.includes('Wyślij')`, { what: "the page in Polish" });
    const polish = await app.evaluate(`[document.querySelector('.server-fetch').textContent, document.querySelector('.server-pane[data-side="remote"] .server-list').getAttribute('aria-label'), document.querySelector('.server-up').getAttribute('aria-label'), document.querySelector('.server-up').dataset.tooltip, document.querySelector('.server-transfers .mode-switch').innerText, document.querySelector('.server-job .server-job-state').textContent, document.querySelector('.server-connect').textContent]`);
    assert.deepEqual(polish.slice(0, 4), ["Pobierz", "Serwer", "Folder wyżej (Backspace)", "Folder wyżej (Backspace)"]);
    assert.match(polish[4], /Kolejka[\s\S]*Dziennik/);
    assert.match(polish[5], /gotowe/);
    assert.equal(polish[6], "Rozłącz");
    await app.evaluate(`document.documentElement.dataset.theme = 'light'`);
    if (shots) await app.screenshot(path.join(shots, "servers-light-pl.png"));
    await app.evaluate(`document.documentElement.dataset.theme = 'dark'; (() => { const s = document.getElementById('languageSelect'); s.value = 'en'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await app.waitFor(`document.querySelector('.server-send')?.textContent.includes('Send')`, { what: "the page in English again" });

    // A file already there: the question comes, and skipping sends nothing.
    const stores = server.commands.filter(command => command.startsWith("STOR")).length;
    await app.evaluate(pick("local", "local.md"));
    await app.evaluate(`document.querySelector('.server-send').click()`);
    await app.waitFor(`document.querySelector('dialog.server-exists-dialog[open]')`, { what: "the question about a file already there" });
    if (shots) await app.screenshot(path.join(shots, "servers-exists.png"));
    await app.evaluate(`[...document.querySelectorAll('dialog.server-exists-dialog button')].find(button => /Skip|Pomiń/.test(button.textContent)).click()`);
    await app.sleep(800);
    assert.equal(server.commands.filter(command => command.startsWith("STOR")).length, stores, "nothing was sent again");

    // Renaming with F2, a new folder, and removing a folder with what it holds.
    await app.evaluate(pick("remote", "index.html"));
    await app.evaluate(`document.querySelector('.server-pane[data-side="remote"] .server-list').focus()`);
    await app.key("F2", "F2", 113);
    await app.waitFor(`document.querySelector('dialog.name-dialog[open] input')`, { what: "the name dialog" });
    await app.evaluate(`(() => { const box = document.querySelector('dialog.name-dialog[open] input'); box.value = 'home.html'; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await app.key("Enter", "Enter", 13);
    await app.waitFor(`${has("remote", "home.html")} && !${has("remote", "index.html")}`, { what: "the renamed file" });
    assert.ok(fs.existsSync(path.join(root, "home.html")));
    await app.evaluate(`document.querySelectorAll('.server-pane[data-side="remote"] .server-pane-bar .icon-button')[2].click()`);
    await app.waitFor(`document.querySelector('dialog.name-dialog[open] input')`, { what: "the new folder dialog" });
    await app.evaluate(`(() => { const box = document.querySelector('dialog.name-dialog[open] input'); box.value = 'made'; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await app.key("Enter", "Enter", 13);
    await app.waitFor(`${has("remote", "made")}`, { what: "the new folder" });
    await app.evaluate(pick("remote", "docs"));
    await app.evaluate(`document.querySelector('.server-pane[data-side="remote"] .server-list').focus()`);
    await app.key("Delete", "Delete", 46);
    await app.waitFor(`document.getElementById('appPromptDialog')?.open`, { what: "the question before removing" });
    await app.evaluate(`document.getElementById('appPromptConfirm').click()`);
    await app.waitFor(`!${has("remote", "docs")}`, { what: "the folder removed" });
    assert.ok(!fs.existsSync(path.join(root, "docs")), "the folder is gone with what it held");

    // A file of the server opened in the editor: a save sends it back.
    await app.evaluate(`${row("remote", "site")}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await app.waitFor(`${has("remote", "a.txt")}`, { what: "the folder site again" });
    await app.evaluate(`${row("remote", "a.txt")}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 300 }))`);
    await app.evaluate(`[...document.querySelectorAll('.context-menu button')].find(button => /Open in the editor|Otwórz w edytorze/.test(button.textContent)).click()`);
    await app.waitFor(`document.querySelector('.cm-content')?.innerText.includes('first line') && !document.getElementById('serversPage').checkVisibility?.()`, { what: "the server file in the editor", timeout: 30000 });
    await app.evaluate(`document.querySelector('.cm-content').focus()`);
    await app.key("End", "End", 35, 2);
    await app.type("second line\n");
    await app.key("s", "KeyS", 83, 2);
    for (let i = 0; i < 80 && !fs.readFileSync(path.join(root, "site", "a.txt"), "utf8").includes("second line"); i++) await app.sleep(250);
    assert.match(fs.readFileSync(path.join(root, "site", "a.txt"), "utf8"), /first line\s*second line/);

    // A saved server: its password is sealed, not in the stored list.
    await app.click("#sidebarServersTab");
    await app.waitFor(`document.getElementById('serversPage').checkVisibility?.() !== false && document.querySelector('.server-saved')`, { what: "the servers page again" });
    await app.evaluate(`document.querySelector('.server-saved').click()`);
    await app.waitFor(`document.querySelector('dialog.server-sites-dialog[open]')`, { what: "the saved servers" });
    await app.evaluate(`(() => { const form = document.querySelector('.server-site-form'); const inputs = form.querySelectorAll('input'); const set = (box, value) => { box.value = value; box.dispatchEvent(new Event('input', { bubbles: true })); }; set(inputs[0], 'Test server'); set(inputs[1], '127.0.0.1'); set(inputs[2], '${server.port}'); set(inputs[3], 'tester'); set(inputs[4], 'secret'); const select = form.querySelector('select'); select.value = 'none'; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    if (shots) await app.screenshot(path.join(shots, "servers-sites.png"));
    await app.evaluate(`document.querySelector('.server-site-connect').click()`);
    await app.waitFor(`document.querySelector('.server-status')?.textContent.includes('Test server') && ${has("remote", "home.html")}`, { what: "connected to the saved server", timeout: 30000 });
    const stored = fs.readFileSync(path.join(appData(), "workspace", "servers.json"), "utf8");
    assert.match(stored, /Test server/);
    assert.doesNotMatch(stored, /secret/, "the password is not in the list");
    // Disconnecting clears the server side.
    await app.evaluate(`document.querySelector('.server-connect').click()`);
    await app.waitFor(`!document.querySelector('.server-pane[data-side="remote"] .server-row')`, { what: "disconnected" });
    assert.ok(server.commands.includes("QUIT"));
  } catch (error) {
    console.log("LOG:", await app.evaluate(`document.querySelector('.server-log')?.innerText`).catch(() => ""));
    console.log("JOBS:", await app.evaluate(`[...document.querySelectorAll('.server-job')].map(job => job.dataset.state + ' ' + job.innerText.replace(/\\s+/g, ' ')).join('\\n')`).catch(() => ""));
    console.log("COMMANDS:", server.commands.slice(-30).join(" | "));
    console.log("PROBLEMS:", JSON.stringify(app.problems));
    throw error;
  } finally { await app.stop(); await server.stop(); }
});

test("an encrypted server with a certificate it signed itself is used only after the person agrees, and files go over TLS", { skip }, async () => {
  const root = workspace("ftps-root"), folder = workspace("ftps-local"), keys = workspace("ftps-keys");
  writeFiles(root, { "hello.txt": "over TLS\n" });
  writeFiles(folder, { "up.md": "# Up\n" });
  const key = path.join(keys, "key.pem"), cert = path.join(keys, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { stdio: "ignore" });
  const server = await startFtpServer({ root, tlsFiles: { key, cert } });
  const app = await startApp({ projects: [folder] });
  try {
    await app.ready();
    await app.click("#sidebarServersTab");
    await app.waitFor(`${has("local", "up.md")}`, { what: "the open folder" });
    await app.evaluate(`(() => { const boxes = document.querySelectorAll('.server-quick input'); boxes[0].value = '127.0.0.1'; boxes[1].value = 'tester'; boxes[2].value = 'secret'; boxes[3].value = '${server.port}'; const select = document.querySelector('.server-quick select'); select.value = 'explicit'; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await app.evaluate(`document.querySelector('.server-connect').click()`);
    await app.waitFor(`document.getElementById('appPromptDialog')?.open && /certyfikat|certificate/i.test(document.getElementById('appPromptMessage').textContent)`, { what: "the question about the certificate", timeout: 30000 });
    assert.ok(!server.commands.includes("PASS ***"), "no password before the person agreed");
    if (shots) await app.screenshot(path.join(shots, "servers-certificate.png"));
    await app.evaluate(`document.getElementById('appPromptConfirm').click()`);
    await app.waitFor(`${has("remote", "hello.txt")}`, { what: "the encrypted server", timeout: 30000 });
    assert.doesNotMatch(await app.evaluate(`document.querySelector('.server-status').textContent`), /not encrypted|bez szyfrowania/);
    assert.equal(await app.evaluate(`document.querySelector('.server-status').dataset.secure`), "true");
    assert.ok(server.commands.includes("TLS") && server.commands.includes("PROT P"), "the commands and the data are encrypted");
    await app.evaluate(pick("local", "up.md"));
    await app.evaluate(`document.querySelector('.server-send').click()`);
    await app.waitFor(`${has("remote", "up.md")}`, { what: "the file sent over TLS", timeout: 30000 });
    assert.equal(fs.readFileSync(path.join(root, "up.md"), "utf8"), "# Up\n");
    await app.evaluate(pick("remote", "hello.txt"));
    await app.evaluate(`document.querySelector('.server-fetch').click()`);
    await app.waitFor(`${has("local", "hello.txt")}`, { what: "the file fetched over TLS", timeout: 30000 });
    assert.equal(fs.readFileSync(path.join(folder, "hello.txt"), "utf8"), "over TLS\n");
  } catch (error) {
    console.log("LOG2:", await app.evaluate(`document.querySelector('.server-log')?.innerText`).catch(() => ""));
    console.log("NOTE2:", await app.evaluate(`document.querySelector('.server-pane[data-side="remote"] .server-note')?.textContent`).catch(() => ""));
    console.log("COMMANDS2:", server.commands.join(" | "));
    throw error;
  } finally { await app.stop(); await server.stop(); }
});
