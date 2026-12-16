/**
 * With several editor groups, a group can show its Markdown document as a page (rendered, as in the preview) instead of its source:
 * a program on one side and the page of a note on the other. The choice is the group's own (the "Preview" button in its strip) and is remembered with the groups.
 */
import { isMarkdownPath } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { decorateCodeBlocks, resolveLocalImages } from "../preview/code-blocks";
import { observeMermaid, renderMermaidBlock } from "../preview/mermaid";
import { resolveNoteEmbeds } from "../preview/note-embeds";
import { ensurePreviewFallbackRenderer } from "../preview/preview-fallback";
import { ICONS } from "../ui/icons";
import { documentState } from "./document-state";
import { groupsState, type EditorGroup } from "./groups-state";

/** What each page was last drawn from, so that it is drawn again only when its text or its document changed. */
const drawn = new WeakMap<EditorGroup, { text: unknown; tabId: string }>();
let onToggle: (group: EditorGroup) => void = () => undefined;

const tabOf = (group: EditorGroup) => documentState.tabs.find(tab => tab.id === group.activeTabId);
const isNote = (group: EditorGroup): boolean => { const tab = tabOf(group); return !!tab && isMarkdownPath(tab.path || tab.label); };

/** The group shows the page of its document now. */
export const showsPage = (group: EditorGroup): boolean => groupsState.groups.length > 1 && group.page === true && isNote(group);

function pageElement(group: EditorGroup): HTMLElement {
  if (!group.pageEl) {
    const page = document.createElement("div");
    page.className = "group-page markdown-body";
    page.tabIndex = 0;
    page.setAttribute("role", "document");
    const content = document.createElement("div");
    content.className = "preview-content";
    page.append(content);
    group.pageEl = page;
  }
  if (group.pageEl.parentElement !== group.el) group.el?.append(group.pageEl);
  return group.pageEl;
}

function draw(group: EditorGroup): void {
  const tab = tabOf(group), page = pageElement(group), text = group.view?.state.doc;
  if (!tab || !text) return;
  const last = drawn.get(group);
  if (last && last.text === text && last.tabId === tab.id) return;
  drawn.set(group, { text, tabId: tab.id });
  const content = page.querySelector<HTMLElement>(".preview-content")!;
  const renderer = ensurePreviewFallbackRenderer();
  content.innerHTML = renderer.render(text.toString(), {});
  const path = tab.path || null;
  resolveLocalImages(content, path);
  void resolveNoteEmbeds(content, path);
  decorateCodeBlocks(content);
  observeMermaid(content);
  for (const pre of Array.from(content.querySelectorAll<HTMLElement>("pre"))) if (pre.querySelector("code.language-mermaid")) void renderMermaidBlock(pre);
}

function toggleOf(group: EditorGroup): HTMLButtonElement {
  if (!group.pageToggle) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "group-page-toggle";
    button.insertAdjacentHTML("afterbegin", ICONS.note);
    button.addEventListener("click", () => {
      group.page = !group.page;
      onToggle(group);
      syncGroupPages();
      (group.page ? group.pageEl : group.view?.contentDOM)?.focus({ preventScroll: true });
    });
    group.pageToggle = button;
  }
  return group.pageToggle;
}

/** Shows the source or the page in every group, with the switch in each strip (only with several groups: one group follows the view mode). */
export function syncGroupPages(): void {
  const multi = groupsState.groups.length > 1;
  for (const group of groupsState.groups) {
    if (!group.el) continue;
    const page = showsPage(group), toggle = toggleOf(group), strip = group.list?.parentElement;
    if (strip && toggle.parentElement !== strip) group.list!.after(toggle);
    toggle.hidden = !multi || !isNote(group);
    toggle.setAttribute("aria-pressed", String(group.page === true));
    toggle.classList.toggle("selected", group.page === true);
    toggle.dataset.tooltip = group.page ? langText("Pokaż źródło w tej grupie", "Show the source in this group") : langText("Pokaż podgląd w tej grupie", "Show the preview in this group");
    toggle.setAttribute("aria-label", langText("Podgląd w tej grupie", "Preview in this group"));
    group.el.classList.toggle("shows-page", page);
    if (page) { pageElement(group).setAttribute("aria-label", langText("Podgląd dokumentu", "Preview of the document")); draw(group); }
  }
}

let pending = 0;
/** A text changed somewhere: the pages are drawn again a moment later (a page is never edited, but its file can change on disk). */
export function scheduleGroupPages(): void {
  if (groupsState.groups.length < 2 || pending) return;
  pending = window.setTimeout(() => { pending = 0; syncGroupPages(); }, 150);
}

/** `persist` is called after a group's switch was used (the groups remember it). */
export function setupGroupPages(persist: (group: EditorGroup) => void): void { onToggle = persist; }
