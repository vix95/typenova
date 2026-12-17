// A folder of this computer shared over FTP: started from the servers page, reached by the page's own client (as another computer would),
// refusing a wrong password and every path out of the folder, reading only unless writing is allowed, and stopped again.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const shots = process.env.E2E_SHOTS;
const PASSWORD = "share-pass-123";

/** A conversation with the server over a plain socket: each `say` returns the next reply. */
async function talk(port) {
  const socket = net.connect(port, "127.0.0.1");
  socket.setEncoding("utf8");
  let buffer = "";
  const waiting = [];
  socket.on("data", chunk => { buffer += chunk; let end; while ((end = buffer.indexOf("\r\n")) >= 0) { const line = buffer.slice(0, end); buffer = buffer.slice(end + 2); if (/^\d{3} /.test(line)) waiting.shift()?.(line); } });
  const next = () => new Promise(resolve => waiting.push(resolve));
  const greeting = await next();
  return { greeting, say: text => { const reply = next(); socket.write(`${text}\r\n`); return reply; }, close: () => socket.destroy() };
}

test("a folder is shared in the network, reached by the client, and kept inside its walls", { skip }, async () => {
  const shared = writeFiles(workspace("host-share"), { "hello.txt": "from the host\n", "docs/a.md": "# A\n" });
  const outside = path.join(path.dirname(shared), "outside-secret.txt");
  fs.writeFileSync(outside, "never served\n");
  const app = await startApp({ projects: [shared] });
  try {
    await app.ready();
    await app.click("#sidebarServersTab");
    await app.waitFor(`document.querySelector('.server-host')`, { what: "the share button" });
    await app.evaluate(`document.querySelector('.server-host').click()`);
    await app.waitFor(`document.querySelector('dialog.server-host-dialog[open] input')`, { what: "the share window" });
    await app.evaluate(`(() => { const inputs = [...document.querySelectorAll('dialog.server-host-dialog input')]; const [user, password, port] = inputs.filter(i => i.type !== 'checkbox'); user.value = 'friend'; password.value = '${PASSWORD}'; port.value = String(30000 + Math.floor(Math.random() * 20000)); return true; })()`);
    if (shots) await app.screenshot(path.join(shots, "host-setup.png"));
    await app.evaluate(`document.querySelector('.server-host-start').click()`);
    await app.waitFor(`document.querySelector('dialog.server-host-dialog[open] .server-host-addresses code')`, { what: "the addresses", timeout: 20000 });
    const addresses = await app.evaluate(`[...document.querySelectorAll('.server-host-addresses code')].map(code => code.textContent)`);
    const port = Number(addresses.at(-1).split(":").pop());
    assert.ok(port > 0, "a port is open");
    assert.ok(addresses.some(address => !address.includes("127.0.0.1")) || addresses.length === 1, "the address in the network is shown");
    if (shots) await app.screenshot(path.join(shots, "host-running.png"));

    // A wrong password is refused, and nothing is listed without signing in.
    let ftp = await talk(port);
    assert.match(ftp.greeting, /^220/);
    assert.match(await ftp.say("LIST"), /^530/);
    await ftp.say("USER friend");
    assert.match(await ftp.say("PASS wrong-one"), /^530/);
    ftp.close();

    // Signed in: no path leads out of the folder, and reading only refuses writing.
    ftp = await talk(port);
    await ftp.say("USER friend");
    assert.match(await ftp.say(`PASS ${PASSWORD}`), /^230/);
    assert.match(await ftp.say("CWD ../.."), /^250/);
    assert.match(await ftp.say("PWD"), /"\/"/, "climbing stops at the shared folder");
    assert.match(await ftp.say("SIZE ../outside-secret.txt"), /^550/, "a file next to the folder is not reachable");
    assert.match(await ftp.say("SIZE hello.txt"), /^213 14/);
    assert.match(await ftp.say("MKD made"), /^550/, "reading only");
    assert.match(await ftp.say("DELE hello.txt"), /^550/);
    ftp.close();
    assert.ok(fs.existsSync(path.join(shared, "hello.txt")));

    // The page's own client connects to the shared folder as another computer would, and fetches a file.
    await app.evaluate(`document.querySelector('dialog.server-host-dialog').close()`);
    await app.evaluate(`(() => { const boxes = document.querySelectorAll('.server-quick input'); boxes[0].value = '127.0.0.1'; boxes[1].value = 'friend'; boxes[2].value = '${PASSWORD}'; boxes[3].value = '${port}'; const select = document.querySelector('.server-quick select'); select.value = 'none'; select.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await app.evaluate(`document.querySelector('.server-connect').click()`);
    await app.waitFor(`[...document.querySelectorAll('.server-pane[data-side="remote"] .server-row')].some(row => row.dataset.name === 'hello.txt')`, { what: "the shared folder in the client", timeout: 30000 });
    assert.match(await app.evaluate(`document.querySelector('.server-host-state')?.textContent ?? ''`), /friend|1/, "the bar tells someone is connected");
    if (shots) await app.screenshot(path.join(shots, "host-client.png"));
    await app.evaluate(`document.querySelector('.server-connect').click()`);

    // Stopped: nobody can connect any more.
    await app.evaluate(`document.querySelector('.server-host').click()`);
    await app.waitFor(`document.querySelector('dialog.server-host-dialog[open] .primary')`, { what: "the share window again" });
    await app.evaluate(`document.querySelector('dialog.server-host-dialog[open] .primary').click()`);
    await app.waitFor(`document.querySelector('dialog.server-host-dialog[open] .server-host-start')`, { what: "sharing stopped" });
    await app.sleep(500);
    const refused = await new Promise(resolve => { const socket = net.connect(port, "127.0.0.1"); socket.on("error", () => resolve(true)); socket.on("data", text => { socket.destroy(); resolve(!/^220/.test(String(text))); }); setTimeout(() => { socket.destroy(); resolve(true); }, 3000); });
    assert.ok(refused, "the port is closed");
  } finally { await app.stop(); }
});
