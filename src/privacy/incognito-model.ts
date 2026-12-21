/** Which paths the incognito mode hides, without the page: a hidden folder hides all it holds; paths are compared without case and with either separator. */

const norm = (path: string): string => path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

/** Whether `path` is one of the hidden paths or lies inside one. */
export function isHidden(path: string, hidden: readonly string[]): boolean {
  const own = norm(path);
  return hidden.some(item => { const outer = norm(item); return !!outer && (own === outer || own.startsWith(`${outer}\\`)); });
}

/** The hidden list read defensively, without duplicates and empty entries. */
export function readHidden(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(), out: string[] = [];
  for (const item of raw) if (typeof item === "string" && item.trim() && !seen.has(norm(item))) { seen.add(norm(item)); out.push(item.trim()); }
  return out;
}

/** A path added to the list: nothing changes when it is already hidden (by itself or by a folder around it). */
export function withHidden(hidden: readonly string[], path: string): string[] {
  return isHidden(path, hidden) ? [...hidden] : [...hidden.filter(item => !isHidden(item, [path])), path];
}
