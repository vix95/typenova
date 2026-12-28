/** The models the agent can work with: what each of them takes, what it costs, how large the conversation may grow, and the settings of a request that follow from it. Pure: no DOM, no network. */
import { providerById, splitModel, type ProviderId } from "./provider-list.js";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export const EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

export interface AgentModel {
  id: string;
  label: string;
  /** Tokens the model can take in. */
  context: number;
  efforts: readonly Effort[];
  effort: Effort;
  /** Between two tools it tells in a few words what it is doing (`thinking.display: "updates"`); the others give a summary of their thinking. */
  tellsProgress: boolean;
  /** When its safeguards decline a request, the service may hand it to another model. */
  handsOver: boolean;
  /** Dollars for a million tokens: read for the first time, written, and read again from the cache. Null when it is not known. */
  price: { input: number; output: number; cached: number } | null;
  /** The service of the model; the Claude API when it is not named. */
  provider?: ProviderId;
}

const MILLION = 1_000_000;
const NO_XHIGH: readonly Effort[] = ["low", "medium", "high", "max"];

const model = (id: string, label: string, input: number, output: number, cached: number, more: Partial<AgentModel> = {}): AgentModel => ({
  id, label, context: MILLION, efforts: EFFORTS, effort: "high", tellsProgress: false, handsOver: false, price: { input, output, cached }, ...more,
});

/** The newest first; the first one is used until another is chosen. */
export const AGENT_MODELS: readonly AgentModel[] = [
  model("claude-opus-5-5", "Claude Opus 5.5", 4, 20, .2, { effort: "medium", tellsProgress: true, handsOver: true }),
  model("claude-fable-5-2", "Claude Fable 5.2", 8, 40, .2, { tellsProgress: true, handsOver: true }),
  model("claude-sonnet-5-5", "Claude Sonnet 5.5", 2, 10, .1, { effort: "medium", tellsProgress: true, handsOver: true }),
  // Dearer above 100 000 tokens; the higher price is counted, so that the cost shown is never too low.
  model("claude-haiku-5-5", "Claude Haiku 5.5", .5, 2.5, .05, { effort: "medium" }),
  model("claude-fable-5-1", "Claude Fable 5.1", 10, 50, .25, { tellsProgress: true, handsOver: true }),
  model("claude-opus-5", "Claude Opus 5", 5, 25, .5, { handsOver: true }),
  model("claude-sonnet-5", "Claude Sonnet 5", 2, 10, .2),
  model("claude-opus-4-8", "Claude Opus 4.8", 5, 25, .5),
  model("claude-opus-4-6", "Claude Opus 4.6", 5, 25, .5, { efforts: NO_XHIGH }),
  model("claude-sonnet-4-6", "Claude Sonnet 4.6", 3, 15, .3, { efforts: NO_XHIGH }),
];

export const agentModel = (id: string, known: readonly AgentModel[] = AGENT_MODELS): AgentModel => known.find(item => item.id === id) ?? AGENT_MODELS.find(item => item.id === id) ?? (isOutside(id) ? outsideModel(id) : AGENT_MODELS[0]);

// ---- Models of other services

const isOutside = (id: string): boolean => splitModel(id).provider !== "anthropic";
export const isOutsideModel = (of: AgentModel): boolean => !!of.provider && of.provider !== "anthropic";

/** What a model of another service takes is known only from its service: until then a careful guess, smaller for a model on this computer. */
export const outsideContext = (provider: ProviderId): number => (providerById(provider).where === "local" ? 32_768 : 128_000);

export function outsideModel(id: string, more: Partial<AgentModel> = {}): AgentModel {
  const { provider, name } = splitModel(id);
  return { id, label: name, context: outsideContext(provider), efforts: ["medium"], effort: "medium", tellsProgress: false, handsOver: false, price: null, provider, ...more };
}

// ---- How the words are chosen

