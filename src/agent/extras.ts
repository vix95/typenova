/** The servers and hooks of a folder: which there are, which the person has switched on, the tools the servers give to a session, and running the hooks. Nothing runs that was not switched on in this program. */
import { invoke } from "@tauri-apps/api/core";
import { Stopped } from "./agent-backend";
import { extraTools, HOOK_EVENTS, hookAnswer, hookFits, hookMark, hookToolInput, isAllowed, knownAs, parseAllowed, serverMark, withAllowed, type ExtraTool, type Hook, type Server, type ServerTool } from "./extras-model";
import { homeOf, type Session } from "./session-model";

const ALLOWED_KEY = "typenova.agent.extras";
const CALL_SECONDS = 300;

export interface Extras { servers: (Server & { on: boolean })[]; hooks: (Hook & { on: boolean })[] }

const allowed = () => parseAllowed(localStorage.getItem(ALLOWED_KEY));
function allow(source: string, home: string, mark: string, on: boolean): void {
  try { localStorage.setItem(ALLOWED_KEY, JSON.stringify(withAllowed(allowed(), source, home, mark, on))); } catch { /* it stays as it was */ }
}

/** The folder is the one the person chose; a session in a copy of it has the same servers and hooks, and they run in the copy. */
export async function extrasOf(folder: string): Promise<Extras> {
  const [servers, hooks] = await Promise.all([invoke<Server[]>("agent_servers", { root: folder }), invoke<Hook[]>("agent_hooks", { root: folder })]), now = allowed();
  return {
    servers: servers.map(server => ({ ...server, on: isAllowed(now, server.source, folder, serverMark(server)) })),
    hooks: hooks.filter(hook => HOOK_EVENTS.includes(hook.event)).map(hook => ({ ...hook, on: isAllowed(now, hook.source, folder, hookMark(hook)) })),
  };
}

export const switchHook = (home: string, hook: Hook, on: boolean): void => allow(hook.source, home, hookMark(hook), on);

/** Switches a server on once it has answered, so that one that cannot work is told of at once. Returns the number of its tools. */
export async function switchServer(folder: string, server: Server, on: boolean): Promise<number> {
  if (!on) { allow(server.source, folder, serverMark(server), false); await invoke("agent_server_stop", { root: folder, name: server.name }); return 0; }
  const tools = await invoke<ServerTool[]>("agent_server_start", { root: folder, place: folder, name: server.name, stamp: server.stamp });
  allow(server.source, folder, serverMark(server), true);
  return tools.length;
}

export const addServer = (folder: string, name: string, setup: { url: string } | { command: string; args: string[] }): Promise<void> => invoke("agent_server_add", { root: folder, name, setup });

/** The tools of all servers that are on, for a session that begins. One that does not answer is left out and named. */
export async function sessionTools(session: Session): Promise<{ tools: ExtraTool[]; silent: string[] }> {
  const place = homeOf(session), { servers } = await extrasOf(place), tools: ExtraTool[] = [], silent: string[] = [];
  const answers = await Promise.all(servers.filter(server => server.on).map(async server => {
    try { return { server, found: await invoke<ServerTool[]>("agent_server_start", { root: session.folder, place, name: server.name, stamp: server.stamp }) }; } catch (error) { return { server, found: null, error }; }
  }));
  for (const { server, found, error } of answers) {
    if (found) tools.push(...extraTools(server, found, tools.map(tool => tool.name))); else silent.push(`${server.name}: ${String(error)}`);
  }
  return { tools, silent };
}

/** Whether the server of a tool is still on: the person may have switched it off since the session began. */
export const isServerOn = async (session: Session, tool: ExtraTool): Promise<boolean> => (await extrasOf(homeOf(session))).servers.some(server => server.name === tool.server && server.stamp === tool.stamp && server.on);

/** Asks a server for something. Stopping the work does not wait for its answer. */
export function callServer(session: Session, tool: ExtraTool, input: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(new Stopped(null));
    if (signal.aborted) { stop(); return; }
    signal.addEventListener("abort", stop, { once: true });
    invoke("agent_server_call", { root: session.folder, place: homeOf(session), name: tool.server, stamp: tool.stamp, tool: tool.tool, input, seconds: CALL_SECONDS }).then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

// ---- Hooks

export interface Moment { event: string; tool?: string; input?: Record<string, unknown>; response?: string; prompt?: string; again?: boolean }
/** The hooks that are on, read once for a turn. */
export const hooksFor = async (session: Session): Promise<Hook[]> => (await extrasOf(homeOf(session)).catch(() => ({ hooks: [] as Extras["hooks"] }))).hooks.filter(hook => hook.on);

/** Runs the hooks of a moment one after another; the first that refuses ends it. */
export async function runHooks(session: Session, hooks: readonly Hook[], moment: Moment): Promise<{ refused: string | null; context: string }> {
  const fitting = hooks.filter(hook => hookFits(hook, moment.event, moment.tool ?? null)), context: string[] = [];
  const full = (path: string): string => (/^(?:[A-Za-z]:)?[\\/]/.test(path) ? path : `${session.folder}/${path}`);
  const input = {
    session_id: session.id, cwd: session.folder, hook_event_name: moment.event, permission_mode: session.mode === "plan" ? "plan" : session.mode === "edits" ? "acceptEdits" : session.mode === "full" ? "bypassPermissions" : "default",
    ...(moment.tool ? { tool_name: knownAs(moment.tool), tool_input: hookToolInput(moment.tool, moment.input ?? {}, full) } : {}),
    ...(moment.response === undefined ? {} : { tool_response: moment.response }), ...(moment.prompt === undefined ? {} : { prompt: moment.prompt }),
    ...(moment.event === "Stop" ? { stop_hook_active: !!moment.again } : {}), ...(moment.event === "SessionStart" ? { source: "startup" } : {}),
  };
  for (const hook of fitting) {
    try {
      const answer = hookAnswer(moment.event, await invoke("agent_hook_run", { root: session.folder, place: homeOf(session), command: hook.command, input, seconds: hook.seconds }));
      if (answer.refused !== null) return { refused: answer.refused, context: context.join("\n") };
      if (answer.context) context.push(answer.context);
    } catch (error) { console.warn("A hook could not run", error); }
  }
  return { refused: null, context: context.join("\n") };
}

// ---- A copy of the repository for a session

export const addCopy = (repo: string, name: string): Promise<{ path: string; branch: string }> => invoke("agent_worktree_add", { repo, name });
export const removeCopy = (repo: string, path: string): Promise<void> => invoke("agent_worktree_remove", { repo, path });
