// The search of the notes reads PDF files too: a place inside a PDF is found by its words, and a double click opens the PDF at that page.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { appData, exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { ignorableProblem } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";

/** A PDF with one line of text on each page. */
function pdf(lines) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${lines.length} /Kids [${lines.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  lines.forEach((line, i) => { const stream = `BT /F1 18 Tf 60 700 Td (${line}) Tj ET`; objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`); });
  let out = "%PDF-1.4\n";
  const places = objects.map((object, i) => { const at = out.length; out += `${i + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const start = out.length;
  return `${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map(at => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

test("words inside a PDF are found, and the PDF opens at their page", { skip }, async () => {
  const folder = writeFiles(workspace("pdf-search"), { "note.md": "# Note\n\nSomething else.\n", "docs/contract.pdf": pdf(["The first page of the contract.", "Nothing here.", "The deposit is returned within fourteen days."]), "docs/broken.pdf": "%PDF-1.4 not really" });
  const app = await startApp({ projects: [folder] });
  const rows = `[...document.querySelectorAll('.note-search-dialog .note-result')]`;
  try {
    await app.ready();
    await app.key("F", "KeyF", 70, 2 | 8);
    await app.waitFor(`document.querySelector('.note-search-dialog')?.open`, { what: "the search" });
    const ask = text => app.evaluate(`(() => { const f = document.querySelector('.note-search-dialog input'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    let found = false;
    for (let tries = 0; tries < 60 && !found; tries++) { await ask("deposit fourteen days"); await app.sleep(400); found = await app.evaluate(`/contract/.test(${rows}[0]?.textContent ?? '')`); }
    assert.ok(found, "the passage of the PDF");
    assert.match(await app.evaluate(`${rows}[0].querySelector('b').textContent`), /^(Strona|Page) 3$/);
    await app.waitFor(`/deposit is returned/.test(document.querySelector('.note-search-dialog .is-found')?.textContent ?? '')`, { what: "the text beside the list" });
    if (process.env.E2E_SHOTS) await app.screenshot(path.join(process.env.E2E_SHOTS, "pdf-search.png"));
    await app.evaluate(`${rows}[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
    await app.waitFor(`/ 3 /.test(document.querySelector('.pdf-dialog .pdf-counter')?.textContent ?? '')`, { what: "the third page" });
    await app.waitFor(`!!document.querySelector('.pdf-page[data-page="3"] canvas')`, { what: "the page drawn" });
    assert.equal(fs.readdirSync(path.join(appData(), "pdf-text")).length, 2, "both files are remembered, also the one that cannot be read");
    assert.deepEqual(app.problems.filter(line => !ignorableProblem(line)), []);
  } finally { await app.stop({ force: true }); }
});
