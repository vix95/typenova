/** Shared mutable state of the active document session: tabs, paths, dirty flag and revisions. */
import { EditorState } from "@codemirror/state";
import type { TextFormat } from "../filesystem/text-codec";
import type { ViewPosition } from "./session";
import { readPreferenceFlag } from "../settings/preferences";

export type DocumentTab = { id: string; path: string | null; label: string; state: EditorState; savedText: string; dirty: boolean; viewPosition?: ViewPosition | null; /** The empty document that stands in when none is open (see `empty-workspace.ts`); it is not shown as a tab. */ placeholder?: boolean; /** Opened only to be looked at: its name is in italics and the next such document takes its place (see `preview-tab.ts`). */ preview?: boolean; /** Encoding, byte order mark and line endings the file has on disk. */ format?: TextFormat };
export const OPEN_SESSION_STORAGE_KEY = "typenova.openSession.v1";
export const showWelcomeWhenNoSession = readPreferenceFlag("typenova.showWelcomeWhenNoSession");
export const documentState = {
  tabs: [] as DocumentTab[],
  activeTabId: "" as string,
  tabSequence: 1 as number,
  startupSessionReady: false as boolean,
  performanceMode: false as boolean,
  currentPath: null as string | null,
  /** First open folder, or null. Kept for code that works with one folder; see `projectRoots` for the whole tree. */
  projectRoot: null as string | null,
  /** Every folder shown in the project tree, in order. */
  projectRoots: [] as string[],
  untitledLabel: (showWelcomeWhenNoSession ? "Welcome.md" : "Untitled.md") as string,
  savedText: "" as string,
  dirty: false as boolean,
  docRevision: 0 as number,
};
