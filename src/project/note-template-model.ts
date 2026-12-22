/** Templates of new notes: the words between braces and what they become, and which template a folder uses by itself. Pure, no DOM. */

export interface TemplateFacts { /** The name of the new note, without its ending. */ title: string; /** `YYYY-MM-DD`. */ date: string; /** `HH:MM`. */ time: string; /** The name of the folder the note is made in. */ folder: string }

/** The text of a note made from a template, and where the caret goes (the end when the template does not say). */
export function fillTemplate(template: string, facts: TemplateFacts): { text: string; caret: number } {
  const filled = template.replace(/\r\n?/g, "\n").replace(/\{(date|data|title|tytul|tytuł|time|czas|godzina|folder)\}/g, (_, word: string) => {
    if (word === "date" || word === "data") return facts.date;
    if (word === "time" || word === "czas" || word === "godzina") return facts.time;
    return word === "folder" ? facts.folder : facts.title;
  });
  const mark = /\{(?:cursor|kursor)\}/.exec(filled);
  if (!mark) return { text: filled, caret: filled.length };
  return { text: filled.slice(0, mark.index) + filled.slice(mark.index + mark[0].length).replace(/\{(?:cursor|kursor)\}/g, ""), caret: mark.index };
}

/** The templates chosen for folders: the path of a folder in its project (`""` is the project itself, `/` between the names) and the name of the template. */
export type FolderTemplates = Record<string, string>;

export function readFolderTemplates(value: unknown): FolderTemplates {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

export const folderKey = (relative: string): string => relative.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();

/** The template of a folder: its own, or that of the nearest folder above it. An empty name says "none" for the folder and what is in it. */
export function templateFor(templates: FolderTemplates, relative: string): string {
  for (let key = folderKey(relative); ; key = key.slice(0, Math.max(0, key.lastIndexOf("/")))) {
    if (Object.hasOwn(templates, key)) return templates[key];
    if (!key) return "";
  }
}

/** Sets the template of a folder; one that says the same as the folder above is not kept. */
export function withFolderTemplate(templates: FolderTemplates, relative: string, name: string): FolderTemplates {
  const key = folderKey(relative), next = { ...templates };
  delete next[key];
  if (templateFor(next, key) !== name) next[key] = name;
  return next;
}
