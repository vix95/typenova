/** The person's own files for agents and the way a project keeps its agent files: what the window shows of them, and the line that starts the person's `claude` program with them. Pure: no DOM, no files. */
import { splitHead } from "./context-model.js";

/** "outside": the agent files of the project are in the data of the program, not in the repository. "repo": they are in the repository, and the person's own files are copied there. */
export type KitMode = "outside" | "repo";
export type KitKind = "rules" | "skills" | "commands";
export interface KitItem { kind: KitKind; name: string; path: string; head: string }
/** An agent file of a project: its path in the project, where it is on the disk, whether it is in the folder of the project ("repo") or kept in TypeNova ("data"), and whether git keeps it. */
export interface KitFile { path: string; full: string; place: "repo" | "data"; committed: boolean }
export interface KitProject { folder: string; mode: KitMode; stored: number; stealth: string; waiting: number; files: KitFile[] }
/** What a change of the way would do: the files that would move, and those git keeps, which stay. */
export interface KitPlan { moving: string[]; staying: string[] }
export interface KitState { data: string; newProjects: KitMode; extra: string[]; items: KitItem[]; project: KitProject | null }
export interface KitReport { moved: number; copied: number; kept: string[]; committed: string[] }

export const KIT_KINDS: readonly KitKind[] = ["rules", "skills", "commands"];

/** One entry of the list of a project's agent files: a file, or a skill (its folder, with every file of it). */
export interface KitFileEntry { name: string; files: KitFile[] }
export type KitFileGroup = "rules" | "skills" | "commands" | "other";

/** The agent files of a project as the window lists them: instructions (CLAUDE.md, AGENTS.md, rules), skills (one entry per folder), commands and the rest. */
export function groupProjectFiles(files: readonly KitFile[]): Record<KitFileGroup, KitFileEntry[]> {
  const groups: Record<KitFileGroup, KitFileEntry[]> = { rules: [], skills: [], commands: [], other: [] };
  const skills = new Map<string, KitFileEntry>();
  for (const file of files) {
    const parts = file.path.split("/");
    const top = parts[0].toLowerCase();
    if (parts.length === 1 && /^(claude|claude\.local|agents)\.md$/i.test(parts[0])) groups.rules.push({ name: parts[0], files: [file] });
    else if (top === ".claude" && parts[1] === "rules") groups.rules.push({ name: parts.slice(2).join("/"), files: [file] });
    else if (top === ".claude" && parts[1] === "skills" && parts.length > 3) {
      const entry = skills.get(parts[2]) ?? { name: parts[2], files: [] };
      entry.files.push(file);
      if (!skills.has(parts[2])) { skills.set(parts[2], entry); groups.skills.push(entry); }
    } else if (top === ".claude" && parts[1] === "commands") groups.commands.push({ name: `/${parts.slice(2).join("/").replace(/\.md$/i, "")}`, files: [file] });
    else groups.other.push({ name: file.path, files: [file] });
  }
  // The instructions of the project itself (CLAUDE.md, AGENTS.md) before the rules in .claude.
  groups.rules.sort((a, b) => Number(a.files[0].path.includes("/")) - Number(b.files[0].path.includes("/")));
  return groups;
}

/** The file to open for an entry: a skill's SKILL.md, else its first file. */
export const mainFileOf = (entry: KitFileEntry): KitFile => entry.files.find(file => /\/SKILL\.md$/i.test(file.path)) ?? entry.files[0];

/** What an item is for: the description in its head, else its first line. */
export function aboutItem(item: KitItem): string {
  const { head, body } = splitHead(item.head);
  return (head.description || body.split("\n").map(line => line.replace(/^#+\s*/, "").trim()).find(line => line && line !== item.name) || "").slice(0, 200);
}

/** The paths the person wrote, one per line or between commas, without repeats and without what could lead out of a project. */
export function extraOf(text: string): string[] {
  const names = text.split(/[,\n]/).map(name => name.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")).filter(name => name && !name.split("/").includes("..") && !/^[A-Za-z]:/.test(name));
  return [...new Set(names)];
}

/** The folder of the person's own files that the `claude` program reads: its `.claude` is in it. */
export const libraryFolder = (state: KitState): string => `${state.data.replace(/[\\/]+$/, "")}${state.data.includes("\\") ? "\\" : "/"}library`;

/** The folders a project kept outside of the repository adds to the `claude` program; none for a project in the repository. */
export function addedFolders(state: KitState): string[] {
  if (state.project?.mode !== "outside") return [];
  return [libraryFolder(state), state.project.stealth].filter(Boolean);
}

const ENV = "CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD";

/** The line typed into the shell. Added folders bring their skills and commands; the variable makes their instructions and rules read too.
 * A shell of an unknown kind, or one inside WSL (where these paths do not exist), gets the plain line. */
export function claudeLine(family: "posix" | "powershell" | "cmd" | null, last: boolean, folders: readonly string[], inWsl = false): string {
  const plain = last ? "claude --continue" : "claude";
  if (!folders.length || !family || inWsl) return plain;
  if (family === "powershell") return `$env:${ENV} = '1'; ${plain}${folders.map(folder => ` --add-dir '${folder.replace(/'/g, "''")}'`).join("")}`;
  if (family === "cmd") return `set "${ENV}=1" && ${plain}${folders.map(folder => ` --add-dir "${folder}"`).join("")}`;
  return `${ENV}=1 ${plain}${folders.map(folder => ` --add-dir '${folder.replace(/'/g, "'\\''")}'`).join("")}`;
}
