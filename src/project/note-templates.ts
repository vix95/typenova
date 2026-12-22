/** The templates of new notes: Markdown files in a folder of the project (Settings › Files and saving, "Templates" when nothing is set). The dialog of a new file offers them, and a folder can have one that is chosen by itself. */
import { exists, readDir } from "@tauri-apps/plugin-fs";
import { join } from "@tauri-apps/api/path";
import { $ } from "../app/dom";
import { basename, isMarkdownPath } from "../filesystem/path-utils";
import { loadTextFile } from "../filesystem/text-io";
import { langText } from "../i18n/language";
import { dayKey } from "../start/daily-note-model";
import { cleanRelativeFolder } from "../terminal/terminal-model";
import { fillTemplate, readFolderTemplates, templateFor, withFolderTemplate } from "./note-template-model";
import { readProjectConfig, updateProjectConfig } from "./project-config";
import { projectRootFor } from "./project-roots";

const FOLDER_KEY = "typenova.templates.folder";
const templatesFolder = (): string => cleanRelativeFolder(localStorage.getItem(FOLDER_KEY) ?? "") || langText("Szablony", "Templates");

export interface Templates { /** File names, in the order of the alphabet. */ names: string[]; /** The one of this folder; empty for none. */ chosen: string }

const relativeTo = (root: string, folder: string): string => folder.slice(root.replace(/[\\/]+$/, "").length);

/** The templates a new file in `folder` can be made from. */
export async function templatesFor(folder: string): Promise<Templates> {
  const root = projectRootFor(folder);
  if (!root) return { names: [], chosen: "" };
  const place = await join(root, templatesFolder());
  if (!await exists(place).catch(() => false)) return { names: [], chosen: "" };
  const names = (await readDir(place).catch(() => [])).filter(entry => entry.isFile && isMarkdownPath(entry.name)).map(entry => entry.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const config = await readProjectConfig(root), wanted = config.kind === "found" ? templateFor(readFolderTemplates(config.config.templates), relativeTo(root, folder)) : "";
  return { names, chosen: names.includes(wanted) ? wanted : "" };
}

export async function chooseForFolder(folder: string, name: string): Promise<void> {
  const root = projectRootFor(folder);
  if (!root) return;
  await updateProjectConfig(root, config => {
    const templates = withFolderTemplate(readFolderTemplates(config.templates), relativeTo(root, folder), name), next = { ...config, templates };
    if (!Object.keys(templates).length) delete (next as Record<string, unknown>).templates;
    return next;
  });
}

/** The text of a new note called `fileName` in `folder`. */
export async function textFromTemplate(name: string, folder: string, fileName: string): Promise<{ text: string; caret: number }> {
  const template = await loadTextFile(await join(projectRootFor(folder) ?? folder, templatesFolder(), name)), now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return fillTemplate(template.text, { title: fileName.replace(/\.[^.]+$/, ""), date: dayKey(now), time, folder: basename(folder) });
}

export function installNoteTemplates(): void {
  const input = $<HTMLInputElement>("templatesFolderInput");
  const fill = (): void => { input.placeholder = langText("Szablony", "Templates"); input.value = localStorage.getItem(FOLDER_KEY) ?? ""; };
  input.addEventListener("change", () => { if (cleanRelativeFolder(input.value) !== null) localStorage.setItem(FOLDER_KEY, input.value.trim()); fill(); });
  document.addEventListener("typenova:language-changed", fill);
  fill();
}
