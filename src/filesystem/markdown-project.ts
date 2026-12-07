import { readDir } from "@tauri-apps/plugin-fs";
import { readTextAuto } from "./text-io";
import { isMarkdownPath } from "./path-utils";

export interface ProjectMarkdownFile {
  path: string;
  name: string;
  text: string;
}
export interface MarkdownProjectScanOptions {
  isCancelled?: () => boolean;
  onProgress?: (visitedFiles: number) => void;
  onError?: (issue: { path: string; operation: "read-directory" | "read-file"; message: string }) => void;
  yieldControl?: () => Promise<void>;
}
export const SKIPPED_DIRECTORY_NAMES = new Set(["node_modules", "target", "dist", "build", "vendor", "__pycache__", "site-packages", "venv"]);
/** Joined here, not by the host: a host call per entry is far too slow for a folder of tens of thousands of files. */
export const joinLocal = (folder: string, name: string): string => (folder.endsWith("/") || folder.endsWith("\\") ? folder + name : folder + (folder.includes("\\") || !folder.includes("/") ? "\\" : "/") + name);
const yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** How many files are read at once: each read is a host call that mostly waits, so a few in flight make the scan several times faster. */
const READ_CONCURRENCY = 12;

/** Reads the project's Markdown inputs without knowing anything about graph renderers. The files come back in the order of the folders. */
export async function scanMarkdownProject(
  rootPath: string,
  options: MarkdownProjectScanOptions = {}
): Promise<ProjectMarkdownFile[]> {
  const cancelled = () => options.isCancelled?.() === true;
  const yieldControl = options.yieldControl || yieldTask;
  const found: Array<{ path: string; name: string }> = [];
  const walk = async (directoryPath: string): Promise<void> => {
    if (cancelled()) return;
    let entries: Array<{ name: string; isDirectory: boolean }> = [];
    try {
      entries = await readDir(directoryPath);
    } catch (error) {
      options.onError?.({ path: directoryPath, operation: "read-directory", message: error instanceof Error ? error.message : String(error) });
      return;
    }
    // A Python virtual environment (it has pyvenv.cfg) holds tens of thousands of files and no notes.
    if (entries.some(entry => !entry.isDirectory && entry.name === "pyvenv.cfg")) return;
    for (const entry of entries) {
      if (cancelled()) return;
      if (entry.name.startsWith(".") || SKIPPED_DIRECTORY_NAMES.has(entry.name)) continue;
      const fullPath = joinLocal(directoryPath, entry.name);
      if (entry.isDirectory) await walk(fullPath);
      else if (isMarkdownPath(entry.name)) found.push({ path: fullPath, name: entry.name });
    }
  };
  await walk(rootPath);

  const texts: Array<string | null> = new Array(found.length).fill(null);
  let next = 0, visited = 0;
  const reader = async (): Promise<void> => {
    while (next < found.length && !cancelled()) {
      const index = next++, file = found[index];
      try {
        texts[index] = await readTextAuto(file.path);
      } catch (error) {
        // Report incomplete indexing rather than silently presenting a partial graph as complete.
        options.onError?.({ path: file.path, operation: "read-file", message: error instanceof Error ? error.message : String(error) });
      }
      visited++;
      options.onProgress?.(visited);
      if (visited % 25 === 0) await yieldControl();
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, found.length) }, reader));
  if (cancelled()) return [];
  const files: ProjectMarkdownFile[] = [];
  found.forEach((file, index) => { const text = texts[index]; if (text !== null) files.push({ path: file.path, name: file.name, text }); });
  return files;
}
