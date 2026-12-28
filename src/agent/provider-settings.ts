/** The settings of the services of the Code page, kept in `localStorage` (never a key), and what is known of their keys, which stay encrypted in the backend. */
import { invoke } from "@tauri-apps/api/core";
import { AI_SETTINGS_EVENT, aiBackendAvailable, getKeyInfo, refreshKeyInfo } from "../ai/ai-settings";
import { BEDROCK_SESSION_TOKEN, CODE_PROVIDERS, missing, parseSettings, secretNames, type AllSettings, type ProviderId, type ProviderSettings } from "./provider-list";

const STORAGE = "typenova.agent.providers";
/** Dispatched when a setting of a service or a key changes. */
export const PROVIDERS_EVENT = "typenova:agent-providers-changed";

function readStored(): unknown {
  try { return JSON.parse(localStorage.getItem(STORAGE) ?? "null"); } catch { return null; }
}

let settings: AllSettings = parseSettings(readStored());
const changed = (): void => { document.dispatchEvent(new CustomEvent(PROVIDERS_EVENT)); };

export const providerSettings = (): AllSettings => settings;

export function saveProviderSettings(id: ProviderId, change: Partial<ProviderSettings>): void {
  settings = parseSettings({ ...settings, [id]: { ...settings[id], ...change } });
  try { localStorage.setItem(STORAGE, JSON.stringify(settings)); } catch { /* it lasts until the program closes */ }
  changed();
}

// ---- Keys

export interface SecretInfo { present: boolean; readable: boolean; lastChars: string }
const NONE: SecretInfo = { present: false, readable: false, lastChars: "" };
const secrets = new Map<string, SecretInfo>();
/** The secrets the assistant shares, by its name of their provider; what is known of them is its own. */
const SHARED: Record<string, "anthropic" | "openai" | "custom"> = { "anthropic-api-key": "anthropic", "openai-api-key": "openai", "custom-api-key": "custom" };

const allNames = (): string[] => [...new Set([...CODE_PROVIDERS.flatMap(item => [...secretNames(item.id, "key"), ...secretNames(item.id, "iam")]), BEDROCK_SESSION_TOKEN])].filter(name => !SHARED[name]);

export function secretInfo(name: string): SecretInfo {
  const shared = SHARED[name];
  return shared ? getKeyInfo(shared) : secrets.get(name) ?? NONE;
}
export const hasSecret = (name: string): boolean => { const info = secretInfo(name); return info.present && info.readable; };

export async function refreshSecrets(): Promise<void> {
  if (!aiBackendAvailable()) return;
  for (const name of allNames()) {
    try { secrets.set(name, await invoke<SecretInfo>("secret_info", { name })); } catch { /* the backend is not there */ }
  }
  changed();
}

async function afterChange(name: string): Promise<void> {
  if (SHARED[name]) await refreshKeyInfo(SHARED[name]);
  changed();
}

export async function saveSecret(name: string, value: string): Promise<boolean> {
  if (!aiBackendAvailable() || !value.trim()) return false;
  try {
    const info = await invoke<SecretInfo>("secret_store", { name, value: value.trim() });
    if (!SHARED[name]) secrets.set(name, info);
  } catch { return false; }
  await afterChange(name);
  return true;
}

export async function removeSecret(name: string): Promise<void> {
  if (!aiBackendAvailable()) return;
  try { await invoke("secret_delete", { name }); } catch { /* nothing was stored */ }
  secrets.set(name, NONE);
  await afterChange(name);
}

// ---- Readiness

/** What a service still needs, or null when it can be used. */
export const providerMissing = (id: ProviderId): ReturnType<typeof missing> => missing(id, settings[id], hasSecret);
export const providerReady = (id: ProviderId): boolean => providerMissing(id) === null;

/** Keys stored by the assistant are known here too. */
export function installProviderSettings(): void {
  document.addEventListener(AI_SETTINGS_EVENT, changed);
  void refreshSecrets();
}
