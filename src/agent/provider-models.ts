/** The models a service of chat completions or Bedrock offers, as models of the agent: their names, sizes and prices where the service tells them. Pure: no DOM, no network. */
import { outsideContext, outsideModel, type AgentModel } from "./agent-model.js";
import { reasons } from "./openai-wire.js";
import { joinModel, type ProviderId } from "./provider-list.js";

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isRecord) : []);
const positive = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);

/** Models that do not chat (they would only fill the list). */
const NOT_FOR_CHAT = /embed|tts|whisper|dall-e|moderation|transcribe|realtime|image|audio|rerank|guard|ocr/i;

/** A price of OpenRouter, in dollars for a token as text, in dollars for a million. */
const perMillion = (value: unknown): number | null => {
  const number = typeof value === "string" ? Number.parseFloat(value) : typeof value === "number" ? value : NaN;
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 1e6 * 1e4) / 1e4 : null;
};

function priceOf(item: Json): AgentModel["price"] {
  const pricing = isRecord(item.pricing) ? item.pricing : null;
  if (!pricing) return null;
  const input = perMillion(pricing.prompt), output = perMillion(pricing.completion);
  if (input === null || output === null) return null;
  return { input, output, cached: perMillion(pricing.input_cache_read) ?? input };
}

/** The size of the context, where the service tells it (OpenRouter, llama.cpp, LM Studio). */
function contextOf(item: Json, provider: ProviderId): number {
  const meta = isRecord(item.meta) ? item.meta : {};
  return positive(item.context_length) ?? positive(item.max_context_length) ?? positive(meta.n_ctx) ?? positive(meta.n_ctx_train) ?? outsideContext(provider);
}

/** The models of a service of chat completions. On OpenRouter only those that can use tools, as the agent works with them. */
export function chatModels(provider: ProviderId, answer: unknown): AgentModel[] {
  const seen = new Set<string>();
  return list(answer).flatMap(item => {
    const name = text(item.id) || text(item.name) || text(item.model);
    if (!name || seen.has(name) || NOT_FOR_CHAT.test(name)) return [];
    if (Array.isArray(item.supported_parameters) && !item.supported_parameters.includes("tools")) return [];
    seen.add(name);
    const thinking = reasons(provider, name);
    return [outsideModel(joinModel(provider, name), {
      label: text(item.name) && text(item.name) !== name ? text(item.name) : name,
      context: contextOf(item, provider),
      price: priceOf(item),
      ...(thinking ? { efforts: ["low", "medium", "high"], effort: "medium" } : {}),
    })];
  }).sort((a, b) => a.label.localeCompare(b.label));
}

/** Claude on Bedrock takes 200 000 tokens; the size of the others is not told, so it is guessed. */
const bedrockContext = (id: string): number => (/anthropic\.claude/.test(id) ? 200_000 : 128_000);

/**
 * The models of Bedrock: the inference profiles first (the newer models are reached only through one), then the models that can be asked on
 * demand, write text and stream. Models that are no longer offered are left out.
 */
export function bedrockModels(answer: unknown): AgentModel[] {
  const record = isRecord(answer) ? answer : {};
  const profiles = list(record.profiles).filter(item => text(item.status) !== "LEGACY" && text(item.inferenceProfileId)).map(item => {
    const id = text(item.inferenceProfileId);
    return outsideModel(joinModel("bedrock", id), { label: text(item.inferenceProfileName) || id, context: bedrockContext(id) });
  });
  const models = list(record.models).filter(item => {
    const types = Array.isArray(item.inferenceTypesSupported) ? item.inferenceTypesSupported : [];
    const output = Array.isArray(item.outputModalities) ? item.outputModalities : [];
    const life = isRecord(item.modelLifecycle) ? text(item.modelLifecycle.status) : "ACTIVE";
    return types.includes("ON_DEMAND") && output.includes("TEXT") && item.responseStreamingSupported !== false && life !== "LEGACY" && text(item.modelId);
  }).map(item => {
    const id = text(item.modelId);
    return outsideModel(joinModel("bedrock", id), { label: [text(item.providerName), text(item.modelName)].filter(Boolean).join(" ") || id, context: bedrockContext(id) });
  });
  const seen = new Set<string>();
  return [...profiles, ...models].filter(item => !seen.has(item.id) && seen.add(item.id));
}
