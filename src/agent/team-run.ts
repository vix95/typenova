/**
 * A session of "My team" at work. Each member is an agent with a conversation of its own (kept in the session of the team), its own model, rules and tools,
 * and the same questions for permission as the main agent. In the flow "steps" the members work one after another and a check may send the work back;
 * in the flow "lead" one member hands parts of the work to the others with `delegate`, also several at once.
 */
import { newId } from "../app/data-store";
import { langText } from "../i18n/language";
import { addEntry, changed, isRunning, onSessionWork, setStep, stopRun, type Message, type Run } from "./agent-run";
import { agentModel, isOutsideModel, validContext, validEffort } from "./agent-model";
import { Stopped } from "./agent-backend";
import { onTurnEnd, onUsage, say, workOn, type TurnEnd } from "./agent-loop";
import { setDelegate, type ToolResult } from "./agent-tools";
import { titleOf } from "./context-model";
import { knownModels } from "./models";
import { saveSoon } from "./session-store";
import { newSession, type Entry, type Session, type ToolEntry } from "./session-model";
import { lastWords, logLine, memberChoices, memberRules, nextStep, readVerdict, stepMessage, type Member, type TeamLog } from "./team-model";

/** The session of the team of each member conversation that is known. */
const parents = new Map<string, Session>();
/** How the last turn of each member ended. */
const ends = new Map<string, TurnEnd>();
/** The work handed to one member waits for the work it has already. */
const chains = new Map<string, Promise<unknown>>();

type Listener = (team: Session, member: Session | null) => void;
const listeners = new Set<Listener>();
/** Told when the run of a team or the conversation of one of its members changed. */
export const onTeamWork = (listener: Listener): void => { listeners.add(listener); };

function tell(team: Session, member: Session | null = null): void {
  if (team.team) team.cost = Object.values(team.team.members).reduce((sum, item) => sum + item.cost, 0);
  for (const listener of listeners) listener(team, member);
  saveSoon(team);
}

function log(team: Session, member: Member | null, kind: TeamLog["kind"], text: string): void {
  if (!team.team) return;
  logLine(team.team, { at: Date.now(), member: member?.id ?? null, kind, text });
  tell(team);
}

/** The conversation of a member: the one it has in the session, or a new one with its own choices. */
export function memberSession(team: Session, member: Member): Session {
  const state = team.team!, known = state.members[member.id];
  if (known) { parents.set(known.id, team); return known; }
  const choices = memberChoices(member, team), of = agentModel(choices.model, knownModels());
  const session = newSession(newId(), team.folder, { model: choices.model, effort: validEffort(of, choices.effort), contextSize: validContext(of, choices.contextSize), mode: team.mode, web: team.web && !isOutsideModel(of), sampling: choices.sampling }, Date.now());
  Object.assign(session, { title: member.name, named: true, origin: team.origin, parent: team.id, member: { id: member.id, name: member.name, access: member.access, rules: memberRules(member, state.team), lead: state.team.kind === "lead" && state.team.lead === member.id } });
  state.members[member.id] = session;
  parents.set(session.id, team);
  return session;
}

/** The members of a team that is shown, so that their changes reach it also after a restart. */
export function knowMembers(team: Session): void {
  for (const member of Object.values(team.team?.members ?? {})) parents.set(member.id, team);
}

/** Has a member work on `text` and gives how its turn ended. Work handed to a member that is at work waits for it. */
function runMember(team: Session, member: Member, text: string, images: Message["images"] = []): Promise<TurnEnd> {
  const session = memberSession(team, member);
  const go = async (): Promise<TurnEnd> => {
    session.mode = team.mode;
    ends.delete(session.id);
    team.team!.now = [...new Set([...team.team!.now, member.id])];
    tell(team);
    await say(session, { text, images }, null);
    team.team!.now = team.team!.now.filter(id => id !== member.id);
    tell(team);
    return ends.get(session.id) ?? "failed";
  };
  const next = (chains.get(session.id) ?? Promise.resolve()).then(go, go);
  chains.set(session.id, next.catch(() => undefined));
  return next;
}

const stopped = (run: Run): void => { if (run.controller.signal.aborted) throw new Stopped(null); };

