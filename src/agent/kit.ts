/** The contact with the person's own files for agents and with the way a project keeps its agent files (`src-tauri/src/agent/kit*.rs`). */
import { invoke } from "@tauri-apps/api/core";
import { openTextInTab } from "../documents/file-actions";
import { loadTextFile } from "../filesystem/text-io";
import type { KitKind, KitMode, KitReport, KitState } from "./kit-model";

export const kitState = (folder: string | null): Promise<KitState> => invoke("agent_kit_state", { root: folder });
export const setKitMode = (folder: string, mode: KitMode): Promise<KitReport> => invoke("agent_kit_mode", { root: folder, mode });
/** For a folder the agent begins to work in: a project kept in the repository gets the person's files that are missing. */
export const prepareKit = (folder: string): Promise<KitReport> => invoke("agent_kit_prepare", { root: folder });
export const setKitDefaults = (newProjects: KitMode, extra: string[]): Promise<void> => invoke("agent_kit_defaults", { newProjects, extra });
export const addToKit = (kind: KitKind, path: string): Promise<string> => invoke("agent_kit_add", { kind, path });
export const newInKit = (kind: KitKind, name: string): Promise<string> => invoke("agent_kit_new", { kind, name });
/** Returns where it is kept now, so that it can be added back. */
export const removeFromKit = (kind: KitKind, name: string): Promise<string> => invoke("agent_kit_remove", { kind, name });
export const exportKit = (target: string): Promise<string> => invoke("agent_kit_export", { target });
export const importKit = (from: string): Promise<KitReport> => invoke("agent_kit_import", { from });

/** Opens one of the person's files in the editor. */
export async function editKitFile(path: string): Promise<void> {
  const loaded = await loadTextFile(path);
  openTextInTab(path, loaded.text, loaded);
}
