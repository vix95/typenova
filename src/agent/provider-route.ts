/** Where a request of the agent goes: the body in the protocol of the service of its model, what the Rust side is told, and how the events of the answer are read back. Pure: no DOM, no network. */
import type { AgentModel, Effort, Sampling } from "./agent-model.js";
import { converseBody, ConverseStream } from "./bedrock-wire.js";
import { chatBody, ChatStream } from "./openai-wire.js";
import { endpointOf, providerById, splitModel, targetOf, type AllSettings, type ProviderId, type ProviderTarget } from "./provider-list.js";

export interface AgentRequest { body: Record<string, unknown>; betas: string[] }

export interface Route {
  request: AgentRequest & { provider?: ProviderTarget };
  provider: ProviderId;
  endpoint: string;
  /** The events of the Messages API in what came after `data:`, and those left when the stream is over. */
  decode: (data: string) => string[];
  end: () => string[];
}

const effortOf = (body: Record<string, unknown>): Effort => {
  const config = body.output_config as { effort?: unknown } | undefined;
  return typeof config?.effort === "string" ? config.effort as Effort : "medium";
};

export function routeOf(request: AgentRequest, of: AgentModel, sampling: Sampling, settings: AllSettings): Route {
  const { provider, name } = splitModel(of.id), { kind } = providerById(provider), endpoint = endpointOf(provider, name);
  if (kind === "openai") {
    const stream = new ChatStream(of.id);
    return { request: { body: chatBody(request.body, { provider, model: name, sampling, effort: effortOf(request.body) }), betas: [], provider: targetOf(provider, settings[provider]) }, provider, endpoint, decode: data => stream.push(data), end: () => stream.end() };
  }
  if (kind === "bedrock") {
    const stream = new ConverseStream(of.id), { region, auth, profile } = settings.bedrock;
    return { request: { body: converseBody(request.body, name, sampling), betas: [], provider: { kind, region, auth, profile, model: name } }, provider, endpoint, decode: data => stream.push(data), end: () => stream.end() };
  }
  return { request, provider, endpoint, decode: data => [data], end: () => [] };
}
