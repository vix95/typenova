/** The contact with the engine of the local models on the Rust side (`src-tauri/src/engine`): its state, the hardware, the downloads, the hub, and loading a model. */
import { Channel, invoke } from "@tauri-apps/api/core";
import type { EngineState, Hardware, HubFile, HubSort, ModelFolders, ModelSettings, Variant } from "./engine-model";

/** Dispatched when the engine, a model or a load changed. */
export const ENGINE_EVENT = "typenova:engine-changed";
export const engineChanged = (): void => { document.dispatchEvent(new CustomEvent(ENGINE_EVENT)); };

export const engineState = (): Promise<EngineState> => invoke<EngineState>("engine_state");

let hardware: Promise<Hardware> | null = null;
/** Asked once: the cards do not change while the program runs. */
export const engineHardware = (): Promise<Hardware> => (hardware ??= invoke<Hardware>("engine_hardware").catch(error => { hardware = null; throw error; }));

function withProgress<T>(command: string, args: Record<string, unknown>, onProgress: (done: number) => void): Promise<T> {
  const channel = new Channel<number>();
  channel.onmessage = onProgress;
  return invoke<T>(command, { ...args, onProgress: channel });
}

/** True when the engine is there, false when the download was cancelled. */
export const installEngine = (variant: Variant, onProgress: (done: number) => void): Promise<boolean> => withProgress("engine_install", { variant }, onProgress);
export const removeEngine = (): Promise<void> => invoke("engine_remove");

export const searchHub = (words: string, sort: HubSort): Promise<unknown> => invoke("engine_hub_search", { words, sort });
export const hubFiles = (repo: string): Promise<HubFile[]> => invoke("engine_hub_files", { repo });
/** True when the model is there, false when the download was cancelled (what came stays to be continued). */
export const downloadModel = (repo: string, file: string, onProgress: (done: number) => void): Promise<boolean> => withProgress("engine_model_download", { repo, file }, onProgress);
export const cancelDownload = (): Promise<void> => invoke("engine_download_cancel");

export const removeModel = (id: string): Promise<void> => invoke("engine_model_remove", { id });
export const saveModelSettings = (id: string, settings: ModelSettings): Promise<void> => invoke("engine_model_settings", { id, settings });
export const loadModel = (id: string): Promise<void> => invoke("engine_load", { id });
export const unloadModel = (): Promise<void> => invoke("engine_unload");

export const modelFolders = (): Promise<ModelFolders> => invoke<ModelFolders>("engine_folders");
/** Keeps the folders of the models: the main one (null for the one in the data of TypeNova) and the person's own, only read. */
export const setModelFolders = (main: string | null, extra: string[]): Promise<ModelFolders> => invoke<ModelFolders>("engine_set_folders", { main, extra });