/** For the services that let it be set; a Claude model thinks and keeps its own. What is missing is the default of the model. */
export interface Sampling { temperature?: number; topP?: number; frequencyPenalty?: number; presencePenalty?: number }
export const SAMPLING_RANGES: Readonly<Record<keyof Sampling, readonly [number, number]>> = { temperature: [0, 2], topP: [0, 1], frequencyPenalty: [-2, 2], presencePenalty: [-2, 2] };

export function parseSampling(value: unknown): Sampling {
  const out: Sampling = {};
  if (!isRecord(value)) return out;
  for (const [name, [low, high]] of Object.entries(SAMPLING_RANGES) as [keyof Sampling, readonly [number, number]][]) {
    const number = value[name];
    if (typeof number === "number" && Number.isFinite(number) && number >= low && number <= high) out[name] = number;
  }
  return out;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const supported = (tree: unknown, ...path: string[]): boolean => {
  let node: unknown = tree;
  for (const name of path) node = isRecord(node) ? node[name] : undefined;
  return isRecord(node) && node.supported === true;
};

/** The models to choose from: the list of the program, without those the account does not have, and after them the ones the service has got since. An answer that says nothing leaves the list as it is. */
export function offeredModels(answer: unknown): AgentModel[] {
  const entries = Array.isArray(answer) ? answer.filter(isRecord).filter(item => typeof item.id === "string") : [];
  if (!entries.length) return [...AGENT_MODELS];
  const ids = new Set(entries.map(item => item.id as string));
  const known = AGENT_MODELS.filter(item => ids.has(item.id)).map(item => {
    const context = entries.find(entry => entry.id === item.id)?.max_input_tokens;
    return typeof context === "number" && context > 0 ? { ...item, context } : item;
  });
  const others = entries.filter(item => !AGENT_MODELS.some(own => own.id === item.id) && supported(item.capabilities, "thinking", "types", "adaptive") && supported(item.capabilities, "effort")).map(item => {
    const efforts = EFFORTS.filter(level => supported(item.capabilities, "effort", level));
    return model(item.id as string, typeof item.display_name === "string" ? item.display_name : item.id as string, 0, 0, 0, { context: typeof item.max_input_tokens === "number" ? item.max_input_tokens : 200_000, efforts: efforts.length ? efforts : ["high"], price: null });
  });
  return known.length || others.length ? [...known, ...others] : [...AGENT_MODELS];
}

/** An effort the model has: the wanted one, else the next lower one it knows. */
export function validEffort(of: AgentModel, wanted: string): Effort {
  if (of.efforts.includes(wanted as Effort)) return wanted as Effort;
  const at = EFFORTS.indexOf(wanted as Effort);
  return at < 0 ? of.effort : [...EFFORTS.slice(0, at)].reverse().find(level => of.efforts.includes(level)) ?? of.effort;
}

// ---- The size of the conversation

/** How much of the conversation the model is given before it is summed up. Less is cheaper and quicker, more remembers more. */
export const CONTEXT_SIZES: readonly number[] = [100_000, 200_000, 400_000, MILLION];
export const DEFAULT_CONTEXT = 200_000;
/** A model of another service may be small: its sizes begin lower, and its whole size is always one of them. */
const OUTSIDE_SIZES: readonly number[] = [16_000, 32_000, 64_000, ...CONTEXT_SIZES];
export const contextSizes = (of: AgentModel): number[] => (isOutsideModel(of) ? [...OUTSIDE_SIZES.filter(size => size < of.context), of.context] : CONTEXT_SIZES.filter(size => size <= of.context));
export const validContext = (of: AgentModel, size: number): number => { const sizes = contextSizes(of); return sizes.includes(size) ? size : sizes.filter(item => item <= size).pop() ?? sizes[0] ?? of.context; };

export const MAX_OUTPUT = 64_000;
/** Room kept for an answer: a Claude model may write long ones; a small model keeps a quarter of its size. */
const reserveOf = (of: AgentModel): number => (isOutsideModel(of) ? Math.min(MAX_OUTPUT + 20_000, Math.round(of.context * .25)) : MAX_OUTPUT + 20_000);
/** The conversation is summed up here: a little before the chosen size, and always with room for an answer. */
export const compactAt = (of: AgentModel, size: number): number => Math.min(Math.round(size * .85), of.context - reserveOf(of));

// ---- What a request has cost

export interface Usage { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; server_tool_use?: { web_search_requests?: number } | null }

/** Tokens of the conversation as the model saw it last, with its answer. */
export const contextOf = (usage: Usage): number => (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.output_tokens ?? 0);

/** Writing to the cache costs a quarter more than reading for the first time; a search in the web costs a cent. */
export function costOf(of: AgentModel, usage: Usage): number {
  const searches = (usage.server_tool_use?.web_search_requests ?? 0) * .01;
  if (!of.price) return searches;
  const { input, output, cached } = of.price;
  return ((usage.input_tokens ?? 0) * input + (usage.cache_creation_input_tokens ?? 0) * input * 1.25 + (usage.cache_read_input_tokens ?? 0) * cached + (usage.output_tokens ?? 0) * output) / MILLION + searches;
}

// ---- The request

export interface RequestParts { model: AgentModel; effort: Effort; system: string; tools: readonly unknown[]; messages: readonly unknown[]; container?: string | null; maxTokens?: number }

/** The same request without what is only good to have, for a service that does not take it (a feature may be gone, or not open to an account). `thoughts`: also without the earlier thoughts of the model. */
export function plainRequest(request: { body: Record<string, unknown>; betas: string[] }, thoughts: boolean): { body: Record<string, unknown>; betas: string[] } {
  const { fallbacks: _fallbacks, ...body } = request.body;
  body.thinking = { type: "adaptive", display: "summarized" };
  if (!thoughts) body.messages = (body.messages as { role: string; content: { type: string }[] }[]).map(message => ({ ...message, content: message.content.filter(block => block.type !== "thinking" && block.type !== "redacted_thinking") })).filter(message => message.content.length);
  return { body, betas: [] };
}

/** What a refusal of a request is about: an extra that can be left out, or an earlier thought that does not fit any more. Null when it is something else. */
export function refusedExtra(message: string): "extra" | "thought" | null {
  if (/signature.*thinking|thinking.*signature|bound to a different/i.test(message)) return "thought";
  return /fallback|block_binding|thinking\.(?:adaptive\.)?display|anthropic-beta|\bbeta\b/i.test(message) ? "extra" : null;
}

/** The body of a request and the features it needs. The rules and the tools come first and never change within a session, so the service can read them, and all of the conversation so far, from its cache. */
export function requestBody(parts: RequestParts): { body: Record<string, unknown>; betas: string[] } {
  const { model: of } = parts;
  const betas = ["thinking-binding-controls-2026-08-01"];
  if (of.tellsProgress) betas.push("thinking-display-updates-2026-08-18");
  if (of.handsOver) betas.push("server-side-fallback-2026-07-01");
  const body: Record<string, unknown> = {
    model: of.id,
    max_tokens: parts.maxTokens ?? MAX_OUTPUT,
    stream: true,
    cache_control: { type: "ephemeral" },
    system: [{ type: "text", text: parts.system, cache_control: { type: "ephemeral" } }],
    ...(parts.tools.length ? { tools: parts.tools } : {}),
    messages: parts.messages,
    // A thought that does not fit the conversation any more (a newer version of the program has other tools) is left out instead of failing the request.
    thinking: { type: "adaptive", display: of.tellsProgress ? "updates" : "summarized", block_binding: { prefix_mismatch_behavior: "drop_block" } },
    output_config: { effort: parts.effort },
  };
  if (of.handsOver) body.fallbacks = "default";
  if (parts.container) body.container = parts.container;
  return { body, betas };
}
