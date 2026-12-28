/** The services the agent of the Code page works with, as data, and the settings the person gave each of them. A model of a service other than the Claude API is named `service:model`. Pure: no DOM, no network. */

/** The protocol a service speaks: the Messages API, chat completions, or the Converse API of Amazon Bedrock. */
export type ProviderKind = "anthropic" | "openai" | "bedrock";
export type ProviderId = "anthropic" | "openai" | "openrouter" | "mistral" | "groq" | "engine" | "ollama" | "lmstudio" | "llamacpp" | "custom" | "bedrock";
export type BedrockAuth = "key" | "iam" | "profile";

export interface CodeProvider {
  id: ProviderId;
  name: string;
  kind: ProviderKind;
  /** Whose computer the conversation goes to. */
  where: "cloud" | "local" | "yours";
  key: "required" | "optional" | "none";
  /** The address it starts with; empty when the person has to give one. */
  url: string;
  /** Whether the person may change the address. */
  ownUrl: boolean;
  /** Where a key is got. */
  keyHelp: string;
  pl: string;
  en: string;
}

const cloud = (id: ProviderId, name: string, url: string, keyHelp: string, pl: string, en: string): CodeProvider => ({ id, name, kind: "openai", where: "cloud", key: "required", url, ownUrl: false, keyHelp, pl, en });
const local = (id: ProviderId, name: string, url: string, pl: string, en: string): CodeProvider => ({ id, name, kind: "openai", where: "local", key: "none", url, ownUrl: true, keyHelp: "", pl, en });

export const CODE_PROVIDERS: readonly CodeProvider[] = [
  { id: "anthropic", name: "Claude (Anthropic)", kind: "anthropic", where: "cloud", key: "required", url: "", ownUrl: false, keyHelp: "https://console.anthropic.com/settings/keys", pl: "Modele Claude przez API Anthropic, z narzędziami w chmurze i pamięcią podręczną.", en: "Claude models through the Anthropic API, with the tools of the service and its cache." },
  cloud("openai", "OpenAI", "https://api.openai.com/v1", "https://platform.openai.com/api-keys", "Modele GPT przez API OpenAI.", "GPT models through the OpenAI API."),
  cloud("openrouter", "OpenRouter", "https://openrouter.ai/api/v1", "https://openrouter.ai/settings/keys", "Setki modeli wielu firm przez jedno konto.", "Hundreds of models of many companies through one account."),
  cloud("mistral", "Mistral", "https://api.mistral.ai/v1", "https://console.mistral.ai/api-keys", "Modele Mistral AI, w tym Codestral.", "The models of Mistral AI, Codestral among them."),
  cloud("groq", "Groq", "https://api.groq.com/openai/v1", "https://console.groq.com/keys", "Otwarte modele na bardzo szybkim sprzęcie.", "Open models on very fast hardware."),
  { id: "bedrock", name: "Amazon Bedrock", kind: "bedrock", where: "cloud", key: "required", url: "", ownUrl: false, keyHelp: "https://console.aws.amazon.com/bedrock/home#/api-keys", pl: "Modele w Twoim koncie AWS: Claude, Llama, Mistral, Nova i inne.", en: "Models in your AWS account: Claude, Llama, Mistral, Nova and others." },
  // The engine of TypeNova itself: its address is the one of the server it starts, so the window gives none.
  { id: "engine", name: "TypeNova (llama.cpp)", kind: "openai", where: "local", key: "none", url: "", ownUrl: false, keyHelp: "", pl: "Modele GGUF z Hugging Face uruchamiane przez TypeNova, bez innych programów. Rozmowa zostaje na tym komputerze.", en: "GGUF models from Hugging Face run by TypeNova, without other programs. The conversation stays on this computer." },
  local("ollama", "Ollama", "http://localhost:11434/v1", "Modele lokalne w Ollama. Rozmowa zostaje na tym komputerze.", "Local models in Ollama. The conversation stays on this computer."),
  local("lmstudio", "LM Studio", "http://localhost:1234/v1", "Modele lokalne w LM Studio. Rozmowa zostaje na tym komputerze.", "Local models in LM Studio. The conversation stays on this computer."),
  local("llamacpp", "llama.cpp", "http://127.0.0.1:8080/v1", "Serwer llama-server z llama.cpp. Rozmowa zostaje na tym komputerze.", "A llama-server of llama.cpp. The conversation stays on this computer."),
  { id: "custom", name: "Własna usługa", kind: "openai", where: "yours", key: "optional", url: "", ownUrl: true, keyHelp: "", pl: "Dowolna usługa zgodna z API OpenAI, np. bramka firmy.", en: "Any service that speaks the OpenAI API, such as a gateway of a company." },
];

