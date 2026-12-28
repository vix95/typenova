/** The person's own teams of agents ("My team"): who is in a team, what each member may do, how the work goes between them, and what a run of the team has done so far. Pure: no DOM, no files. */
import { EFFORTS, parseSampling, type Effort, type Sampling } from "./agent-model.js";
import { validModelId } from "./provider-list.js";

/** What a member may do: read and search, also change files, or everything the main agent may, commands too. The questions for permission are the same in each. */
export type Access = "read" | "change" | "all";
export const ACCESSES: readonly Access[] = ["read", "change", "all"];

export interface Member {
  id: string;
  name: string;
  /** In a few words, what the member is for; the others see it. */
  role: string;
  instructions: string;
  /** Empty: the default model of the members, set in the session. */
  model: string;
  /** Empty: the effort of the session. */
  effort: Effort | "";
  /** 0: the size of the session. */
  contextSize: number;
  sampling: Sampling;
  access: Access;
}

/** "steps": the members work one after another, each gets what the ones before wrote. "lead": one member hands tasks to the others, also several at once. */
export type FlowKind = "steps" | "lead";

export interface Step {
  id: string;
  member: string;
  /** What the member is to do in this step. */
  task: string;
  /** Of a step that checks the work: the step it may send the work back to. */
  back: string | null;
}

export interface Team {
  id: string;
  name: string;
  members: Member[];
  kind: FlowKind;
  steps: Step[];
  /** The member who leads, in the flow "lead". */
  lead: string;
  /** How many times the work may be sent back, in all. */
  rounds: number;
  updated: number;
}

export const MAX_ROUNDS = 5, MAX_MEMBERS = 12, MAX_STEPS = 20;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, most = 20_000): string => (typeof value === "string" ? value.slice(0, most) : "");
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const validId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id);

export const newMember = (id: string, name: string, access: Access = "read"): Member => ({ id, name, role: "", instructions: "", model: "", effort: "", contextSize: 0, sampling: {}, access });

export const newTeam = (id: string, name: string, now: number): Team => ({ id, name, members: [], kind: "steps", steps: [], lead: "", rounds: 2, updated: now });

function parseMember(value: unknown): Member | null {
  if (!isRecord(value) || !validId(text(value.id))) return null;
  const model = text(value.model), effort = text(value.effort) as Effort;
  return {
    id: text(value.id), name: text(value.name, 80), role: text(value.role, 200), instructions: text(value.instructions), model: validModelId(model) ? model : "",
    effort: EFFORTS.includes(effort) ? effort : "", contextSize: count(value.contextSize), sampling: parseSampling(value.sampling), access: ACCESSES.includes(value.access as Access) ? value.access as Access : "read",
  };
}

function parseStep(value: unknown): Step | null {
  if (!isRecord(value) || !validId(text(value.id)) || !text(value.member)) return null;
  return { id: text(value.id), member: text(value.member), task: text(value.task), back: text(value.back) || null };
}

export function parseTeam(value: unknown): Team | null {
  if (!isRecord(value) || !validId(text(value.id))) return null;
  const members = (Array.isArray(value.members) ? value.members : []).map(parseMember).filter((member): member is Member => !!member).slice(0, MAX_MEMBERS);
  const steps = (Array.isArray(value.steps) ? value.steps : []).map(parseStep).filter((step): step is Step => !!step).slice(0, MAX_STEPS);
  return { id: text(value.id), name: text(value.name, 80), members, kind: value.kind === "lead" ? "lead" : "steps", steps, lead: text(value.lead), rounds: Math.min(MAX_ROUNDS, count(value.rounds)), updated: count(value.updated) };
}

export const parseTeams = (value: unknown): Team[] => (Array.isArray(value) ? value.map(parseTeam).filter((team): team is Team => !!team) : []);

/** What keeps a team from working, as codes the window puts into words. */
export type Problem = "no-name" | "no-members" | "no-steps" | "unknown-member" | "no-lead" | "back-ahead" | "lead-alone";

