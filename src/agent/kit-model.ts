/** The person's own files for agents and the way a project keeps its agent files: what the window shows of them, and the line that starts the person's `claude` program with them. Pure: no DOM, no files. */
import { splitHead } from "./context-model.js";

/** "outside": the agent files of the project are in the data of the program, not in the repository. "repo": they are in the repository, and the person's own files are copied there. */
export type KitMode = "outside" | "repo";
export type KitKind = "rules" | "skills" | "commands";
export interface KitItem { kind: KitKind; name: string; path: string; head: string }
export interface KitProject { folder: string; mode: KitMode; stored: number; stealth: string; waiting: number }
export interface KitState { data: string; newProjects: KitMode; extra: string[]; items: KitItem[]; project: KitProject | null }
export interface KitReport { moved: number; copied: number; kept: string[]; committed: string[] }

export const KIT_KINDS: readonly KitKind[] = ["rules", "skills", "commands"];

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
