/** What the program keeps about a project folder as a whole (its terminals and its alias in the tree), in its own data on this computer. */
/*
 * It lives in `workspace/projects.json` (one entry per folder), never in the folder itself. A `typenova.config.json` that an earlier version wrote
 * into the folder is read once, the first time the folder has no entry, and is never written again.
 */
import { exists, readTextFile } from "@tauri-apps/plugin-fs";
import { createStore } from "../app/data-store";
import { isEmptyProjectConfig, parseProjectConfig, PROJECT_CONFIG_FILE, type ProjectConfig } from "../terminal/terminal-model";

/** Kept for the callers that tell a broken file apart; the store itself is never unreadable. */
export class ProjectConfigUnreadable extends Error {}

export type ProjectConfigRead = { kind: "none" } | { kind: "found"; config: ProjectConfig } | { kind: "unreadable" } | { kind: "unavailable" };

interface ProjectsData { projects: Record<string, ProjectConfig> }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
function readProjects(raw: unknown): ProjectsData | null {
  if (!isRecord(raw) || !isRecord(raw.projects)) return null;
  const projects: Record<string, ProjectConfig> = {};
  for (const [key, value] of Object.entries(raw.projects)) if (isRecord(value)) projects[key] = value;
  return { projects };
}

const store = createStore<ProjectsData>("projects", () => ({ projects: {} }), readProjects);

/** One key for a folder however its path is written (separators, case, a trailing separator). */
export const projectKey = (root: string): string => root.replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();

/** Where an earlier version kept the config: a file in the root of the folder. */
export function projectConfigPath(root: string): string {
  const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return `${root.replace(/[\\/]+$/, "")}${separator}${PROJECT_CONFIG_FILE}`;
}

/** The file an earlier version left in the folder, if there is one and it is a config. */
async function legacyConfig(root: string): Promise<ProjectConfig | null> {
  try {
    const path = projectConfigPath(root);
    if (!await exists(path)) return null;
    const config = parseProjectConfig(await readTextFile(path));
    return config && !isEmptyProjectConfig(config) ? config : null;
  } catch { return null; }
}

function put(root: string, config: ProjectConfig): void {
  const projects = { ...store.get().projects };
  if (isEmptyProjectConfig(config)) delete projects[projectKey(root)]; else projects[projectKey(root)] = config;
  store.set({ projects });
}

/** What the program keeps about a project folder: nothing, or its config. */
export async function readProjectConfig(root: string): Promise<ProjectConfigRead> {
  await store.ready;
  const kept = store.get().projects[projectKey(root)];
  if (kept) return { kind: "found", config: kept };
  const legacy = await legacyConfig(root);
  if (!legacy) return { kind: "none" };
  // Taken over once; from now on the program's own data holds it.
  if (!store.get().projects[projectKey(root)]) put(root, legacy);
  return { kind: "found", config: legacy };
}

let queue: Promise<void> = Promise.resolve();

/** Lets `change` alter what is kept about the folder (nothing kept: the entry goes). Changes are made one after another. */
export function updateProjectConfig(root: string, change: (config: ProjectConfig) => ProjectConfig): Promise<void> {
  const run = async (): Promise<void> => {
    const read = await readProjectConfig(root);
    const current = read.kind === "found" ? read.config : {};
    const next = change(current);
    if (JSON.stringify(next) === JSON.stringify(current) && read.kind === "found") return;
    put(root, next);
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}