export function teamProblems(team: Team): Problem[] {
  const problems: Problem[] = [], known = new Set(team.members.map(member => member.id));
  if (!team.name.trim()) problems.push("no-name");
  if (!team.members.length) problems.push("no-members");
  if (team.kind === "steps") {
    if (!team.steps.length) problems.push("no-steps");
    if (team.steps.some(step => !known.has(step.member))) problems.push("unknown-member");
    if (team.steps.some((step, index) => step.back !== null && !team.steps.slice(0, index).some(earlier => earlier.id === step.back))) problems.push("back-ahead");
  } else {
    if (!known.has(team.lead)) problems.push("no-lead");
    else if (team.members.length < 2) problems.push("lead-alone");
  }
  return problems;
}

// ---- Templates

/** The words of a template in the language of the person. */
interface TemplateWords { name: string; members: { name: string; role: string; instructions: string; access: Access }[]; tasks: string[] }

const IDEA_CODE_REVIEW: Record<"pl" | "en", TemplateWords> = {
  pl: {
    name: "Pomysł → Kod → Recenzja",
    members: [
      { name: "Pomysłodawca", role: "wymyśla rozwiązanie i plan", instructions: "Przeczytaj, co trzeba, i zaproponuj jedno rozwiązanie: co zmienić, w których plikach i jak to sprawdzić. Nie zmieniaj plików.", access: "read" },
      { name: "Programista", role: "pisze kod według planu", instructions: "Wprowadź plan w życie małymi, dokładnymi zmianami, w stylu otaczającego kodu. Uruchom testy projektu, jeśli są.", access: "all" },
      { name: "Recenzent", role: "sprawdza zmiany", instructions: "Sprawdź zmiany: poprawność, przypadki brzegowe, testy, czytelność. Niczego nie zmieniaj, wskaż konkretne miejsca.", access: "read" },
    ],
    tasks: ["Zaproponuj rozwiązanie zadania.", "Wprowadź rozwiązanie z poprzedniego kroku.", "Sprawdź wprowadzone zmiany."],
  },
  en: {
    name: "Idea → Code → Review",
    members: [
      { name: "Thinker", role: "comes up with a solution and a plan", instructions: "Read what is needed and propose one solution: what to change, in which files and how to check it. Do not change files.", access: "read" },
      { name: "Coder", role: "writes the code to the plan", instructions: "Carry the plan out in small, exact changes, in the style of the code around them. Run the tests of the project when it has them.", access: "all" },
      { name: "Reviewer", role: "checks the changes", instructions: "Check the changes: correctness, edge cases, tests, readability. Change nothing, and name the exact places.", access: "read" },
    ],
    tasks: ["Propose a solution of the task.", "Carry out the solution of the step before.", "Check the changes that were made."],
  },
};

const LEAD_AND_THREE: Record<"pl" | "en", TemplateWords> = {
  pl: {
    name: "Kierownik i trzech specjalistów",
    members: [
      { name: "Kierownik", role: "dzieli pracę i składa wynik", instructions: "Podziel zadanie na części i przekaż je specjalistom, niezależne części naraz. Sprawdź, co oddali, i podsumuj wynik.", access: "read" },
      { name: "Analityk", role: "bada projekt i znajduje miejsca do zmiany", instructions: "Szukaj i czytaj. Odpowiadaj krótko, z nazwami plików i numerami linii.", access: "read" },
      { name: "Programista", role: "zmienia kod", instructions: "Wprowadzaj zmiany małymi, dokładnymi krokami, w stylu otaczającego kodu.", access: "all" },
      { name: "Tester", role: "pisze i uruchamia testy", instructions: "Dopisz testy do zmian i uruchom je. Powiedz dokładnie, co przeszło, a co nie.", access: "all" },
    ],
    tasks: [],
  },
  en: {
    name: "A lead and three specialists",
    members: [
      { name: "Lead", role: "divides the work and puts the result together", instructions: "Divide the task into parts and hand them to the specialists, independent parts at once. Check what they give back and sum the result up.", access: "read" },
      { name: "Analyst", role: "studies the project and finds the places to change", instructions: "Search and read. Answer briefly, with the names of files and the numbers of lines.", access: "read" },
      { name: "Coder", role: "changes the code", instructions: "Make the changes in small, exact steps, in the style of the code around them.", access: "all" },
      { name: "Tester", role: "writes and runs tests", instructions: "Add tests for the changes and run them. Say exactly what passed and what did not.", access: "all" },
    ],
    tasks: [],
  },
};

export type TemplateName = "idea-code-review" | "lead-and-three";
export const TEMPLATES: readonly TemplateName[] = ["idea-code-review", "lead-and-three"];
export const templateTitle = (name: TemplateName, language: "pl" | "en"): string => (name === "lead-and-three" ? LEAD_AND_THREE : IDEA_CODE_REVIEW)[language].name;

