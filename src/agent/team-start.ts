/** On the "My team" page, before a session begins: the team it works as. The choice is remembered for the next session. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { menuButton, type MenuItem } from "../ui/menu-button";
import { problemText } from "./team-dialog";
import { teamProblems, type Team } from "./team-model";
import { teamById, teams } from "./team-store";

const TEAM_KEY = "typenova.agent.team";

/** The team chosen last, or null when none was. */
export function lastTeam(): string | null { try { return localStorage.getItem(TEAM_KEY) || null; } catch { return null; } }
export function rememberTeam(id: string | null): void { try { localStorage.setItem(TEAM_KEY, id ?? ""); } catch { /* it is just not remembered */ } }

export interface TeamStartHost {
  /** The chosen team; "" while none is chosen. */
  team: () => string;
  setTeam: (id: string) => void;
  openTeams: (id: string | null) => void;
}

/** How the team works, in a few words. */
export function teamSummary(team: Team): string {
  const names = team.members.map(member => member.name).join(", ");
  if (team.kind === "lead") return langText(`Kierownik: ${team.members.find(member => member.id === team.lead)?.name ?? "?"}. Członkowie: ${names}.`, `Lead: ${team.members.find(member => member.id === team.lead)?.name ?? "?"}. Members: ${names}.`);
  const steps = team.steps.map(step => team.members.find(member => member.id === step.member)?.name ?? "?").join(" → ");
  return langText(`Po kolei: ${steps}.`, `One after another: ${steps}.`);
}

export function teamStart(host: TeamStartHost): HTMLElement {
  const box = el("div", "team-start"), chosen = host.team();
  const team = chosen ? teamById(chosen) : undefined;
  const choose = el("button", "plain-button team-choose");
  choose.type = "button";
  choose.innerHTML = ICONS.team;
  choose.append(el("b", "", team ? team.name : teams().length ? langText("Wybierz zespół", "Choose a team") : langText("Utwórz pierwszy zespół", "Make your first team")));
  choose.insertAdjacentHTML("beforeend", ICONS.chevronDown);
  const items = (): (MenuItem | null)[] => [
    ...teams().map(item => ({ label: item.name || langText("Bez nazwy", "Without a name"), checked: item.id === chosen, run: () => host.setTeam(item.id) })),
    ...(teams().length ? [null] : []),
    { label: langText("Mój zespół: utwórz i ustaw zespoły…", "My team: make and set up teams…"), run: () => host.openTeams(team?.id ?? null) },
  ];
  box.append(menuButton(choose, langText("Zespół sesji", "Team of the session"), items));
  if (team) {
    const problems = teamProblems(team);
    box.append(el("p", problems.length ? "team-problems" : "muted", problems.length ? problems.map(problemText).join(" ") : teamSummary(team)));
    box.append(el("p", "muted", langText("Model wybrany pod polem wiadomości to domyślny model członków, którzy nie mają własnego.", "The model chosen under the message field is the default model of the members who have none of their own.")));
  }
  const edit = textButton("quiet-button", langText("Mój zespół…", "My team…"), () => host.openTeams(team?.id ?? null), "settings");
  edit.dataset.tooltip = langText("Tworzenie zespołów: członkowie, ich modele, instrukcje i uprawnienia oraz przepływ pracy", "Making teams: the members, their models, instructions and permissions, and the flow of the work");
  box.append(edit);
  return box;
}
