/** The contact with the person's own files for agents and with the way a project keeps its agent files (`src-tauri/src/agent/kit*.rs`). */
import { Channel, invoke } from "@tauri-apps/api/core";
import { openTextInTab } from "../documents/file-actions";
import { loadTextFile } from "../filesystem/text-io";
import type { KitKind, KitMode, KitPlan, KitReport, KitState } from "./kit-model";

export const kitState = (folder: string | null): Promise<KitState> => invoke("agent_kit_state", { root: folder });
/** Moves the agent files of a project to where the way keeps them; `onFile` is told each file before it moves. */
export function setKitMode(folder: string, mode: KitMode, onFile: (done: number, total: number, file: string) => void = () => undefined): Promise<KitReport> {
  const channel = new Channel<{ done: number; total: number; file: string }>();
  channel.onmessage = step => onFile(step.done, step.total, step.file);
  return invoke("agent_kit_mode", { root: folder, mode, onProgress: channel });
}
/** Turns on or off, for a project, the skills in `skills/` and the instructions of its folders for the agent. */
export const setKitMore = (folder: string, on: boolean): Promise<void> => invoke("agent_kit_more", { root: folder, on });
/** What `setKitMode` would move, without moving anything. */
export const kitPlan = (folder: string, mode: KitMode): Promise<KitPlan> => invoke("agent_kit_plan", { root: folder, mode });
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
