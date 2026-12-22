/** "Check the links": every link of the notes of the open projects is followed (files, pictures, sections, `[[links]]`), and those that lead nowhere are listed by note. "Show" opens the place; "Change to…" puts the nearest name in, in the open document, so that Ctrl+Z takes it back. */
import { exists } from "@tauri-apps/plugin-fs";
import { $ } from "../app/dom";
import { displayPath } from "../ai/project-reader";
import { view } from "../editor/editor-view";
import { EditorView } from "@codemirror/view";
import { scanMarkdownProject } from "../filesystem/markdown-project";
import { basename, isMarkdownPath } from "../filesystem/path-utils";
import { linkResolver, type SourceText } from "../graph/link-rename";
import { langText } from "../i18n/language";
import { shown } from "../privacy/incognito";
import { el, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { classifyLink } from "../writer/writer-model";
import { extractLinks, folderOf, hasSection, joinLinkPath, nearestFile, pathKey, relativeLink, withTarget, type BrokenLink } from "./broken-links-model";
import { documentState } from "./document-state";
import { showFileTab } from "./file-navigation";

const MAX_SHOWN = 2000, CHECKERS = 16;

/** Whether each path is there, asked a few at a time. */
async function existing(paths: readonly string[]): Promise<Set<string>> {
  const there = new Set<string>();
  let next = 0;
  const worker = async (): Promise<void> => { while (next < paths.length) { const path = paths[next++]; if (await exists(path).catch(() => false)) there.add(pathKey(path)); } };
  await Promise.all(Array.from({ length: Math.min(CHECKERS, paths.length) }, worker));
  return there;
}

/** The links of the notes of the open projects that lead nowhere. */
export async function findBrokenLinks(): Promise<BrokenLink[]> {
  const notes: SourceText[] = [];
  for (const root of documentState.projectRoots) notes.push(...await scanMarkdownProject(root));
  const visible = shown(notes, note => note.path), byKey = new Map(visible.map(note => [pathKey(note.path), note]));
  const resolve = linkResolver(visible), markdownPaths = visible.map(note => note.path);
  const found = visible.flatMap(note => extractLinks(note.text).map(link => ({ ...link, path: note.path })));
  const others = [...new Set(found.filter(link => link.kind === "file").map(link => { const target = classifyLink(link.target); return target.kind === "file" ? joinLinkPath(folderOf(link.path), target.path) : ""; }).filter(path => path && !byKey.has(pathKey(path))))];
  const there = await existing(others);
  const broken: BrokenLink[] = [];
  for (const link of found) {
    if (link.kind === "wiki") { if (!resolve(link.path, link.target)) broken.push({ ...link, problem: "note", fix: null }); continue; }
    const target = classifyLink(link.target);
    if (target.kind === "anchor") { if (target.id && !hasSection(byKey.get(pathKey(link.path))?.text ?? "", target.id)) broken.push({ ...link, problem: "section", fix: null }); continue; }
    if (target.kind !== "file") continue;
    const full = joinLinkPath(folderOf(link.path), target.path), note = byKey.get(pathKey(full));
    if (note) { if (target.section && !hasSection(note.text, target.section)) broken.push({ ...link, problem: "section", fix: null }); continue; }
    if (there.has(pathKey(full))) continue;
    const near = isMarkdownPath(full) ? nearestFile(full, markdownPaths) : null;
    const fix = near ? relativeLink(folderOf(link.path), near) + (target.section ? `#${link.target.split("#").slice(1).join("#")}` : "") : null;
    broken.push({ ...link, problem: "file", fix });
  }
  return broken;
}

const problemText = (link: BrokenLink): string => ({
  file: langText("nie ma pliku", "no such file"),
  section: langText("nie ma sekcji", "no such section"),
  note: langText("nie ma takiej sekcji ani notatki", "no such section or note"),
})[link.problem];

/** Opens the note of a link with its target selected. */
async function showLink(link: BrokenLink): Promise<boolean> {
  if (await showFileTab(link.path) !== "shown") { showToast(langText("Nie można otworzyć tej notatki.", "This note could not be opened.")); return false; }
  const line = view.state.doc.line(Math.min(link.line, view.state.doc.lines)), from = Math.min(line.from + link.column, line.to);
  view.dispatch({ selection: { anchor: from, head: Math.min(from + link.target.length, line.to) }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
  return true;
}

/** Puts the nearest name in place of the target, in the editor (it can be undone there, and is saved like any change). */
async function fixLink(link: BrokenLink): Promise<boolean> {
  if (!link.fix || !await showLink(link)) return false;
  const line = view.state.doc.line(Math.min(link.line, view.state.doc.lines)), next = withTarget(line.text, link.column, link.target, link.fix);
  if (next === null) { showToast(langText("Ten wiersz się zmienił; sprawdź linki jeszcze raz.", "This line has changed; check the links again.")); return false; }
  const from = line.from + link.column;
  view.dispatch({ changes: { from, to: from + link.target.length, insert: link.fix }, selection: { anchor: from, head: from + link.fix.length }, userEvent: "input.link-fix" });
  return true;
}

function linkRow(link: BrokenLink, close: () => void): HTMLElement {
  const row = el("div", "broken-link"), actions = el("span", "broken-link-actions");
  row.append(el("span", "broken-link-line", langText(`w. ${link.line}`, `l. ${link.line}`)), el("code", "", link.kind === "wiki" ? `[[${link.target}]]` : link.target), el("span", "broken-link-problem", problemText(link)), actions);
  if (link.fix) {
    const fix = textButton("plain-button", langText(`Popraw na ${basename(link.fix)}`, `Change to ${basename(link.fix)}`), () => void fixLink(link).then(done => {
      if (!done) return;
      fix.remove();
      row.classList.add("is-fixed");
      row.querySelector(".broken-link-problem")!.textContent = langText("poprawione, zapisz notatkę", "changed, save the note");
    }), "edit");
    actions.append(fix);
  }
  actions.append(textButton("plain-button", langText("Pokaż", "Show"), () => { close(); void showLink(link); }, "arrowRight"));
  return row;
}

function fileHeading(path: string): HTMLElement {
  const heading = el("h3", "broken-link-file", displayPath(path));
  heading.dataset.tooltip = path;
  return heading;
}

function draw(body: HTMLElement, title: HTMLElement, links: BrokenLink[], close: () => void): void {
  title.textContent = links.length ? langText(`Zepsute linki (${links.length})`, `Broken links (${links.length})`) : langText("Zepsute linki", "Broken links");
  if (!links.length) { body.replaceChildren(el("p", "muted", langText("Wszystkie linki prowadzą tam, gdzie trzeba.", "Every link leads where it should."))); return; }
  const groups = new Map<string, BrokenLink[]>();
  for (const link of links.slice(0, MAX_SHOWN)) groups.set(link.path, [...groups.get(link.path) ?? [], link]);
  body.replaceChildren(...[...groups].flatMap(([path, items]) => [fileHeading(path), ...items.map(link => linkRow(link, close))]));
  if (links.length > MAX_SHOWN) body.append(el("p", "muted", langText(`Pokazano pierwsze ${MAX_SHOWN}.`, `The first ${MAX_SHOWN} are shown.`)));
}

/** The dialog: it checks at once and shows what it found. */
export function openBrokenLinks(): void {
  if (!documentState.projectRoots.length) { showToast(langText("Najpierw dodaj folder projektu.", "Add a project folder first.")); return; }
  const dialog = el("dialog", "broken-links-dialog"), content = el("div", "dialog-content"), head = el("div", "broken-links-head"), title = el("div", "dialog-title", langText("Zepsute linki", "Broken links")), body = el("div", "broken-links-body");
  title.id = "brokenLinksTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  const close = (): void => dialog.close();
  head.append(title, textButton("plain-button", langText("Zamknij", "Close"), close, "close"));
  body.setAttribute("aria-live", "polite");
  body.setAttribute("aria-busy", "true");
  body.append(el("p", "muted", langText("Sprawdzam linki we wszystkich notatkach…", "Checking the links of all the notes…")));
  content.append(head, body);
  dialog.append(content);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  void findBrokenLinks().then(links => { body.removeAttribute("aria-busy"); if (dialog.isConnected) draw(body, title, links, close); }, error => { body.removeAttribute("aria-busy"); body.replaceChildren(el("p", "muted", `${langText("Nie udało się sprawdzić linków", "The links could not be checked")}: ${String(error)}`)); });
}

export function installBrokenLinks(): void {
  $("checkLinks").addEventListener("click", openBrokenLinks);
}