/** A new team made from a template. `id` makes the ids of the team, its members and steps. */
export function teamFromTemplate(name: TemplateName, language: "pl" | "en", id: () => string, now: number): Team {
  const words = (name === "lead-and-three" ? LEAD_AND_THREE : IDEA_CODE_REVIEW)[language];
  const members = words.members.map(item => ({ ...newMember(id(), item.name, item.access), role: item.role, instructions: item.instructions }));
  const team: Team = { ...newTeam(id(), words.name, now), members };
  if (name === "lead-and-three") return { ...team, kind: "lead", lead: members[0].id };
  const steps: Step[] = words.tasks.map((task, index) => ({ id: id(), member: members[index].id, task, back: null }));
  steps[2].back = steps[1].id;
  return { ...team, steps };
}

// ---- What a member may use

const READING = ["read_file", "find_files", "search_text", "use_skill", "explore", "update_todos", "ask_user", "take_screenshot"];
const CHANGING = ["edit_file", "write_file"];
const RUNNING = ["run_command", "command_output", "stop_command"];

/** Whether a member with `access` may use a tool. Tools of servers can do anything, so only "all" has them. A member never sets a loop. */
export function memberMay(access: Access, tool: string, isServerTool: boolean): boolean {
  if (isServerTool) return access === "all";
  if (READING.includes(tool) || tool === "delegate" || tool === "web_search" || tool === "web_fetch") return true;
  if (CHANGING.includes(tool)) return access !== "read";
  if (RUNNING.includes(tool)) return access === "all";
  return false;
}

/** What a member works with: its own choices where it has them, the session's where not. */
export function memberChoices<T extends { model: string; effort: Effort; contextSize: number; sampling: Sampling }>(member: Member, session: T): T {
  return { ...session, model: member.model || session.model, effort: member.effort || session.effort, contextSize: member.contextSize || session.contextSize, sampling: member.model ? member.sampling : session.sampling };
}

// ---- The words between the members

const ACCESS_WORDS: Record<Access, string> = { read: "You can read and search, not change files or run commands.", change: "You can read, search and change files, not run commands.", all: "You can read, search, change files and run commands." };

/** What a member is told in its rules, after the rules of the agent. */
export function memberRules(member: Member, team: Team): string {
  const others = team.members.filter(item => item.id !== member.id).map(item => `- ${item.name}${item.role ? `: ${item.role}` : ""}`).join("\n");
  const lead = team.kind === "lead" && team.lead === member.id;
  return [
    `# Your part in a team\nYou are ${member.name}, a member of the team "${team.name}"${member.role ? `, the one who ${member.role}` : ""}. ${ACCESS_WORDS[member.access]} The person sees your work and is asked for permission as usual.`,
    others ? `The others in the team:\n${others}` : "",
    lead ? "You lead: hand parts of the work to the others with the tool delegate, independent parts in one go, so that they work at once. Each knows only what you tell it, so give it everything it needs. When the work is done, sum up the result for the person." : "End your work with a short account of what you did and found: the next member and the person read it.",
    member.instructions.trim() ? `# Instructions of the person for you\n${member.instructions.trim()}` : "",
  ].filter(Boolean).join("\n\n");
}

export const VERDICT_RULE = "This step checks the work. End your answer with a line of its own: `VERDICT: PASS` when the work is good enough, or `VERDICT: SEND BACK` followed by what has to be done better.";

/** What a member is told in a step of the flow "steps". */
export function stepMessage(parts: { goal: string; step: Step; before: readonly { name: string; text: string }[]; feedback: string | null }): string {
  const earlier = parts.before.map(item => `<work member="${item.name}">\n${item.text.trim() || "(nothing written)"}\n</work>`).join("\n\n");
  return [
    `<task-of-the-person>\n${parts.goal.trim()}\n</task-of-the-person>`,
    earlier ? `What the members before you did:\n\n${earlier}` : "",
    parts.feedback ? `Your work was sent back by a check. What has to be done better:\n${parts.feedback.trim()}` : "",
    `Your step: ${parts.step.task.trim() || "Do your part of the task."}`,
    parts.step.back !== null ? VERDICT_RULE : "",
  ].filter(Boolean).join("\n\n");
}

