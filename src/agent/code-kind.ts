/** The two pages of the agent: "Code" shows the sessions of the coder, "My team" those of the person's teams. They are one view, moved into the page in use; what differs between them is here. */
import { $ } from "../app/dom";
import { langText } from "../i18n/language";
import type { SessionHead } from "./session-model";

export type CodeKind = "code" | "team";
export const CODE_KINDS: readonly CodeKind[] = ["code", "team"];

export const kindOf = (session: { team?: unknown }): CodeKind => (session.team ? "team" : "code");

/** The page, its button and its count in the side panel. */
export const PLACES: Record<CodeKind, { element: string; button: string; count: string }> = {
  code: { element: "codePage", button: "sidebarCodeTab", count: "codeCount" },
  team: { element: "teamPage", button: "sidebarTeamTab", count: "teamCount" },
};

/** Where the session that was shown last on the page is remembered. */
export const lastKey = (kind: CodeKind): string => (kind === "team" ? "typenova.agent.last-team" : "typenova.agent.last");

export interface KindTexts { page: string; list: string; welcome: string; about: string; waits: (title: string) => string; finished: (title: string) => string }

export function kindTexts(kind: CodeKind): KindTexts {
  if (kind === "team") return {
    page: langText("Mój zespół: praca zespołu agentów", "My team: the work of a team of agents"),
    list: langText("Sesje zespołów", "Sessions of the teams"),
    welcome: langText("Nad czym pracuje zespół?", "What is the team to work on?"),
    about: langText("Zespół agentów dzieli się pracą według przepływu, który ustawisz. Każdy członek ma własną rolę, model, instrukcje i uprawnienia.", "A team of agents shares the work by the flow you set. Every member has a role, a model, instructions and permissions of its own."),
    waits: title => langText(`Zespół czeka na Twoją decyzję: ${title}`, `The team waits for your decision: ${title}`),
    finished: title => langText(`Zespół skończył: ${title}`, `The team has finished: ${title}`),
  };
  return {
    page: langText("Kod: praca z agentem", "Code: working with the agent"),
    list: langText("Sesje agenta", "Sessions of the agent"),
    welcome: langText("Co robimy?", "What shall we do?"),
    about: langText("Agent czyta projekt, zmienia pliki i uruchamia polecenia w wybranym folderze. Korzysta z Twoich instrukcji (CLAUDE.md), umiejętności i poleceń.", "The agent reads the project, changes files and runs commands in the folder you choose. It uses your instructions (CLAUDE.md), skills and commands."),
    waits: title => langText(`Agent czeka na Twoją decyzję: ${title}`, `The agent waits for your decision: ${title}`),
    finished: title => langText(`Agent skończył: ${title}`, `The agent has finished: ${title}`),
  };
}

/** The counts beside "Code" and "My team": "waits" when a session of the page waits for the person, else how many are at work. */
export function drawCounts(heads: readonly SessionHead[], waiting: (id: string) => boolean, running: (id: string) => boolean): void {
  for (const kind of CODE_KINDS) {
    const mine = heads.filter(head => kindOf(head) === kind), waits = mine.some(head => waiting(head.id)), works = mine.filter(head => running(head.id)).length, badge = $(PLACES[kind].count);
    badge.textContent = waits ? langText("czeka", "waits") : works ? String(works) : "";
    badge.classList.toggle("is-waiting", waits);
  }
}
