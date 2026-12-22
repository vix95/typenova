/** The files of the open project folders by their names, for embeds: `![[logo.png]]` finds `attachments/logo.png`
 * wherever it is in the project. Built by walking the folders when first needed, and again when it is old or misses. */
import { readDir } from "@tauri-apps/plugin-fs";
import { documentState } from "../documents/document-state";
import { joinLocal, SKIPPED_DIRECTORY_NAMES } from "../filesystem/markdown-project";
import { pickEmbedFile } from "../preview/embed-model.js";

/** A walk of a huge folder stops here: the embeds of such a project are found beside their notes only. */
const MAX_ENTRIES = 150_000;
/** How long a walk is trusted; a miss walks again, at most this often. */
const FRESH_MS = 20_000;

interface NameIndex { roots: string; builtAt: number; byName: Map<string, string[]> }
let index: NameIndex | null = null;
let building: Promise<NameIndex> | null = null;

const projectFolders = (): string[] => [...new Set([...documentState.projectRoots, ...(documentState.projectRoot ? [documentState.projectRoot] : [])])];
const nameKey = (path: string): string => (path.split(/[\\/]/).pop() || path).toLowerCase();

async function walk(roots: string[]): Promise<NameIndex> {
  const byName = new Map<string, string[]>();
  let entries = 0;
  const visit = async (folder: string): Promise<void> => {
    if (entries > MAX_ENTRIES) return;
    let list: Array<{ name: string; isDirectory: boolean }>;
    try { list = await readDir(folder); } catch { return; }
    for (const entry of list) {
      if (++entries > MAX_ENTRIES) return;
      if (entry.name.startsWith(".") || SKIPPED_DIRECTORY_NAMES.has(entry.name)) continue;
      const path = joinLocal(folder, entry.name);
      if (entry.isDirectory) { await visit(path); continue; }
      const key = entry.name.toLowerCase();
      const bucket = byName.get(key);
      if (bucket) bucket.push(path); else byName.set(key, [path]);
    }
  };
  for (const root of roots) await visit(root);
  return { roots: roots.join("\n"), builtAt: Date.now(), byName };
}

async function current(forceFresh: boolean): Promise<NameIndex | null> {
  const roots = projectFolders();
  if (!roots.length) return null;
  const key = roots.join("\n");
  const usable = index && index.roots === key && (!forceFresh || Date.now() - index.builtAt < FRESH_MS) ? index : null;
  if (usable) return usable;
  if (!building) building = walk(roots).then(result => { index = result; return result; }).finally(() => { building = null; });
  return building;
}

/** The files of the open projects with this ending (`.pdf`), as they were at the last walk or a fresh one. */
export async function projectFilesEnding(ending: string): Promise<string[]> {
  const found = await current(true);
  return found ? [...found.byName].flatMap(([name, paths]) => (name.endsWith(ending) ? paths : [])) : [];
}

/** The project file an embed names (`logo.png`, `img/logo.png`, `Note.md`), nearest to the note it is in; null when there is none. */
export async function findProjectFile(target: string, fromPath: string): Promise<string | null> {
  const first = await current(false);
  if (!first) return null;
  const pick = pickEmbedFile(target, first.byName.get(nameKey(target)) ?? [], fromPath);
  if (pick || Date.now() - first.builtAt < FRESH_MS) return pick;
  // The file may be newer than the walk: walk again once.
  const again = await current(true);
  return again ? pickEmbedFile(target, again.byName.get(nameKey(target)) ?? [], fromPath) : null;
}