/** The verdict at the end of a checking step. A check without one passes: the work is not held up by a missing line. */
export function readVerdict(answer: string): { pass: boolean; reason: string } {
  const lines = answer.trim().split(/\r?\n/);
  let at = lines.length - 1;
  while (at >= 0 && !/^\**VERDICT:/i.test(lines[at].trim())) at--;
  if (at < 0) return { pass: true, reason: "" };
  const line = lines[at].replace(/\*/g, "").trim(), back = /^VERDICT:\s*SEND\s*BACK/i.test(line);
  const reason = [line.replace(/^VERDICT:\s*(SEND\s*BACK|PASS)\s*[:\-]?\s*/i, ""), ...lines.slice(at + 1)].join("\n").trim();
  return { pass: !back, reason: back ? reason || answer.trim().slice(-2000) : "" };
}

/** Where the flow "steps" goes after step `at`: the next step, the step a check sent the work back to, or null at the end. */
export function nextStep(team: Team, at: number, verdict: { pass: boolean }, sentBack: number): { at: number | null; back: boolean } {
  const step = team.steps[at];
  if (step?.back !== null && step?.back !== undefined && !verdict.pass && sentBack < team.rounds) {
    const to = team.steps.findIndex(item => item.id === step.back);
    if (to >= 0 && to < at) return { at: to, back: true };
  }
  return { at: at + 1 < team.steps.length ? at + 1 : null, back: false };
}

// ---- A run of the team, as the session keeps it

export type StepState = "waiting" | "working" | "done" | "sent-back" | "failed";
export type TeamStatus = "idle" | "working" | "done" | "stopped" | "failed";

/** One line of the log of a run. `member` is the id of a member, or null for the team. */
export interface TeamLog { at: number; member: string | null; kind: "start" | "step" | "done" | "back" | "delegate" | "ask" | "fail" | "end"; text: string }

export interface TeamState {
  /** The team as it was when the session began: later changes of the team do not change a session at work. */
  team: Team;
  status: TeamStatus;
  /** The state of each step (flow "steps") or member (flow "lead"), by its id. */
  states: Record<string, StepState>;
  /** The member at work now, if any. */
  now: string[];
  log: TeamLog[];
  started: number;
  ended: number;
  /** Tokens read and written by all members together. */
  tokens: number;
  sentBack: number;
}

export const MAX_LOG = 500;

export const newTeamState = (team: Team): TeamState => ({ team, status: "idle", states: {}, now: [], log: [], started: 0, ended: 0, tokens: 0, sentBack: 0 });

export function parseTeamState(value: unknown): TeamState | null {
  if (!isRecord(value)) return null;
  const team = parseTeam(value.team);
  if (!team) return null;
  const statuses: TeamStatus[] = ["idle", "working", "done", "stopped", "failed"], states: StepState[] = ["waiting", "working", "done", "sent-back", "failed"];
  // Work that was going on when the program closed is shown as broken off.
  const status = statuses.includes(value.status as TeamStatus) ? value.status as TeamStatus : "idle";
  const kept = isRecord(value.states) ? Object.fromEntries(Object.entries(value.states).filter(([, state]) => states.includes(state as StepState)).map(([id, state]) => [id, state === "working" ? "failed" : state])) as Record<string, StepState> : {};
  const log = (Array.isArray(value.log) ? value.log : []).filter(isRecord).map(item => ({ at: count(item.at), member: text(item.member) || null, kind: text(item.kind) as TeamLog["kind"], text: text(item.text, 2000) })).slice(-MAX_LOG);
  return { team, status: status === "working" ? "stopped" : status, states: kept, now: [], log, started: count(value.started), ended: count(value.ended), tokens: count(value.tokens), sentBack: count(value.sentBack) };
}

/** Adds a line to the log; the oldest go when it is full. */
export function logLine(state: TeamState, line: TeamLog): void {
  state.log.push(line);
  if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG);
}

/** The last words a member wrote in its conversation, for the next one. */
export function lastWords(entries: readonly { kind: string; text?: string }[], most = 30_000): string {
  const at = entries.map(entry => entry.kind).lastIndexOf("user"), texts = entries.slice(at + 1).filter(entry => entry.kind === "text").map(entry => entry.text ?? "");
  const words = texts.join("\n\n").trim();
  return words.length > most ? `…${words.slice(-most)}` : words;
}