function failure(team: Session, member: Member, end: TurnEnd): never {
  log(team, member, end === "stopped" ? "end" : "fail", end === "stopped" ? langText(`${member.name}: przerwano`, `${member.name}: stopped`) : langText(`${member.name}: błąd, praca zespołu stoi`, `${member.name}: failed, the team stopped`));
  if (end === "stopped") throw new Stopped(null);
  throw new Error(langText(`${member.name} nie dokończył swojej części. Szczegóły są w jego rozmowie na tablicy zespołu.`, `${member.name} did not finish its part. The details are in its conversation on the board of the team.`));
}

/** What a member wrote, shown in the conversation of the team. */
const shownWork = (team: Session, member: Member, words: string): void => {
  addEntry<Entry>(team, { kind: "text", text: `**${member.name}**${member.role ? ` · ${member.role}` : ""}\n\n${words || langText("(nic nie napisał)", "(wrote nothing)")}` } as Entry);
};

async function runSteps(run: Run, goal: string, images: Message["images"]): Promise<void> {
  const team = run.session, state = team.team!, flow = state.team, work = new Map<string, { name: string; text: string }>();
  state.states = Object.fromEntries(flow.steps.map(step => [step.id, "waiting"]));
  let at: number | null = 0, feedback: string | null = null;
  while (at !== null) {
    stopped(run);
    const step = flow.steps[at], member = flow.members.find(item => item.id === step.member)!;
    state.states[step.id] = "working";
    log(team, member, "step", langText(`${member.name}: krok ${at + 1} z ${flow.steps.length}`, `${member.name}: step ${at + 1} of ${flow.steps.length}`));
    const before = flow.steps.slice(0, at).map(item => work.get(item.id)).filter((item): item is { name: string; text: string } => !!item);
    const end = await runMember(team, member, stepMessage({ goal, step, before, feedback }), at === 0 ? images : []);
    if (end !== "done") { state.states[step.id] = "failed"; failure(team, member, end); }
    const words = lastWords(memberSession(team, member).entries), verdict = step.back !== null ? readVerdict(words) : { pass: true, reason: "" };
    work.set(step.id, { name: member.name, text: words });
    shownWork(team, member, words);
    const next = nextStep(flow, at, verdict, state.sentBack);
    if (next.back && next.at !== null) {
      state.sentBack++;
      state.states[step.id] = "sent-back";
      for (const later of flow.steps.slice(next.at, at)) state.states[later.id] = "waiting";
      feedback = verdict.reason;
      log(team, member, "back", langText(`${member.name} odsyła pracę do kroku ${next.at + 1}: ${verdict.reason.slice(0, 200)}`, `${member.name} sends the work back to step ${next.at + 1}: ${verdict.reason.slice(0, 200)}`));
    } else {
      state.states[step.id] = "done";
      feedback = null;
      log(team, member, "done", langText(`${member.name}: gotowe`, `${member.name}: done`));
      if (!verdict.pass) addEntry<Entry>(team, { kind: "note", tone: "info", text: langText("Sprawdzenie nadal ma uwagi, ale zespół wykorzystał już wszystkie odesłania.", "The check still has remarks, but the team has used all its send-backs.") } as Entry);
    }
    at = next.at;
  }
}

async function runLead(run: Run, goal: string, images: Message["images"]): Promise<void> {
  const team = run.session, flow = team.team!.team, lead = flow.members.find(member => member.id === flow.lead)!;
  team.team!.states = Object.fromEntries(flow.members.map(member => [member.id, "waiting"]));
  team.team!.states[lead.id] = "working";
  log(team, lead, "step", langText(`${lead.name} prowadzi pracę`, `${lead.name} leads the work`));
  const end = await runMember(team, lead, `<task-of-the-person>\n${goal.trim()}\n</task-of-the-person>`, images);
  if (end !== "done") { team.team!.states[lead.id] = "failed"; failure(team, lead, end); }
  team.team!.states[lead.id] = "done";
  shownWork(team, lead, lastWords(memberSession(team, lead).entries));
  log(team, lead, "done", langText(`${lead.name}: gotowe`, `${lead.name}: done`));
}

