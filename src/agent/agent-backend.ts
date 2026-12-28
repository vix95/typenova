/** The agent's contact with the Rust side (`src-tauri/src/agent`): the stream of an answer, the files, the search, the commands, and what is written down for an agent. */
import { Channel, invoke } from "@tauri-apps/api/core";
import { AiFailure } from "../ai/ai-client";
import { recordActivity } from "./activity";
import { costOf, type AgentModel, type Sampling } from "./agent-model";
import type { ProjectContext } from "./context-model";
import { providerById, type ProviderTarget } from "./provider-list";
import { routeOf, type AgentRequest, type Route } from "./provider-route";
import { providerSettings } from "./provider-settings";
import { addEvent, newAnswer, StreamError, type Answer } from "./stream-model";

/** What Rust says when a path is not in the folder of the session and the person has not allowed it. */
export const OUTSIDE = "outside";

// ---- Answers

/** The work was stopped by the person; what had come of the answer is in it. */
export class Stopped extends Error { constructor(readonly answer: Answer | null) { super("stopped"); } }

const STREAM_KINDS: Record<string, string> = { overloaded_error: "server", api_error: "server", rate_limit_error: "rate_limit", authentication_error: "auth", permission_error: "permission", invalid_request_error: "bad_request" };

function failureOf(error: unknown): AiFailure {
  if (error instanceof AiFailure) return error;
  if (error instanceof StreamError) return new AiFailure(STREAM_KINDS[error.kind] ?? "api", error.message);
  const item = (typeof error === "object" && error !== null ? error : {}) as { kind?: unknown; message?: unknown; status?: unknown };
  return item.kind ? new AiFailure(String(item.kind), String(item.message ?? ""), typeof item.status === "number" ? item.status : undefined) : new AiFailure("api", String(error));
}

/** Asks the model once. `onChange` is told the place of every part of the answer that changed. A model of another service is asked in its protocol, and every request is written in the log of activity. */
export async function streamAnswer(request: AgentRequest, signal: AbortSignal, onChange: (answer: Answer, index: number) => void, of: AgentModel, sampling: Sampling): Promise<Answer> {
  if (signal.aborted) throw new Stopped(null);
  const id = crypto.randomUUID(), answer = newAnswer(), channel = new Channel<string>(), route = routeOf(request, of, sampling, providerSettings());
  const log = activityLog(route, of, answer);
  let failed: unknown = null;
  let settle: (error: unknown) => void = () => undefined;
  const cut = new Promise<never>((_, reject) => { settle = reject; });
  cut.catch(() => undefined);
  const cancel = (): void => { void invoke("ai_cancel", { id }).catch(() => undefined); };
  const stop = (): void => { cancel(); settle(new Stopped(answer)); };
  const take = (events: string[]): void => { for (const event of events) { const index = addEvent(answer, event); log.saw(index); onChange(answer, index); } };
  channel.onmessage = data => {
    if (signal.aborted || failed) return;
    try { take(route.decode(data)); } catch (error) { failed = error; cancel(); settle(error); }
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    await Promise.race([invoke("agent_stream", { request: { id, ...route.request }, onEvent: channel }), cut]);
    // The command may return a moment before the last events are handed over.
    for (let waited = 0; !answer.done && waited < 20; waited++) await new Promise(done => window.setTimeout(done, 25));
    if (failed) throw failed;
    // Another service may end its stream without a word of its end.
    if (!answer.done) take(route.end());
    if (!answer.done) throw new AiFailure("connection", "The answer broke off.");
    log.done("ok", null);
    return answer;
  } catch (error) {
    if (signal.aborted) { log.done("stopped", null); throw new Stopped(answer); }
    const failure = failureOf(error);
    log.done(failure.kind, failure.status ?? null);
    throw failure;
  } finally { signal.removeEventListener("abort", stop); }
}

