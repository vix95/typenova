/**
 * The models the agent can work with: those of the Claude account, asked for once a key is there, and those of every other service that is on and
 * has what it needs. Each list is asked for again when what reaches its service changes. Until the Claude answer comes the list of the program is used.
 */
import { AI_SETTINGS_EVENT, getKeyInfo } from "../ai/ai-settings";
import { listAgentModels } from "./agent-backend";
import { offeredModels, type AgentModel } from "./agent-model";
import { bedrockModels, chatModels } from "./provider-models";
import { CODE_PROVIDERS, providerById, secretNames, splitModel, targetOf, type ProviderId } from "./provider-list";
import { installProviderSettings, providerReady, providerSettings, PROVIDERS_EVENT, secretInfo } from "./provider-settings";

let claude: AgentModel[] = offeredModels(null);
const lists = new Map<ProviderId, AgentModel[]>();
/** What each list was asked with, and why it could not be read. */
const askedWith = new Map<ProviderId, string>();
const failures = new Map<ProviderId, string>();

export const knownModels = (): readonly AgentModel[] => [
  ...(providerReady("anthropic") ? claude : []),
  ...CODE_PROVIDERS.filter(item => item.id !== "anthropic" && providerReady(item.id)).flatMap(item => lists.get(item.id) ?? []),
];

/** Some service can be used. */
export const hasAgentKey = (): boolean => CODE_PROVIDERS.some(item => providerReady(item.id));
/** The service of a model can be used. */
export const modelReady = (id: string): boolean => providerReady(splitModel(id).provider);
export const modelsFailure = (id: ProviderId): string | null => failures.get(id) ?? null;
export const modelsOf = (id: ProviderId): readonly AgentModel[] => (id === "anthropic" ? claude : lists.get(id) ?? []);

/** What reaches a service: its settings and the last characters of its keys. */
function signature(id: ProviderId): string {
  const settings = providerSettings()[id];
  const keys = secretNames(id, settings.auth).map(name => secretInfo(name).lastChars).join(",");
  return providerReady(id) ? JSON.stringify([settings, keys, id === "anthropic" ? getKeyInfo("anthropic").lastChars : ""]) : "";
}

async function ask(id: ProviderId): Promise<void> {
  const target = targetOf(id, providerSettings()[id]);
  try {
    const answer = await listAgentModels(id === "anthropic" ? undefined : target);
    if (id === "anthropic") claude = offeredModels(answer);
    else lists.set(id, providerById(id).kind === "bedrock" ? bedrockModels(answer) : chatModels(id, answer));
    failures.delete(id);
  } catch (error) {
    askedWith.delete(id);
    failures.set(id, (error as { message?: string }).message ?? String(error));
    console.warn(`The models of ${id} could not be listed`, error);
  }
}

async function refresh(changed: () => void, again = false): Promise<void> {
  const asks = CODE_PROVIDERS.map(item => item.id).flatMap(id => {
    const now = signature(id);
    if (!again && now === (askedWith.get(id) ?? "")) return [];
    askedWith.set(id, now);
    if (!now) { failures.delete(id); return []; }
    return [ask(id)];
  });
  changed();
  if (!asks.length) return;
  await Promise.all(asks);
  changed();
}

/** Asks every service that can be used for its models again (a local server may have got new ones). */
export const refreshModels = (): Promise<void> => refresh(onChange, true);

let onChange: () => void = () => undefined;
/** Dispatched when a list of models or the failure of one changes. */
export const MODELS_EVENT = "typenova:agent-models-changed";

/** `changed` is called when a key, a setting or a list is another one. */
export function installModels(changed: () => void): void {
  onChange = () => { changed(); document.dispatchEvent(new CustomEvent(MODELS_EVENT)); };
  installProviderSettings();
  document.addEventListener(AI_SETTINGS_EVENT, () => void refresh(onChange));
  document.addEventListener(PROVIDERS_EVENT, () => void refresh(onChange));
  void refresh(onChange);
}
