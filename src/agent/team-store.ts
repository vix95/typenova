/** The person's teams of agents, kept in one file of the application data ("agent-teams"). They belong to the person, not to a project, and go with the export of the configuration. */
import { createStore } from "../app/data-store";
import { parseTeams, type Team } from "./team-model";

const store = createStore<Team[]>("agent-teams", () => [], raw => parseTeams(raw));

export const teamsReady = store.ready;
export const teams = (): readonly Team[] => store.get();
export const teamById = (id: string): Team | undefined => store.get().find(team => team.id === id);
export const onTeamsChanged = store.onChange;

/** Keeps a team: a new one at the end, a known one in its place. */
export function saveTeam(team: Team): void {
  const list = store.get(), at = list.findIndex(item => item.id === team.id), kept = { ...team, updated: Date.now() };
  store.set(at < 0 ? [...list, kept] : list.map((item, index) => (index === at ? kept : item)));
}

export const deleteTeam = (id: string): void => store.set(store.get().filter(team => team.id !== id));

/** Puts back the teams as they were: "Cancel" of the window of the teams. */
export const restoreTeams = (list: readonly Team[]): void => store.set(structuredClone([...list]));