/** Measures a request for the log: when its first part came, and how it ended. */
function activityLog(route: Route, of: AgentModel, answer: Answer): { saw: (index: number) => void; done: (status: string, code: number | null) => void } {
  const at = Date.now(), start = performance.now();
  let first: number | null = null;
  return {
    saw: index => { if (first === null && index >= 0) first = Math.round(performance.now() - start); },
    done: (status, code) => {
      const usage = answer.usage;
      recordActivity({
        at, provider: route.provider, endpoint: route.endpoint, model: of.id, status, code,
        input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0, cacheRead: usage.cache_read_input_tokens ?? 0, cacheWrite: usage.cache_creation_input_tokens ?? 0,
        // A model on this computer costs nothing; one without a price list has an unknown cost.
        cost: of.price ? costOf(of, usage) : providerById(route.provider).where === "local" ? 0 : null, firstMs: first, ms: Math.round(performance.now() - start),
      });
    },
  };
}

export const listAgentModels = (provider?: ProviderTarget): Promise<unknown> => invoke("agent_models", { provider: provider ?? null });

// ---- Files

export type ReadResult =
  | { kind: "text"; path: string; text: string; stamp: string; from: number; to: number; total: number }
  | { kind: "media"; path: string; mediaType: string; data: string }
  | { kind: "folder"; path: string; names: string[] };
export interface Change { path: string; before: string | null; after: string; stamp: string }

export const readFile = (root: string, path: string, outside: boolean, offset?: number, limit?: number): Promise<ReadResult> => invoke("agent_read", { root, path, offset: offset ?? null, limit: limit ?? null, outside });

interface ChangeRequest { root: string; path: string; seen: string | null; outside: boolean; tryOnly: boolean }
export const writeFile = (request: ChangeRequest, text: string): Promise<Change> => invoke("agent_write", { ...request, text });
export const editFile = (request: ChangeRequest, edit: { old: string; new: string; all: boolean }): Promise<Change> => invoke("agent_edit", { ...request, ...edit });
export const textNow = (root: string, path: string): Promise<string | null> => invoke("agent_text_now", { root, path });
export const restoreFile = (root: string, path: string, text: string | null): Promise<void> => invoke("agent_restore", { root, path, text });

// ---- Search

export const findFiles = (root: string, pattern: string, path: string | null, outside: boolean): Promise<{ files: string[]; total: number }> => invoke("agent_glob", { root, pattern, path, outside });
export interface GrepRequest { pattern: string; path?: string; glob?: string; ignoreCase?: boolean; namesOnly?: boolean; context?: number; limit?: number }
export const searchText = (root: string, request: GrepRequest, outside: boolean): Promise<{ text: string; files: number; matches: number; cut: boolean }> => invoke("agent_grep", { root, request, outside });
export const listFiles = (root: string): Promise<string[]> => invoke("agent_list", { root });

// ---- Commands

export interface CommandResult { output: string; code: number | null; running: boolean; timedOut: boolean; stopped: boolean }
export function runCommand(request: { id: string; root: string; command: string; seconds: number; background: boolean }, onOutput: (text: string) => void): Promise<CommandResult> {
  const channel = new Channel<string>();
  channel.onmessage = onOutput;
  return invoke("agent_run", { ...request, onOutput: channel });
}
export const commandOutput = (id: string): Promise<CommandResult> => invoke("agent_run_output", { id });
export const stopCommand = (id: string): Promise<void> => invoke("agent_run_stop", { id });
export const commandShell = (): Promise<{ kind: string; path: string }> => invoke("agent_shell");

// ---- The screen

export interface Screenshot { mediaType: string; data: string; width: number; height: number; monitors: number }
/** A picture of one monitor (from 1), or of all of them together with null. */
export const takeScreenshot = (monitor: number | null): Promise<Screenshot> => invoke("agent_screenshot", { monitor });

// ---- What is written down for an agent

export const readContext = (root: string): Promise<ProjectContext> => invoke("agent_context", { root });
export const readWritten = (root: string, path: string): Promise<string> => invoke("agent_written", { root, path });
