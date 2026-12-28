/** The local models of the engine of TypeNova as data: what the Rust side tells of the computer, the engine and the models, what Hugging Face answers, and whether a file fits this computer. Pure: no DOM, no network. */

export type Variant = "cpu" | "vulkan" | "cuda";
export interface Gpu { name: string; memory: number; nvidia: boolean; driver: string }
export interface Hardware { cpu: string; threads: number; memory: number; gpus: Gpu[]; recommended: Variant }
export interface ModelSettings { context: number; gpuLayers: number | null; threads: number | null }
/** `folder` is the folder the model was found in, `own` whether it is a folder of TypeNova (a model of a folder of the person's own is not removed). */
export interface LocalModel { id: string; repo: string; file: string; size: number; settings: ModelSettings; folder: string; own: boolean }
export interface EngineState { build: string; variants: { id: Variant; size: number }[]; installed: Variant | null; models: LocalModel[]; loaded: { id: string; ready: boolean } | null }
export interface HubRepo { id: string; downloads: number; likes: number }
export interface HubFile { path: string; size: number; sha256: string }
/** The orders of the search of the hub. */
export type HubSort = "trendingScore" | "downloads" | "likes";
export const HUB_SORTS: readonly HubSort[] = ["trendingScore", "downloads", "likes"];
export const isHubSort = (value: unknown): value is HubSort => HUB_SORTS.includes(value as HubSort);
/** The folders of the models: `main` the one of the downloads the person chose (null for `default`, the one in the data of TypeNova), `extra` their own. */
export interface ModelFolders { main: string | null; default: string; extra: string[] }
/** At most this many folders of the person's own (as `places.rs` allows). */
export const MAX_EXTRA_FOLDERS = 10;

const sameFolder = (a: string, b: string): boolean => a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase();

/** The folders after the main one changed: the main one leaves the person's own, and a folder of downloads chosen before stays searched among them. */
export function withMain(now: ModelFolders, main: string | null): { main: string | null; extra: string[] } {
  const extra = now.extra.filter(folder => !main || !sameFolder(folder, main));
  const before = now.main;
  const keepBefore = before !== null && (!main || !sameFolder(before, main)) && !extra.some(folder => sameFolder(folder, before)) && extra.length < MAX_EXTRA_FOLDERS;
  return { main, extra: keepBefore ? [...extra, before] : extra };
}

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);

export const VARIANT_NAMES: Record<Variant, string> = { cpu: "CPU", vulkan: "Vulkan", cuda: "CUDA 12.4" };
/** The sizes of the context offered in the settings of a model. */
export const CONTEXTS: readonly number[] = [4_096, 8_192, 16_384, 32_768, 65_536, 131_072];
export const DEFAULT_SETTINGS: ModelSettings = { context: 16_384, gpuLayers: null, threads: null };

const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9._-]+$/;

/** The repositories of an answer of the search of the hub. */
export function parseRepos(answer: unknown): HubRepo[] {
  if (!Array.isArray(answer)) return [];
  return answer.filter(isRecord).flatMap(item => {
    const id = typeof item.id === "string" ? item.id : "";
    return REPO.test(id) && item.private !== true && item.gated !== true && item.disabled !== true ? [{ id, downloads: count(item.downloads), likes: count(item.likes) }] : [];
  });
}

/** The quantization a file name tells (Q4_K_M, IQ3_XS, Q8_0, F16, BF16…), or "" when it tells none. */
export function quantOf(path: string): string {
  const name = path.split("/").pop() ?? path;
  const found = /(?:^|[-_.])((?:I?Q\d(?:_[A-Z0-9]+)*)|BF16|FP?16|FP?32)(?=[-_.]|$)/i.exec(name.replace(/\.gguf$/i, ""));
  return found ? found[1].toUpperCase().replace(/^FP/, "F") : "";
}

/** The name a person reads: the file without its folder and its extension. */
export const modelLabel = (id: string): string => (id.split("/").pop() ?? id).replace(/\.gguf$/i, "");

/** The memory of the graphics cards that is known, in bytes. */
export const gpuMemory = (hardware: Hardware): number => hardware.gpus.reduce((sum, gpu) => sum + gpu.memory, 0);

/**
 * Where a model of this size runs: all on the graphics card, partly on it and partly in the memory of the computer, in the memory only, or not
 * at all. The model needs its file and about a sixth more for the context and the work of the engine; a third of the memory stays for the rest.
 */
export type Fit = "gpu" | "partial" | "cpu" | "too-big" | "unknown";
export function fitOf(size: number, hardware: Hardware | null): Fit {
  if (!hardware || !hardware.memory) return "unknown";
  const need = size * 1.15 + 512 * 1024 * 1024, card = gpuMemory(hardware), free = hardware.memory * 0.66;
  if (card && need <= card) return "gpu";
  if (card && need <= card + free) return "partial";
  return need <= free ? "cpu" : "too-big";
}

/** The order quantizations are chosen in: good quality for their size first. */
const PREFERRED = ["Q4_K_M", "Q5_K_M", "Q4_K_S", "Q6_K", "Q8_0", "IQ4_XS", "Q3_K_M", "IQ3_M", "Q3_K_S", "Q2_K"];

/** The file to suggest for this computer: the first of the preferred quantizations that runs on the card, else the first that runs at all. */
export function suggestedFile(files: readonly HubFile[], hardware: Hardware | null): string | null {
  const ranked = [...files].filter(file => PREFERRED.includes(quantOf(file.path))).sort((a, b) => PREFERRED.indexOf(quantOf(a.path)) - PREFERRED.indexOf(quantOf(b.path)));
  return (ranked.find(file => fitOf(file.size, hardware) === "gpu") ?? ranked.find(file => ["partial", "cpu", "unknown"].includes(fitOf(file.size, hardware))))?.path ?? null;
}

/** The settings of a model as the person gave them; null when they are not valid. */
export function cleanSettings(context: number, gpuLayers: string, threads: string): ModelSettings | null {
  const whole = (text: string, low: number, high: number): number | null | undefined => {
    if (!text.trim()) return null;
    const value = Number(text);
    return Number.isInteger(value) && value >= low && value <= high ? value : undefined;
  };
  const layers = whole(gpuLayers, 0, 999), cores = whole(threads, 1, 256);
  if (!CONTEXTS.includes(context) || layers === undefined || cores === undefined) return null;
  return { context, gpuLayers: layers, threads: cores };
}

/** The share of a download, from 0 to 100. */
export const percentOf = (done: number, total: number): number => (total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0);
