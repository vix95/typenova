import test from "node:test";
import assert from "node:assert/strict";

const load = () => import("../.test-build/agent/engine-model.js");
const GB = 1024 ** 3;
const laptop = { cpu: "Intel", threads: 16, memory: 32 * GB, gpus: [{ name: "NVIDIA GeForce RTX 3060 Laptop GPU", memory: 6 * GB, nvidia: true, driver: "595.97" }], recommended: "cuda" };
const office = { cpu: "Intel", threads: 8, memory: 8 * GB, gpus: [], recommended: "cpu" };

test("the quantization is read from the name of a file", async () => {
  const { quantOf, modelLabel } = await load();
  assert.equal(quantOf("qwen2.5-0.5b-instruct-q4_k_m.gguf"), "Q4_K_M");
  assert.equal(quantOf("Llama-3.2-3B-Instruct-IQ3_XS.gguf"), "IQ3_XS");
  assert.equal(quantOf("Q8_0/model-Q8_0.gguf"), "Q8_0");
  assert.equal(quantOf("qwen2.5-0.5b-instruct-fp16.gguf"), "F16");
  assert.equal(quantOf("gemma-3-4b-it-BF16.gguf"), "BF16");
  assert.equal(quantOf("Qwen2.5-Coder.gguf"), "", "Qwen is not a quantization");
  assert.equal(modelLabel("Qwen/Qwen2.5-0.5B-Instruct-GGUF/qwen2.5-0.5b-instruct-q4_k_m.gguf"), "qwen2.5-0.5b-instruct-q4_k_m");
});

test("a file fits the card, the card and the memory, the memory, or nothing", async () => {
  const { fitOf } = await load();
  assert.equal(fitOf(4 * GB, laptop), "gpu");
  assert.equal(fitOf(9 * GB, laptop), "partial");
  assert.equal(fitOf(40 * GB, laptop), "too-big");
  assert.equal(fitOf(3 * GB, office), "cpu");
  assert.equal(fitOf(6 * GB, office), "too-big");
  assert.equal(fitOf(1 * GB, null), "unknown");
  assert.equal(fitOf(1 * GB, { ...office, memory: 0 }), "unknown");
});

test("the suggested file is a good quantization that runs on the card, else one that runs at all", async () => {
  const { suggestedFile } = await load();
  const files = [
    { path: "m-Q2_K.gguf", size: 3 * GB, sha256: "" },
    { path: "m-Q4_K_M.gguf", size: 4.6 * GB, sha256: "" },
    { path: "m-Q8_0.gguf", size: 8 * GB, sha256: "" },
    { path: "m-F16.gguf", size: 15 * GB, sha256: "" },
  ];
  assert.equal(suggestedFile(files, laptop), "m-Q4_K_M.gguf");
  assert.equal(suggestedFile(files, office), "m-Q2_K.gguf", "the only one the memory takes");
  assert.equal(suggestedFile(files.slice(3), laptop), null, "F16 is never suggested");
});

test("only public repositories of the hub are offered", async () => {
  const { parseRepos } = await load();
  const repos = parseRepos([
    { id: "Qwen/Qwen2.5-0.5B-Instruct-GGUF", downloads: 1028774, likes: 181 },
    { id: "meta-llama/Llama-3.2-1B-GGUF", gated: true, downloads: 5 },
    { id: "a/b", private: true },
    { id: "../x" },
    "nonsense",
  ]);
  assert.deepEqual(repos, [{ id: "Qwen/Qwen2.5-0.5B-Instruct-GGUF", downloads: 1028774, likes: 181 }]);
  assert.deepEqual(parseRepos({ error: "x" }), []);
});

test("the settings of a model are taken only when they are valid", async () => {
  const { cleanSettings, percentOf } = await load();
  assert.deepEqual(cleanSettings(16384, "", ""), { context: 16384, gpuLayers: null, threads: null });
  assert.deepEqual(cleanSettings(8192, "0", "6"), { context: 8192, gpuLayers: 0, threads: 6 });
  assert.equal(cleanSettings(1000, "", ""), null);
  assert.equal(cleanSettings(8192, "-1", ""), null);
  assert.equal(cleanSettings(8192, "", "2.5"), null);
  assert.equal(percentOf(50, 200), 25);
  assert.equal(percentOf(5, 0), 0);
});

test("a folder of downloads chosen before stays searched, and the orders of the hub are known", async () => {
  const { withMain, isHubSort } = await load();
  const data = "C:\\Users\\me\\AppData\\Roaming\\typenova\\models";
  assert.deepEqual(withMain({ main: null, default: data, extra: [] }, "D:\\Models"), { main: "D:\\Models", extra: [] });
  assert.deepEqual(withMain({ main: "D:\\Models", default: data, extra: ["E:\\LM"] }, "F:\\Big"), { main: "F:\\Big", extra: ["E:\\LM", "D:\\Models"] });
  assert.deepEqual(withMain({ main: "D:\\Models", default: data, extra: ["E:\\LM"] }, null), { main: null, extra: ["E:\\LM", "D:\\Models"] });
  assert.deepEqual(withMain({ main: "D:\\Models", default: data, extra: ["E:\\LM\\"] }, "e:\\lm"), { main: "e:\\lm", extra: ["D:\\Models"] }, "the new main one leaves the others");
  assert.deepEqual(withMain({ main: "D:\\Models", default: data, extra: [] }, "D:\\Models\\"), { main: "D:\\Models\\", extra: [] }, "the same folder is not added");
  const full = Array.from({ length: 10 }, (_, index) => `E:\\M${index}`);
  assert.deepEqual(withMain({ main: "D:\\Models", default: data, extra: full }, null).extra, full, "no more than ten");
  assert.ok(isHubSort("likes") && isHubSort("trendingScore") && isHubSort("downloads") && !isHubSort("createdAt") && !isHubSort(null));
});
