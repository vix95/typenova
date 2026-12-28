/** Asks a model and asks again when that can help: without the extras a service did not take, and after a while when it was busy or the line broke. Used by the agent and by the chat. */
import { AiFailure } from "../ai/ai-client";
import { plainRequest, refusedExtra, type AgentModel, type Sampling } from "./agent-model";
import { Stopped, streamAnswer } from "./agent-backend";
import type { AgentRequest } from "./provider-route";
import type { Answer } from "./stream-model";

/** How long to wait before the service is asked again when it is busy. */
const WAITS_MS = [2000, 5000, 12_000, 30_000, 60_000];

/** Models for which the service did not take the extras of a request, since the program started. */
const withoutExtras = new Set<string>(), withoutThoughts = new WeakSet<object>();

export interface AskOptions {
  signal: AbortSignal;
  of: AgentModel;
  sampling: Sampling;
  onChange: (answer: Answer, index: number) => void;
  /** Takes back what a broken answer had shown. */
  restart: () => void;
  /** Told when it waits for a busy service, and when the wait is over. */
  waiting?: (on: boolean) => void;
}

const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new Stopped(null)); }, { once: true });
});

export async function askWithRetry(request: AgentRequest, options: AskOptions): Promise<Answer> {
  const { signal, of, sampling, onChange, restart, waiting } = options, model = String(request.body.model);
  let asked = withoutExtras.has(model) ? plainRequest(request, true) : request;
  for (let attempt = 0; ; attempt++) {
    try { return await streamAnswer(asked, signal, onChange, of, sampling); } catch (error) {
      const extra = error instanceof AiFailure && error.kind === "bad_request" ? refusedExtra(error.message) : null;
      if (extra === "extra" && asked === request) { withoutExtras.add(model); asked = plainRequest(request, true); restart(); continue; }
      if (extra === "thought" && !withoutThoughts.has(asked)) { asked = plainRequest(request, false); withoutThoughts.add(asked); restart(); continue; }
      const passing = error instanceof AiFailure && ["rate_limit", "server", "connection"].includes(error.kind);
      if (!passing || attempt >= WAITS_MS.length) throw error;
      restart();
      waiting?.(true);
      await pause(WAITS_MS[attempt] * (.8 + Math.random() * .4), signal);
      waiting?.(false);
    }
  }
}
