/** On the Code page, before a session begins: the agent works as a coder or as one of the person's teams, and which. The choice is remembered for the next session. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { menuButton, type MenuItem } from "../ui/menu-button";
import { problemText } from "./team-dialog";
import { teamProblems, type Team } from "./team-model";
import { teamById, teams } from "./team-store";

const TEAM_KEY = "typenova.agent.team";

/** The team a new session begins with, or null for a coder. */
export function lastTeam(): string | null { try { return localStorage.getItem(TEAM_KEY) || null; } catch { return null; } }
export function rememberTeam(id: string | null): void { try { localStorage.setItem(TEAM_KEY, id ?? ""); } catch { /* it is just not remembered */ } }

export interface TeamStartHost {
  /** The chosen team; "" while the team mode is on and no team is chosen; null for a coder. */
  team: () => string | null;
  setTeam: (id: string | null) => void;
  openTeams: (id: string | null) => void;
}

/** How the team works, in a few words. */
export function teamSummary(team: Team): string {
  const names = team.members.map(member => member.name).join(", ");
  if (team.kind === "lead") return langText(`Kierownik: ${team.members.find(member => member.id === team.lead)?.name ?? "?"}. Członkowie: ${names}.`, `Lead: ${team.members.find(member => member.id === team.lead)?.name ?? "?"}. Members: ${names}.`);
  const steps = team.steps.map(step => team.members.find(member => member.id === step.member)?.name ?? "?").join(" → ");
  return langText(`Po kolei: ${steps}.`, `One after another: ${steps}.`);
}

function modeSwitch(host: TeamStartHost): HTMLElement {
  const box = el("div", "team-kinds");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", langText("Tryb agenta", "Mode of the agent"));
  const coder = textButton("", langText("Koder", "Coder"), () => host.setTeam(null), "code");
  const team = textButton("", langText("Mój zespół", "My team"), () => { if (host.team() === null) host.setTeam(lastTeam() ?? teams()[0]?.id ?? ""); }, "team");
  coder.setAttribute("aria-pressed", String(host.team() === null));
  team.setAttribute("aria-pressed", String(host.team() !== null));
  coder.dataset.tooltip = langText("Jeden agent czyta, zmienia pliki i uruchamia polecenia", "One agent reads, changes files and runs commands");
  team.dataset.tooltip = langText("Twój zespół agentów dzieli się pracą według przepływu, który ustawisz", "Your team of agents shares the work by the flow you set");
  box.append(coder, team);
  return box;
}

export function teamStart(host: TeamStartHost): HTMLElement {
  const box = el("div", "team-start"), chosen = host.team();
  box.append(modeSwitch(host));
  if (chosen === null) return box;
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
