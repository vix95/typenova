/** The file dialogs of the system, with a way for the end-to-end tests to answer them (only a debug build listens to it; see `test_dialog_answer`). */
import { invoke } from "@tauri-apps/api/core";
import { open, save, type OpenDialogOptions, type SaveDialogOptions } from "@tauri-apps/plugin-dialog";

const prepared = (kind: "save" | "open"): Promise<string | null> => invoke<string | null>("test_dialog_answer", { kind }).catch(() => null);

export async function chooseSavePath(options: SaveDialogOptions): Promise<string | null> {
  return (await prepared("save")) ?? save(options);
}

export async function chooseOpenFile(options: OpenDialogOptions): Promise<string | null> {
  const answer = await prepared("open");
  if (answer !== null) return answer;
  const picked = await open({ ...options, multiple: false, directory: false });
  return typeof picked === "string" ? picked : null;
}

export async function chooseFolder(options: OpenDialogOptions): Promise<string | null> {
  const answer = await prepared("open");
  if (answer !== null) return answer;
  const picked = await open({ ...options, multiple: false, directory: true });
  return typeof picked === "string" ? picked : null;
}
