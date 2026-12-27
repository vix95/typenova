/** The person's own files for agents and the way a project keeps its agent files: what the window shows of them, and the line that starts the person's `claude` program with them. Pure: no DOM, no files. */
import { splitHead } from "./context-model.js";

/** "outside": the agent files of the project are in the data of the program, not in the repository. "repo": they are in the repository. The person's own files stay in the data either way. */
export type KitMode = "outside" | "repo";
export type KitKind = "rules" | "skills" | "commands";
export interface KitItem { kind: KitKind; name: string; path: string; head: string }
/** What an agent file is for (`kit_files.rs`). */
export type KitFileKind = "instructions" | "skill" | "command" | "agent" | "settings" | "other";
/** An agent file of a project: its path in the project, where it is on the disk, whether it is in the folder of the project ("repo") or kept in TypeNova ("data"), whether git keeps it, and what it is for. */
export interface KitFile { path: string; full: string; place: "repo" | "data"; committed: boolean; kind: KitFileKind }
/** `more`: the agent also gets the skills in `skills/` and is told of the instructions of folders (turned on per project). */
export interface KitProject { folder: string; mode: KitMode; stored: number; stealth: string; waiting: number; files: KitFile[]; more: boolean }
/** What a change of the way would do: the files that would move, and those git keeps, which stay. */
export interface KitPlan { moving: string[]; staying: string[] }
export interface KitState { data: string; newProjects: KitMode; extra: string[]; items: KitItem[]; project: KitProject | null }
export interface KitReport { moved: number; copied: number; kept: string[]; committed: string[] }

export const KIT_KINDS: readonly KitKind[] = ["rules", "skills", "commands"];

/** One entry of the list of a project's agent files: a file, or a skill (its folder, with every file of it). */
export interface KitFileEntry { name: string; where: string; files: KitFile[] }
export type KitFileGroup = "instructions" | "skills" | "commands" | "agents" | "settings" | "other";
export const KIT_FILE_GROUPS: readonly KitFileGroup[] = ["instructions", "skills", "commands", "agents", "settings", "other"];

const GROUP_OF: Record<KitFileKind, KitFileGroup> = { instructions: "instructions", skill: "skills", command: "commands", agent: "agents", settings: "settings", other: "other" };

/** The agent files of a project as the window lists them, by what they are for: instructions, skills (one entry per folder), commands, subagents, settings and the paths the person added. */
export function groupProjectFiles(files: readonly KitFile[]): Record<KitFileGroup, KitFileEntry[]> {
  const groups: Record<KitFileGroup, KitFileEntry[]> = { instructions: [], skills: [], commands: [], agents: [], settings: [], other: [] };
  const skills = new Map<string, KitFileEntry>();
  for (const file of files) {
    const group = GROUP_OF[file.kind] ?? "other";
    if (group === "skills") {
      // .claude/skills/<name>/... or skills/<name>/...: the folder is the skill.
      const parts = file.path.split("/");
      const at = parts[0] === ".claude" ? 2 : 1;
      const folder = parts.slice(0, at + 1).join("/");
      let entry = skills.get(folder);
      if (!entry) { entry = { name: parts[at] ?? file.path, where: parts.slice(0, at).join("/"), files: [] }; skills.set(folder, entry); groups.skills.push(entry); }
      entry.files.push(file);
    } else if (group === "commands") groups.commands.push({ name: `/${file.path.split("/").slice(2).join("/").replace(/\.md$/i, "")}`, where: ".claude/commands", files: [file] });
    else {
      const cut = file.path.lastIndexOf("/");
      groups[group].push({ name: file.path.slice(cut + 1), where: cut > 0 ? file.path.slice(0, cut) : "", files: [file] });
    }
  }
  // The instructions of the whole project first, then those of its folders, then the rules.
  const order = (entry: KitFileEntry) => (entry.where === "" ? 0 : entry.where.startsWith(".claude") ? 2 : 1);
  groups.instructions.sort((a, b) => order(a) - order(b) || a.where.localeCompare(b.where) || a.name.localeCompare(b.name));
  return groups;
}

/** What the switch of a project adds for the agent: skills in `skills/` at the top and instructions of folders (not the whole project's, not `.claude`). */
export function moreOf(groups: Record<KitFileGroup, KitFileEntry[]>): { skills: number; folders: number } {
  return {
    skills: groups.skills.filter(entry => entry.where === "skills").length,
    folders: groups.instructions.filter(entry => entry.where !== "" && !entry.where.startsWith(".claude")).length,
  };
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

/** The folders added to the `claude` program: the person's own files always, and the agent files of a project kept outside of the repository. */
export function addedFolders(state: KitState): string[] {
  if (state.project?.mode !== "outside") return [libraryFolder(state)];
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
