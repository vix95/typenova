/** The models of the account: asked for once a key is there, and again when the key changes. Until the answer comes (or without one) the list of the program is used. */
import { AI_SETTINGS_EVENT, getKeyInfo, hasApiKey } from "../ai/ai-settings";
import { listAgentModels } from "./agent-backend";
import { offeredModels, type AgentModel } from "./agent-model";

let models: AgentModel[] = offeredModels(null);
let askedWith = "";

export const knownModels = (): readonly AgentModel[] => models;
export const hasAgentKey = (): boolean => hasApiKey("anthropic");

async function refresh(changed: () => void): Promise<void> {
  const key = hasAgentKey() ? `key-${getKeyInfo("anthropic").lastChars}` : "";
  if (key === askedWith) return;
  askedWith = key;
  if (key) { try { models = offeredModels(await listAgentModels()); } catch (error) { askedWith = ""; console.warn("The models could not be listed", error); } }
  changed();
}

/** `changed` is called when the key or the list is another one. */
export function installModels(changed: () => void): void {
  document.addEventListener(AI_SETTINGS_EVENT, () => void refresh(changed));
  void refresh(changed);
}
