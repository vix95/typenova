// The size of an image written in its description, in the preview and in the Writer mode: `![icon|32](…)`, `![[…|24]]`, `![[…|30x12]]`;
// an image without a size keeps its own size, and an SVG with only a viewBox is drawn at that size (a small icon is not stretched to the width of the column).
import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { exeExists, startApp, workspace, writeFiles } from "./harness.mjs";
import { openNote } from "./helpers.mjs";

const skip = !exeExists() && "the end-to-end build is missing (npm run e2e:build)";

/** A plain 40×40 PNG in one colour. */
function png(size) {
  const crc = buffer => { let c = ~0; for (const byte of buffer) { c ^= byte; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([Buffer.from(type), data]))); return Buffer.concat([head, data, tail]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 0x60)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(size).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

const NOTE = [
  "# Icons", "",
  "Plain: ![plain](icons/dot.png)", "",
  "Sized: ![sized|32](icons/dot.png)", "",
  "Embed: ![[icons/dot.png|24]]", "",
  "Both sides: ![[icons/dot.png|30x12]]", "",
  "Only a number: ![50](icons/dot.png)", "",
  "Vector: ![vector](icons/ring.svg)", "",
].join("\n");

const sizes = root => `[...document.querySelectorAll('${root} img')].map(i => ({ alt: i.alt, w: Math.round(i.getBoundingClientRect().width), h: Math.round(i.getBoundingClientRect().height), done: i.complete && i.naturalWidth > 0 }))`;

test("an image is shown at the size written in its description, in the preview and in the Writer mode", { skip }, async () => {
  const app = await startApp({ projects: [writeFiles(workspace("image-size"), { "icons.md": NOTE, "icons/dot.png": png(40), "icons/ring.svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#58c"/></svg>' })] });
  try {
    await app.ready();
    await openNote(app, "icons.md", "Icons");
    await app.waitFor(`${sizes("#preview")}.length === 6 && ${sizes("#preview")}.every(i => i.done)`, { what: "the six images in the preview" });
    await app.waitFor(`${sizes("#preview")}[5].w < 100`, { what: "the SVG drawn at the size of its viewBox" });
    assert.deepEqual(await app.evaluate(sizes("#preview")), [
      { alt: "plain", w: 40, h: 40, done: true },
      { alt: "sized", w: 32, h: 32, done: true },
      { alt: "dot.png", w: 24, h: 24, done: true },
      { alt: "dot.png", w: 30, h: 12, done: true },
      { alt: "", w: 50, h: 50, done: true },
      { alt: "vector", w: 40, h: 40, done: true },
    ]);

    await app.evaluate(`document.getElementById('toggleWriter').click()`);
    await app.waitFor(`document.body.classList.contains('writer-mode') && ${sizes(".cm-content .cm-writer-image")}.filter(i => i.done).length >= 3`, { what: "the images in the Writer mode" });
    const writer = (await app.evaluate(sizes(".cm-content .cm-writer-image"))).map(i => [i.alt, i.w, i.h]);
    assert.deepEqual(writer.filter(([alt]) => alt === "plain" || alt === "sized" || alt === ""), [["plain", 40, 40], ["sized", 32, 32], ["", 50, 50]]);
  } finally {
    await app.stop();
  }
});
