/** Documents opened only to be looked at: one click in the project tree (or a jump to a place in a file) shows a file in a preview tab, whose name is in italics; the next such file takes its place. A double click, an edit, a save or moving the tab makes it stay. Each group has at most one preview tab. */
import { langText } from "../i18n/language";
import { documentState, type DocumentTab } from "./document-state";
import { focusedGroup } from "./groups-state";

/** The preview tab of the group in use, which the next preview replaces. A document with unsaved changes is never one. */
export function previewTabInUse(): DocumentTab | undefined {
  const ids = focusedGroup()?.tabIds ?? [];
  return documentState.tabs.find(tab => tab.preview && !tab.dirty && ids.includes(tab.id));
}

/** Makes a preview tab stay. Returns whether it was one; the caller draws the tabs again (`keepTab` in `tabs.ts` does both). */
export function settlePreview(tab: DocumentTab | undefined): boolean {
  if (!tab?.preview) return false;
  tab.preview = false;
  return true;
}

/** What is added to the name of a preview tab for tooltips and screen readers (the italics alone say nothing to them). */
export const previewNote = (): string => langText("podgląd, kliknij dwukrotnie, aby zostawić otwarty", "preview, double-click to keep it open");
