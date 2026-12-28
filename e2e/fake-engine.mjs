// What the tests of the local models need on this computer instead of the internet: a server that plays Hugging Face (a search, the files of a
// repository, the downloads with ranges), the archive of the engine, and the command that plays llama-server. Nothing goes to a real service.
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const MB = 1024 * 1024;

/** A file of a model: bytes that are the same each run. */
const modelBytes = (size, seed) => Buffer.from(Array.from({ length: size }, (_, index) => (index * 31 + seed) % 251));

export const REPO = "typenova-test/Tiny-Coder-GGUF";
export const FILE = "tiny-coder-Q4_K_M.gguf";
/** What `TYPENOVA_E2E_LLAMA_COMMAND` names: the stand-in for llama-server. */
export const FAKE_SERVER_COMMAND = JSON.stringify([process.execPath, path.join(HERE, "fake-llama-server.mjs")]);

/**
 * The hub. `slow` sends a file in parts with a pause between them, so that a test can see the progress and pause it. It keeps the ranges and the orders asked for.
 * `catalog` ({ repos, tree: { [repo]: [{ path, size }] } }) puts listings in the place of the test model, for pictures; its files cannot be downloaded.
 * Start the program with `TYPENOVA_E2E_HF_URL` set to `base`.
 */
export async function startFakeHub({ slow = false, catalog = null } = {}) {
  const files = { [FILE]: modelBytes(6 * MB, 7), "tiny-coder-Q8_0.gguf": modelBytes(11 * MB, 3) };
  const repos = catalog?.repos ?? [{ id: REPO, downloads: 128_400, likes: 312 }, { id: "typenova-test/Huge-Model-GGUF", downloads: 2_100, likes: 9 }, { id: "typenova-test/Gated-GGUF", gated: true, downloads: 9_999_999 }];
  const ranges = [], sorts = [];
  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname === "/api/models") {
      const words = (url.searchParams.get("search") ?? "").toLowerCase(), sort = url.searchParams.get("sort") ?? "";
      sorts.push(sort);
      const order = sort === "likes" || sort === "downloads" ? (a, b) => (b[sort] ?? 0) - (a[sort] ?? 0) : () => 0;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(repos.filter(repo => repo.id.toLowerCase().includes(words)).sort(order)));
      return;
    }
    const listed = catalog?.tree[decodeURIComponent(url.pathname).replace(/^\/api\/models\/|\/tree\/main$/g, "")];
    if (listed) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(listed.map(file => ({ type: "file", path: file.path, size: 135, lfs: { oid: sha(Buffer.from(file.path)), size: file.size } }))));
      return;
    }
    if (url.pathname === `/api/models/${REPO}/tree/main`) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify([
        { type: "file", path: "README.md", size: 120 },
        ...Object.entries(files).map(([name, bytes]) => ({ type: "file", path: name, size: 135, lfs: { oid: sha(bytes), size: bytes.length, pointerSize: 135 } })),
        { type: "file", path: "mmproj-tiny-f16.gguf", size: 135, lfs: { oid: sha(Buffer.from("x")), size: 1 } },
      ]));
      return;
    }
    const name = url.pathname.startsWith(`/${REPO}/resolve/main/`) ? decodeURIComponent(url.pathname.split("/").pop()) : "";
    const bytes = files[name];
    if (!bytes) { response.writeHead(404); response.end("not found"); return; }
    const from = Number(/bytes=(\d+)-/.exec(request.headers.range ?? "")?.[1] ?? 0);
    ranges.push(from);
    response.writeHead(from ? 206 : 200, { "content-length": bytes.length - from, ...(from ? { "content-range": `bytes ${from}-${bytes.length - 1}/${bytes.length}` } : {}) });
    const part = slow ? 256 * 1024 : bytes.length;
    for (let at = from; at < bytes.length && !response.destroyed; at += part) {
      response.write(bytes.subarray(at, Math.min(bytes.length, at + part)));
      if (slow) await new Promise(done => setTimeout(done, 250));
    }
    response.end();
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, ranges, sorts, size: files[FILE].length, close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }) };
}

/**
 * The archive of the engine with a stand-in for llama-server in it, served from `base`, and the command that plays the server. Sets the variables of the
 * environment the program reads. `argsFile` gets the arguments of each start, one start a line.
 */
export async function prepareFakeEngine(folder, argsFile) {
  const inside = path.join(folder, "engine");
  fs.mkdirSync(inside, { recursive: true });
  fs.writeFileSync(path.join(inside, "llama-server.exe"), "a stand-in: the tests start fake-llama-server.mjs instead");
  fs.writeFileSync(path.join(inside, "LICENSE"), "MIT");
  const zip = path.join(folder, "llama-e2e.zip");
  execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-a", "-cf", zip, "-C", inside, "llama-server.exe", "LICENSE"]);
  const bytes = fs.readFileSync(zip);
  const server = http.createServer((request, response) => {
    if (!request.url.endsWith("/llama-e2e.zip")) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { "content-length": bytes.length });
    response.end(bytes);
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  process.env.TYPENOVA_E2E_LLAMA_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.TYPENOVA_E2E_LLAMA_ASSET = `${bytes.length}:${sha(bytes)}`;
  process.env.TYPENOVA_E2E_LLAMA_COMMAND = FAKE_SERVER_COMMAND;
  process.env.FAKE_LLAMA_ARGS = argsFile;
  return {
    size: bytes.length,
    close: () => {
      for (const name of ["TYPENOVA_E2E_LLAMA_URL", "TYPENOVA_E2E_LLAMA_ASSET", "TYPENOVA_E2E_LLAMA_COMMAND", "FAKE_LLAMA_ARGS"]) delete process.env[name];
      return new Promise(done => { server.closeAllConnections(); server.close(done); });
    },
  };
}
