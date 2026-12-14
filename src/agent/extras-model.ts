/** What a project or a person adds to the agent: tools of other servers (the Model Context Protocol) and commands run at certain moments of its work (hooks). Pure: no DOM, no files. */
import type { Block } from "./stream-model.js";

export interface Server { name: string; source: string; what: string; stamp: string }
export interface Hook { source: string; event: string; matcher: string; command: string; seconds: number }
export interface ServerTool { name: string; description: string; inputSchema: unknown; readOnly: boolean }

/** A tool of a server as a session has it: set when the session begins, and the same from then on. */
export interface ExtraTool { name: string; server: string; stamp: string; tool: string; readOnly: boolean; definition: Record<string, unknown> }

const MAX_NAME = 64, MAX_ABOUT = 4000;
const plain = (text: string): string => text.replace(/[^A-Za-z0-9_-]/g, "_");
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The tools of a server under names that say where they come from and that no other tool has. */
export function extraTools(server: Server, tools: readonly ServerTool[], taken: Iterable<string> = []): ExtraTool[] {
  const used = new Set(taken);
  return [...tools].sort((a, b) => a.name.localeCompare(b.name)).map(tool => {
    const whole = `mcp__${plain(server.name)}__${plain(tool.name)}`;
    let name = whole.slice(0, MAX_NAME);
    for (let n = 2; used.has(name); n++) name = `${whole.slice(0, MAX_NAME - 4)}_${n}`;
    used.add(name);
    const schema = isRecord(tool.inputSchema) && tool.inputSchema.type === "object" ? tool.inputSchema : { type: "object", properties: {} };
    return { name, server: server.name, stamp: server.stamp, tool: tool.name, readOnly: tool.readOnly, definition: { name, description: (tool.description || tool.name).slice(0, MAX_ABOUT), input_schema: schema } };
  });
}

/** The answer of a server as the model takes it: texts and pictures; anything else is told of. */
export function serverResult(result: unknown): { content: Block[]; failed: boolean; text: string } {
  const parts = isRecord(result) && Array.isArray(result.content) ? result.content.filter(isRecord) : [];
  const content: Block[] = parts.map(part => {
    if (part.type === "text") return { type: "text", text: String(part.text ?? "") };
    if (part.type === "image" && /^image\/(?:png|jpeg|gif|webp)$/.test(String(part.mimeType))) return { type: "image", source: { type: "base64", media_type: part.mimeType, data: part.data } };
    const resource = isRecord(part.resource) ? part.resource : part;
    return { type: "text", text: typeof resource.text === "string" ? resource.text : `[${String(part.type)}${resource.uri ? ` ${String(resource.uri)}` : ""}]` };
  }).filter(block => block.type !== "text" || String(block.text).trim() !== "");
  if (!content.length) content.push({ type: "text", text: isRecord(result) && result.structuredContent ? JSON.stringify(result.structuredContent) : "(no answer)" });
  return { content, failed: isRecord(result) && result.isError === true, text: content.filter(block => block.type === "text").map(block => String(block.text)).join("\n") };
}

// ---- Hooks

/** The names these files use for the tools. */
const KNOWN_AS: Readonly<Record<string, string>> = {
  run_command: "Bash", read_file: "Read", edit_file: "Edit", write_file: "Write", find_files: "Glob", search_text: "Grep", explore: "Task", use_skill: "Skill", update_todos: "TodoWrite", ask_user: "AskUserQuestion", present_plan: "ExitPlanMode", web_search: "WebSearch", web_fetch: "WebFetch",
};
export const knownAs = (tool: string): string => KNOWN_AS[tool] ?? tool;

/** The moments that are known here; hooks of others are not offered. */
export const HOOK_EVENTS: readonly string[] = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"];

export function hookFits(hook: Hook, event: string, tool: string | null): boolean {
  if (hook.event !== event) return false;
  if (tool === null || !hook.matcher || hook.matcher === "*") return true;
  try { return new RegExp(`^(?:${hook.matcher})$`).test(knownAs(tool)); } catch { return hook.matcher === knownAs(tool); }
}

