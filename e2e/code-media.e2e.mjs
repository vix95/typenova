// What the agent of the "Code" page sees, against the real program: a PDF is given to a Claude model as the file and to a local model as its text, a
// picture is read, and a screenshot is asked for, taken and shrunk before it goes to the model. The screen is played by a picture from a file.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import test from "node:test";
import assert from "node:assert/strict";
import { exeExists } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";
import { giveKey, idle, press, project, results, shot, start, write } from "./code-steps.mjs";
import { startFakeClaude, text, tool } from "./fake-claude.mjs";
import { call, startFakeOpenAi, words } from "./fake-providers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";
const card = name => `[...document.querySelectorAll('.code-providers-dialog .code-provider')].find(c => c.querySelector('b')?.textContent === '${name}')`;

/** A picture in the dark look, and with E2E_SHOTS also in the light one and in high contrast. */
async function looks(app, name) {
  if (!process.env.E2E_SHOTS) return;
  await app.sleep(400);
  await shot(app, name);
  await app.evaluate(`document.documentElement.dataset.theme = 'light'`); await app.sleep(300); await shot(app, `${name}-light`);
  await app.evaluate(`document.documentElement.dataset.contrast = 'high'`); await app.sleep(300); await shot(app, `${name}-contrast`);
  await app.evaluate(`delete document.documentElement.dataset.contrast; document.documentElement.dataset.theme = 'dark'`);
}

/** A PDF of one page with `words` on it, as small as a PDF can be. */
function pdfWith(words) {
  const stream = `BT /F1 18 Tf 20 70 Td (${words}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => { const at = out.length; out += `${index + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

/** A grey PNG of the given size. */
function png(width, height) {
  const row = Buffer.alloc(width * 3 + 1, 120);
  row[0] = 0;
  const chunk = (type, data) => {
    const head = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]);
    head.writeUInt32BE(data.length);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "binary"), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(height).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

function mediaProject(name) {
  const folder = project(name, { "a.md": "one\n", "report.pdf": pdfWith("Quarterly revenue grew by 12 percent") });
  fs.writeFileSync(path.join(folder, "logo.png"), png(40, 20));
  return folder;
}

test("a Claude model gets a PDF and a picture as files, and a screenshot after the person allowed it", { skip, timeout: 240000 }, async () => {
  const screen = path.join(os.tmpdir(), `typenova-screen-${Date.now()}.png`);
  fs.writeFileSync(screen, png(3000, 1500));
  process.env.TYPENOVA_E2E_SCREENSHOT = screen;
  const folder = mediaProject("code-media");
  const claude = await startFakeClaude((_body, number) => [
    { blocks: [tool("t1", "read_file", { path: "report.pdf" }), tool("t2", "read_file", { path: "logo.png" })] },
    { blocks: [tool("t3", "take_screenshot", { why: "See the app" })] },
    { blocks: [text("The report says the revenue grew, and the screen is grey.")] },
  ][number - 1] ?? { blocks: [text("Nothing more.")] });
  const app = await start(claude, { projects: [folder] });
  try {
    await giveKey(app);
    await app.click("#sidebarCodeTab");
    await write(app, "Look at the report, the logo and the screen");
    await app.waitFor(`/(Agent chce zobaczyć zrzut ekranu|The agent wants to see a screenshot)/.test(document.querySelector('.code-tool.is-waiting')?.innerText ?? '')`, { what: "the question about the screenshot" });
    await looks(app, "ask-screenshot");
    assert.equal(claude.requests.length, 2, "nothing is taken before the person allows it");
    await press(app, "/^(Zezwól|Allow)$/", ".code-tool.is-waiting");
    await idle(app);

    const [pdf, picture] = results(claude.requests[1].body);
    assert.equal(pdf.content[0].type, "document");
    assert.equal(pdf.content[0].source.media_type, "application/pdf");
    assert.equal(picture.content[0].type, "image");
    assert.equal(picture.content[0].source.media_type, "image/png");
    const [taken] = results(claude.requests[2].body);
    assert.equal(taken.content[0].type, "image");
    assert.equal(taken.content[0].source.media_type, "image/jpeg", "a large screenshot is shrunk");
    assert.match(taken.content[1].text, /all monitors together \(2 in all\), 3000 × 1500 pixels, shown to you as 1568 × 784/);
    assert.match(await app.evaluate(`document.querySelector('.code-entries').innerText`), /See the app/);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { delete process.env.TYPENOVA_E2E_SCREENSHOT; fs.rmSync(screen, { force: true }); await app.stop(); await claude.close(); }
});

test("a local model gets the text of a PDF, read by a tool and named in a message", { skip, timeout: 240000 }, async () => {
  const folder = mediaProject("code-media-local");
  const claude = await startFakeClaude(async () => ({ blocks: [text("Claude should not be asked.")] }));
  const local = await startFakeOpenAi(["qwen2.5-coder-7b-instruct"], async body => (body.messages.some(message => message.role === "tool") ? { deltas: [words("It grew by 12 percent.")] } : { deltas: [call("c1", "read_file", { path: "report.pdf" })] }));
  const app = await start(claude, { projects: [folder] });
  try {
    await app.click("#sidebarCodeTab");
    await press(app, "/Inni dostawcy|Other providers/");
    await app.waitFor(`!!${card("LM Studio")}`, { what: "the card of LM Studio" });
    await app.evaluate(`${card("LM Studio")}.querySelector('[role=switch]').click()`);
    await app.waitFor(`!${card("LM Studio")}.querySelector('.code-provider-body').hidden`, { what: "the fields of LM Studio" });
    await app.evaluate(`(() => { const input = ${card("LM Studio")}.querySelector('input[type=url]'); input.value = '${local.url}'; input.dispatchEvent(new Event('change')); })()`);
    await app.waitFor(`/(Gotowy, modele|Ready, models): 1$/.test(${card("LM Studio")}.querySelector('.code-provider-state').textContent)`, { what: "the models of LM Studio" });
    await press(app, "/^(Gotowe|Done)$/", ".code-providers-dialog");
    await app.waitFor(`/qwen2.5-coder/.test(document.querySelectorAll('.code-bar .code-choice')[1]?.textContent)`, { what: "the local model chosen" });

    await write(app, "What does @report.pdf say?");
    await idle(app);
    const [first, second] = local.chats();
    const named = JSON.stringify(first.body.messages.at(-1).content);
    assert.match(named, /<document path=\\"report\.pdf\\" pages=\\"1\\">/);
    assert.match(named, /Quarterly revenue grew by 12 percent/);
    const result = second.body.messages.find(message => message.role === "tool");
    assert.match(result.content, /# Page 1\n\nQuarterly revenue grew by 12 percent/);
    assert.ok(!/cannot read/.test(JSON.stringify(second.body)), "nothing is left out for the local model");
    assert.equal(claude.requests.length, 0);
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop(); await claude.close(); await local.close(); }
});
