/** The person's own snippets: a name, a short word that brings it (`;sig` and Tab) and the text. `{date}` / `{data}` become today's date and `{cursor}` / `{kursor}` the place of the caret. Pure, no DOM. */

export interface Snippet { id: string; name: string; trigger: string; body: string }
export interface SnippetData { version: 1; snippets: Snippet[] }

export const emptySnippets = (): SnippetData => ({ version: 1, snippets: [] });

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const MAX_NAME = 80, MAX_TRIGGER = 24, MAX_BODY = 20_000;

/** A word that brings a snippet: no spaces, at most 24 characters; empty is allowed (the snippet is then reached from the lists only). */
export const triggerProblem = (trigger: string): "space" | "long" | null => (/\s/.test(trigger) ? "space" : trigger.length > MAX_TRIGGER ? "long" : null);

export function readSnippets(raw: unknown): SnippetData | null {
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.snippets)) return null;
  const snippets = raw.snippets.filter(isObject)
    .filter(item => typeof item.id === "string" && typeof item.name === "string" && typeof item.body === "string")
    .map((item): Snippet => ({ id: item.id as string, name: (item.name as string).slice(0, MAX_NAME), trigger: typeof item.trigger === "string" && !triggerProblem(item.trigger) ? item.trigger : "", body: (item.body as string).slice(0, MAX_BODY) }));
  return { version: 1, snippets };
}

/** Puts a snippet in (a new one, or in the place of the one with its id); the list is kept in the order of the names. */
export function withSnippet(data: SnippetData, snippet: Snippet): SnippetData {
  const clean: Snippet = { ...snippet, name: snippet.name.trim().slice(0, MAX_NAME), trigger: snippet.trigger.trim(), body: snippet.body.slice(0, MAX_BODY) };
  const rest = data.snippets.filter(item => item.id !== snippet.id);
  return { version: 1, snippets: [...rest, clean].sort((a, b) => a.name.localeCompare(b.name)) };
}

export const withoutSnippet = (data: SnippetData, id: string): SnippetData => ({ version: 1, snippets: data.snippets.filter(item => item.id !== id) });

/** Another snippet that has the same word, if any (the word must bring one snippet only). */
export const triggerTaken = (data: SnippetData, trigger: string, id: string): Snippet | null =>
  (trigger ? data.snippets.find(item => item.id !== id && item.trigger === trigger) ?? null : null);

/** The text to put in and where the caret goes in it (the end when the snippet has no `{cursor}`). */
export function expandSnippet(body: string, today: string): { text: string; caret: number } {
  const dated = body.replace(/\{(?:date|data)\}/g, today);
  const at = dated.search(/\{(?:cursor|kursor)\}/);
  const text = dated.replace(/\{(?:cursor|kursor)\}/g, "");
  return { text, caret: at >= 0 ? at : text.length };
}

/** The snippet whose word ends the text before the caret and stands on its own there (at the start of the line or after a space or a bracket). */
export function snippetBefore(data: SnippetData, before: string): Snippet | null {
  let found: Snippet | null = null;
  for (const item of data.snippets) {
    if (!item.trigger || !before.endsWith(item.trigger)) continue;
    const ahead = before.slice(0, before.length - item.trigger.length);
    if (ahead && !/[\s([{"'„]$/.test(ahead)) continue;
    if (!found || item.trigger.length > found.trigger.length) found = item;
  }
  return found;
}