export const providerById = (id: ProviderId): CodeProvider => CODE_PROVIDERS.find(item => item.id === id) ?? CODE_PROVIDERS[0];
const isProvider = (value: string): value is ProviderId => CODE_PROVIDERS.some(item => item.id === value);
export const providerName = (id: ProviderId): string => (id === "custom" ? "" : providerById(id).name);

// ---- The names of the models

/** The service of a model and its name there. A name without a known service before a colon is a model of the Claude API. */
export function splitModel(id: string): { provider: ProviderId; name: string } {
  const at = id.indexOf(":"), head = at > 0 ? id.slice(0, at) : "";
  return isProvider(head) && head !== "anthropic" ? { provider: head, name: id.slice(at + 1) } : { provider: "anthropic", name: id };
}

export const joinModel = (provider: ProviderId, name: string): string => (provider === "anthropic" ? name : `${provider}:${name}`);

/** A name of a model that may be kept: a Claude model, or a model of a known service (any characters of its own but spaces). */
export function validModelId(id: string): boolean {
  const { provider, name } = splitModel(id);
  return provider === "anthropic" ? /^claude-[a-z0-9-]+$/.test(name) : /^[^\s]{1,200}$/.test(name);
}

// ---- What the person set

export interface ProviderSettings {
  on: boolean;
  url: string;
  /** Of Bedrock: the region, how it signs in, and the profile of `~/.aws` when it uses one. */
  region: string;
  auth: BedrockAuth;
  profile: string;
}

export type AllSettings = Record<ProviderId, ProviderSettings>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** An http or https address without a slash at its end; null when it is not one. */
export function cleanUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed) || !/^https?:\/\/[^/\s?#]+/i.test(trimmed)) return null;
  return trimmed.replace(/\/+$/, "");
}

export const validRegion = (value: string): boolean => /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/.test(value);
export const validProfile = (value: string): boolean => /^[A-Za-z0-9_.+@-]{1,64}$/.test(value);

/** The settings as they were stored; what is missing or wrong is the default (only Claude is on at first). */
export function parseSettings(value: unknown): AllSettings {
  const stored = isRecord(value) ? value : {};
  const out = {} as AllSettings;
  for (const provider of CODE_PROVIDERS) {
    const item = isRecord(stored[provider.id]) ? stored[provider.id] as Record<string, unknown> : {};
    const url = provider.ownUrl ? cleanUrl(text(item.url)) ?? provider.url : provider.url;
    const region = validRegion(text(item.region)) ? text(item.region) : "us-east-1";
    const auth: BedrockAuth = item.auth === "iam" || item.auth === "profile" ? item.auth : "key";
    const profile = validProfile(text(item.profile)) ? text(item.profile) : "default";
    out[provider.id] = { on: typeof item.on === "boolean" ? item.on : provider.id === "anthropic", url, region, auth, profile };
  }
  return out;
}

// ---- Keys

/** The names of the secrets a service needs, as the store of secrets knows them. */
export function secretNames(id: ProviderId, auth: BedrockAuth = "key"): string[] {
  if (id === "bedrock") return auth === "key" ? ["bedrock-api-key"] : auth === "iam" ? ["bedrock-access-key-id", "bedrock-secret-access-key"] : [];
  return providerById(id).key === "none" ? [] : [`${id}-api-key`];
}

/** The secret a session token of AWS is kept in, when the keys are temporary. */
export const BEDROCK_SESSION_TOKEN = "bedrock-session-token";

/** What a service still needs before it can be used, or null when it is ready. */
export function missing(id: ProviderId, settings: ProviderSettings, hasSecret: (name: string) => boolean): "off" | "key" | "url" | null {
  const provider = providerById(id);
  if (!settings.on) return "off";
  if (provider.ownUrl && !settings.url) return "url";
  if (provider.key === "required" && !secretNames(id, settings.auth).every(hasSecret)) return "key";
  return null;
}

// ---- What the Rust side is told

export type ProviderTarget =
  | { kind: "anthropic" }
  | { kind: "openai"; id: ProviderId; url: string }
  | { kind: "bedrock"; region: string; auth: BedrockAuth; profile: string; /** Of a request: the model it asks. */ model?: string };

export function targetOf(id: ProviderId, settings: ProviderSettings): ProviderTarget {
  const { kind } = providerById(id);
  if (kind === "openai") return { kind, id, url: settings.url };
  if (kind === "bedrock") return { kind, region: settings.region, auth: settings.auth, profile: settings.profile };
  return { kind: "anthropic" };
}

/** The method and the address of a request, for the log of activity. */
export function endpointOf(id: ProviderId, model: string): string {
  const { kind } = providerById(id);
  if (kind === "openai") return "POST /chat/completions";
  if (kind === "bedrock") return `POST /model/${model}/converse-stream`;
  return "POST /v1/messages";
}