/** The input of a tool under the names these hooks expect. */
export function hookToolInput(tool: string, input: Record<string, unknown>, fullPath: (path: string) => string): Record<string, unknown> {
  const path = typeof input.path === "string" ? fullPath(input.path) : undefined;
  switch (tool) {
    case "run_command": return { command: input.command, description: input.why };
    case "read_file": return { file_path: path, offset: input.offset, limit: input.limit };
    case "edit_file": return { file_path: path, old_string: input.old_text, new_string: input.new_text, replace_all: input.replace_all ?? false };
    case "write_file": return { file_path: path, content: input.text };
    case "find_files": return { pattern: input.pattern, path };
    case "search_text": return { pattern: input.pattern, path, glob: input.files };
    default: return input;
  }
}

export interface HookAnswer { /** Why it does not want this to go on. */ refused: string | null; /** Something for the model to know. */ context: string }

/** What a hook has said: the exit code 2 refuses, and so does an answer in JSON; what it prints at the beginning of a session or with a message is for the model. A hook that failed in another way changes nothing. A hook cannot allow what the person has to be asked about. */
export function hookAnswer(event: string, result: { code: number | null; output: string; errors: string }): HookAnswer {
  if (result.code === 2) return { refused: result.errors.trim() || result.output.trim() || "A hook refused this.", context: "" };
  if (result.code !== 0) return { refused: null, context: "" };
  let said: unknown = null;
  try { said = JSON.parse(result.output); } catch { /* plain words */ }
  if (!isRecord(said)) return { refused: null, context: event === "SessionStart" || event === "UserPromptSubmit" ? result.output.trim() : "" };
  const special = isRecord(said.hookSpecificOutput) ? said.hookSpecificOutput : {};
  const refuses = said.decision === "block" || said.decision === "deny" || special.permissionDecision === "deny" || said.continue === false;
  const why = [said.reason, special.permissionDecisionReason, said.stopReason].find(item => typeof item === "string" && item) as string | undefined;
  return { refused: refuses ? why ?? "A hook refused this." : null, context: typeof special.additionalContext === "string" ? special.additionalContext : "" };
}

// ---- What the person has switched on

/** What is allowed, by the folder it is for (`*` is what belongs to the person and not to a project). Anything that changed since has another mark and is off again. */
export type Allowed = Record<string, string[]>;
export const serverMark = (server: Server): string => `server:${server.name}:${server.stamp}`;
export const hookMark = (hook: Hook): string => `hook:${hook.event}:${hook.matcher}:${hook.command}`;
const placeOf = (source: string, folder: string): string => (source === "user" ? "*" : folder.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase());

export const isAllowed = (allowed: Allowed, source: string, folder: string, mark: string): boolean => (allowed[placeOf(source, folder)] ?? []).includes(mark);
export function withAllowed(allowed: Allowed, source: string, folder: string, mark: string, on: boolean): Allowed {
  const place = placeOf(source, folder), others = (allowed[place] ?? []).filter(item => item !== mark);
  return { ...allowed, [place]: on ? [...others, mark] : others };
}
export function parseAllowed(raw: string | null): Allowed {
  try {
    const value: unknown = JSON.parse(raw ?? "{}");
    return isRecord(value) ? Object.fromEntries(Object.entries(value).map(([place, marks]) => [place, Array.isArray(marks) ? marks.filter((mark): mark is string => typeof mark === "string") : []])) : {};
  } catch { return {}; }
}

/** A line such as `npx -y @scope/server "a b"` or an address, as the setup of a server. Null when it is neither. */
export function setupOf(line: string): { url: string } | { command: string; args: string[] } | null {
  const text = line.trim();
  if (/^https?:\/\/\S+$/.test(text)) return { url: text };
  const words = [...text.matchAll(/"([^"]*)"|(\S+)/g)].map(match => match[1] ?? match[2]);
  return words.length ? { command: words[0], args: words.slice(1) } : null;
}

/** A name for a branch from the first words of a session, with something that makes it the only one. */
export const branchName = (text: string, unique: string): string => `${text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "") || "session"}-${unique.replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase()}`;