/** `delegate` of the lead: the member works on the task and its words go back to the lead. */
async function delegated(run: Run, name: string, task: string, entry: ToolEntry): Promise<ToolResult> {
  const team = parents.get(run.session.id), flow = team?.team?.team;
  if (!team || !flow) return { content: "There is no team for this conversation.", failed: true };
  const wanted = name.trim().toLowerCase(), member = flow.members.find(item => item.name.trim().toLowerCase() === wanted || item.id === name);
  if (!member || member.id === flow.lead) return { content: `There is no member ${name} to hand work to. The members are: ${flow.members.filter(item => item.id !== flow.lead).map(item => item.name).join(", ")}.`, failed: true };
  const goal = team.entries.filter(item => item.kind === "user").pop();
  team.team!.states[member.id] = "working";
  log(team, member, "delegate", langText(`${run.session.member?.name ?? ""} → ${member.name}: ${task.slice(0, 200)}`, `${run.session.member?.name ?? ""} → ${member.name}: ${task.slice(0, 200)}`));
  entry.result = langText(`${member.name} pracuje…`, `${member.name} is at work…`);
  changed(run.session, entry);
  const end = await runMember(team, member, `${goal && goal.kind === "user" ? `<task-of-the-person>\n${goal.text}\n</task-of-the-person>\n\n` : ""}${run.session.member?.name ?? "The lead"} hands you this part:\n${task}`);
  if (run.controller.signal.aborted || end === "stopped") throw new Stopped(null);
  const words = lastWords(memberSession(team, member).entries);
  team.team!.states[member.id] = end === "done" ? "done" : "failed";
  log(team, member, end === "done" ? "done" : "fail", end === "done" ? langText(`${member.name}: oddał pracę`, `${member.name}: handed the work back`) : langText(`${member.name}: błąd`, `${member.name}: failed`));
  entry.result = words.slice(0, 6000);
  return end === "done" ? { content: words || "(The member wrote nothing.)" } : { content: `${member.name} did not finish: its work failed. ${words}`, failed: true };
}

/** The person gave the team a task: the flow runs as the work of the session. */
export function runTeam(team: Session, message: Message): Promise<void> {
  const state = team.team!;
  if (!team.title && !team.named) team.title = titleOf(message.text) || langText("Zespół", "Team");
  addEntry<Entry>(team, { kind: "user", text: message.text, files: [] as string[], images: message.images.length } as Entry);
  return workOn(team, async run => {
    setStep(run, "working");
    const members = (): Session[] => Object.values(state.members);
    const stopAll = (): void => { for (const member of members()) if (isRunning(member.id)) stopRun(member.id); };
    run.controller.signal.addEventListener("abort", stopAll, { once: true });
    Object.assign(state, { status: "working", started: Date.now(), ended: 0, sentBack: 0, now: [] });
    log(team, null, "start", langText(`Start: ${titleOf(message.text)}`, `Start: ${titleOf(message.text)}`));
    try {
      await (state.team.kind === "lead" ? runLead(run, message.text, message.images) : runSteps(run, message.text, message.images));
      state.status = "done";
      log(team, null, "end", langText("Zespół skończył pracę", "The team has finished"));
    } catch (error) {
      state.status = error instanceof Stopped || run.controller.signal.aborted ? "stopped" : "failed";
      if (state.status === "stopped") stopAll();
      throw error instanceof Stopped || !run.controller.signal.aborted ? error : new Stopped(null);
    } finally {
      state.ended = Date.now();
      state.now = [];
      tell(team);
    }
  });
}

/** Once, from the page: what members do reaches the session of their team. */
export function installTeams(): void {
  setDelegate(delegated);
  onTurnEnd((session, end) => { if (session.parent) ends.set(session.id, end); });
  onUsage((session, usage) => {
    const team = parents.get(session.id);
    if (team?.team) team.team.tokens += (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  });
  onSessionWork((session, entry) => {
    const team = session.parent ? parents.get(session.id) : undefined;
    if (!team) return;
    if (entry?.kind === "tool" && entry.state === "waiting" && team.team && !team.team.log.some(line => line.kind === "ask" && line.text.endsWith(`#${entry.id}`))) logLine(team.team, { at: Date.now(), member: session.member?.id ?? null, kind: "ask", text: langText(`${session.member?.name ?? ""} czeka na Twoją zgodę #${entry.id}`, `${session.member?.name ?? ""} waits for your permission #${entry.id}`) });
    tell(team, session);
  });
}
