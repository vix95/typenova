/** `![[Note]]`, `![[Note#Heading]]`, `![[Note#^block]]` and `![[#Heading]]`: the preview reads the note (an open document as it is now, unsaved
 * changes included) and shows the part the embed names in a frame, with a title that opens it. The note is found beside the
 * note it is in, under a project folder by its path, or anywhere in the project by its name. An embed inside an embed is shown too, three deep at most,
 * and a note never shows itself inside itself. */
import { exists } from "@tauri-apps/plugin-fs";
import type MarkdownIt from "markdown-it";
import { documentState } from "../documents/document-state";
import { textOfTab } from "../documents/open-documents";
import { sameSessionPath } from "../documents/session";
import { normalizeLocalImagePath } from "../filesystem/path-utils";
import { loadTextFile } from "../filesystem/text-io";
import { langText } from "../i18n/language";
import { findProjectFile } from "../project/file-name-index";
import { decorateCodeBlocks, resolveLocalImages } from "./code-blocks";
import { embeddedPart, noteFileName, parseNoteEmbed } from "./embed-model.js";
import { createMarkdownRenderer } from "./markdown-renderer";

const MAX_DEPTH = 3;
let renderer: MarkdownIt | null = null;

const folderOf = (path: string): string => path.replace(/[\\/][^\\/]*$/, "");

async function locateNote(file: string, sourcePath: string): Promise<string | null> {
  if (!file) return sourcePath || null;
  const name = noteFileName(file);
  const tries = [`${folderOf(sourcePath)}/${name}`, ...documentState.projectRoots.map(root => `${root}/${name}`)];
  for (const candidate of tries) {
    const path = normalizeLocalImagePath(candidate);
    if (documentState.tabs.some(tab => tab.path && sameSessionPath(tab.path, path))) return path;
    try { if (await exists(path)) return path; } catch { /* out of reach: the next place */ }
  }
  return findProjectFile(name, sourcePath);
}

async function textOf(path: string): Promise<string> {
  const tab = documentState.tabs.find(item => item.path && sameSessionPath(item.path, path));
  return tab ? textOfTab(tab).toString() : (await loadTextFile(path)).text;
}

/** Keeps the places of the footnotes of one embed apart from those of the note around it. */
let embeds = 0;

function missing(holder: HTMLElement, text: string): void {
  holder.classList.add("is-missing");
  const note = document.createElement("span"); note.className = "note-embed-missing"; note.textContent = text;
  holder.append(note);
}

async function fill(holder: HTMLElement, inner: string, sourcePath: string, chain: string[]): Promise<void> {
  const target = parseNoteEmbed(inner);
  const path = await locateNote(target.file, sourcePath);
  const written = inner.split("|")[0].trim();
  if (!path) { missing(holder, langText(`Nie ma notatki „${written}”.`, `There is no note “${written}”.`)); return; }
  if (chain.some(seen => sameSessionPath(seen, path)) && !target.heading && !target.block) { missing(holder, langText("Notatka nie może zawierać samej siebie.", "A note cannot contain itself.")); return; }
  let part: ReturnType<typeof embeddedPart>;
  try { part = embeddedPart(await textOf(path), target); } catch (error) { missing(holder, `${langText("Nie można odczytać", "Could not read")} ${written}: ${String(error)}`); return; }
  if (!part) { missing(holder, langText(`W notatce nie ma „${target.heading || "^" + target.block}”.`, `The note has no “${target.heading || "^" + target.block}”.`)); return; }

  const head = document.createElement("button");
  head.type = "button"; head.className = "note-embed-title";
  head.textContent = written || target.heading;
  const label = langText(`Otwórz ${written}`, `Open ${written}`);
  head.setAttribute("aria-label", label); head.dataset.tooltip = label;
  const line = part.line;
  head.addEventListener("click", () => { void import("../graph-ui/selection").then(module => module.openGraphSection({ path, line })); });
  const body = document.createElement("div");
  body.className = "note-embed-body markdown-body";
  body.dataset.sourcePath = path;
  renderer ??= createMarkdownRenderer();
  body.innerHTML = renderer.render(part.markdown, { docId: `embed${++embeds}` });
  holder.replaceChildren(head, body);
  decorateCodeBlocks(body);
  resolveLocalImages(body, path);
  await resolveNoteEmbeds(body, path, [...chain, path]);
}

/** Fills the embeds of notes in a rendered part of the preview (`sourcePath` is the note it shows). */
export async function resolveNoteEmbeds(root: HTMLElement, sourcePath: string | null = documentState.currentPath, chain: string[] = sourcePath ? [sourcePath] : []): Promise<void> {
  if (!sourcePath || chain.length > MAX_DEPTH) return;
  const holders = Array.from(root.querySelectorAll<HTMLElement>(".note-embed[data-note-embed]:not([data-embed-state])"));
  await Promise.all(holders.map(async holder => {
    holder.dataset.embedState = "reading";
    try { await fill(holder, holder.dataset.noteEmbed ?? "", sourcePath, chain); }
    catch (error) { console.error("Could not show an embedded note", error); }
    holder.dataset.embedState = "done";
  }));
}
