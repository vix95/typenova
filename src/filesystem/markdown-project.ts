import { invoke } from "@tauri-apps/api/core";
import { decodeBytes } from "./text-codec";
import { unpackScan, type ScanIssue } from "./markdown-scan-format";
import { MARKDOWN_EXTENSIONS } from "./file-types";

export interface ProjectMarkdownFile {
  path: string;
  name: string;
  text: string;
}
export interface MarkdownProjectScanOptions {
  /** Other files than the notes, by their extensions. */
  extensions?: ReadonlySet<string>;
  isCancelled?: () => boolean;
  onProgress?: (visitedFiles: number) => void;
  onError?: (issue: ScanIssue) => void;
}
export const SKIPPED_DIRECTORY_NAMES = new Set(["node_modules", "target", "dist", "build", "vendor", "__pycache__", "site-packages", "venv"]);
/** Joined here, not by the host: a host call per entry is far too slow for a folder of tens of thousands of files. */
export const joinLocal = (folder: string, name: string): string => (folder.endsWith("/") || folder.endsWith("\\") ? folder + name : folder + (folder.includes("\\") || !folder.includes("/") ? "\\" : "/") + name);

/**
 * Reads the project's Markdown inputs without knowing anything about graph renderers. The files come back in the order of the folders.
 * The host walks the folder and reads every file in one call (a call per file took most of the time the map needed to open);
 * a file that is not UTF-8 comes as bytes and is decoded here, as any file the app opens. The answer is bytes, not JSON (see `markdown-scan-format.ts`).
 */
export async function scanMarkdownProject(
  rootPath: string,
  options: MarkdownProjectScanOptions = {}
): Promise<ProjectMarkdownFile[]> {
  const cancelled = () => options.isCancelled?.() === true;
  if (cancelled()) return [];
  options.onProgress?.(0);
  let scan: ReturnType<typeof unpackScan>;
  try {
    scan = unpackScan(await invoke<ArrayBuffer>("markdown_scan", { root: rootPath, extensions: [...(options.extensions ?? MARKDOWN_EXTENSIONS)], skipped: [...SKIPPED_DIRECTORY_NAMES] }));
  } catch (error) {
    options.onError?.({ path: rootPath, operation: "read-directory", message: error instanceof Error ? error.message : String(error) });
    return [];
  }
  if (cancelled()) return [];
  for (const issue of scan.issues) options.onError?.(issue);
  options.onProgress?.(scan.files.length);
  return scan.files.map(file => ({
    path: file.path,
    name: file.name,
    text: file.text !== undefined ? file.text.replace(/\r\n?/g, "\n") : decodeBytes(file.raw ?? new Uint8Array()).text
  }));
}
