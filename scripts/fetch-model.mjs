// Gets the language model of the search by meaning (src-tauri/src/semantic.rs) into src-tauri/models, from where it goes into the installer. The files are too big for the
// repository, so they are fetched once per checkout and checked against their known sums: a file that differs is not used.
// multilingual-e5-base by intfloat, MIT licence: https://huggingface.co/intfloat/multilingual-e5-base
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = "https://huggingface.co/intfloat/multilingual-e5-base/resolve/d128750597153bb5987e10b1c3493a34e5a4502a/onnx";
const FILES = [
  { name: "model.onnx", from: "model_qint8_avx512_vnni.onnx", size: 278686411, sha256: "2523551878658b305550d8759443822dbfda9ed9c8012ef2c354ba2c5b9de503" },
  { name: "tokenizer.json", from: "tokenizer.json", size: 17082660, sha256: "62c24cdc13d4c9952d63718d6c9fa4c287974249e16b7ade6d5a85e7bbb75626" },
];
const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src-tauri", "models");
fs.mkdirSync(folder, { recursive: true });

for (const { name, from, size, sha256 } of FILES) {
  const target = path.join(folder, name);
  if (fs.existsSync(target) && fs.statSync(target).size === size) continue;
  console.log(`Fetching ${name} (${Math.round(size / 1e6)} MB) from huggingface.co…`);
  const response = await fetch(`${SOURCE}/${from}`);
  if (!response.ok) throw new Error(`${name}: the server answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const sum = createHash("sha256").update(bytes).digest("hex");
  if (sum !== sha256) throw new Error(`${name}: the file is not the expected one (${sum})`);
  // Written under another name first, so that an interrupted write is not taken for the whole file.
  fs.writeFileSync(`${target}.part`, bytes);
  fs.renameSync(`${target}.part`, target);
}
