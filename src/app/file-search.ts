/** The files of the open folders by name and by text, for the search (Ctrl+K). The texts are read when they are first looked for and kept until a file changes; an open document is searched as it is now, saved or not. */
import { shown } from "../privacy/incognito";
import { documentState } from "../documents/document-state";
import { indexWithTabPaths, readTexts } from "../documents/link-rename-apply";
import { textOfTab } from "../documents/open-documents";
import { indexedFilesNow } from "../documents/project-index";
import { sameSessionPath } from "../documents/session";
import type { IndexedFile } from "../graph/project-index-model";
import { best, findInText, fold, wordsOf } from "./search-model";

export interface FileResult { path: string; name: string; /** 0 when the name was found, not a place in the text. */ line: number; excerpt: string }

const MAX_NAMES = 6, MAX_TEXTS = 6, MAX_CACHED_LETTERS = 40_000_000;
const texts = new Map<string, { stamp: string; text: string; folded: string }>();
let cachedLetters = 0;

function keep(file: IndexedFile, text: string): void {
  cachedLetters += text.length - (texts.get(file.path)?.text.length ?? 0);
  // A huge project is read again for each search rather than held in memory whole.
  if (cachedLetters > MAX_CACHED_LETTERS) { texts.clear(); cachedLetters = text.length; }
  texts.set(file.path, { stamp: file.stamp, text, folded: fold(text) });
}

async function textsOf(files: readonly IndexedFile[], stopped: () => boolean): Promise<void> {
  const stale = files.filter(file => texts.get(file.path)?.stamp !== file.stamp);
  const byPath = new Map(stale.map(file => [file.path, file]));
  for (let at = 0; at < stale.length && !stopped(); at += 64) {
    for (const read of await readTexts(stale.slice(at, at + 64))) { const file = byPath.get(read.path); if (file) keep(file, read.text); }
  }
}

/** What fits the query: files by name first, then places in the text of the others. `stopped` is asked between the steps, because a new letter makes the answer useless. */
export async function searchFiles(query: string, stopped: () => boolean): Promise<{ names: FileResult[]; texts: FileResult[] }> {
  const open = shown(documentState.tabs.filter(tab => tab.path), tab => tab.path);
  const files = documentState.projectRoots.length ? shown(indexWithTabPaths((await indexedFilesNow()).files, open), file => file.path) : [];
  for (const tab of open) if (!files.some(file => sameSessionPath(file.path, tab.path))) files.push({ path: tab.path!, name: tab.label, stamp: "", sections: [], links: [] });
  const names = best(files, wordsOf(query), file => file.name, MAX_NAMES).map((file): FileResult => ({ path: file.path, name: file.name, line: 0, excerpt: "" }));
  if (stopped() || query.trim().length < 2) return { names, texts: [] };
  await textsOf(files.filter(file => file.stamp), stopped);
  const found: FileResult[] = [];
  for (const file of files) {
    if (found.length >= MAX_TEXTS) break;
    const tab = open.find(item => sameSessionPath(item.path, file.path)), live = tab ? textOfTab(tab).toString() : null, cached = texts.get(file.path);
    const hit = live !== null ? findInText(live, fold(live), query) : cached ? findInText(cached.text, cached.folded, query) : null;
    if (hit) found.push({ path: file.path, name: file.name, line: hit.line, excerpt: hit.excerpt });
  }
  return { names: names.filter(item => !found.some(hit => hit.path === item.path)), texts: found };
}
