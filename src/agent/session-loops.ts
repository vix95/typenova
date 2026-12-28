/**
 * `/loop` and `/goal` at work. A loop sends its prompt now and again: every fixed interval (on the grid of its first round), or when the agent chose with schedule_wakeup.
 * A round whose time comes while the session is at work begins when the work ends. A goal is checked after every turn of the agent by a separate model that reads
 * only the transcript; until it holds, the agent is told what is missing and goes on. Both belong to the session and end with the program.
 */
import { langText } from "../i18n/language";
import { addEntry, isRunning, setStep, type Run } from "./agent-run";
import { askAside, goOnBy, onTurnEnd, onUsage, say, type TurnEnd } from "./agent-loop";
import { agentModel, isOutsideModel } from "./agent-model";
import { goalNotMet, goalReminder, intervalParts, JUDGE_RULES, judgeRequest, LOOP_LIFETIME_MS, loopReminder, MAX_UNCLEAR_CHECKS, MINUTE_MS, nextRound, readVerdict, transcriptOf } from "./loop-model";
import { goalOf, loopOf, loopsChanged, putGoal, putLoop, type Goal, type Loop } from "./loop-state";
import { knownModels } from "./models";
import type { Entry, Session } from "./session-model";

const MAX_TRANSCRIPT = 120_000;

const note = (session: Session, text: string, tone: "info" | "error" = "info"): void => { addEntry<Entry>(session, { kind: "note", tone, text } as Entry); };

export function intervalText(every: number | null): string {
  if (every === null) return langText("agent sam wybiera czas", "the agent chooses the time");
  const { count, unit } = intervalParts(every);
  const pl = { minute: "min", hour: "godz.", day: count === 1 ? "dzień" : "dni" }[unit], en = { minute: "min", hour: count === 1 ? "hour" : "hours", day: count === 1 ? "day" : "days" }[unit];
  return langText(`co ${count} ${pl}`, `every ${count} ${en}`);
}

export const clockText = (time: number): string => new Date(time).toLocaleTimeString(document.documentElement.lang || "en", { hour: "2-digit", minute: "2-digit" });
const minutesSince = (time: number): number => Math.max(0, Math.round((Date.now() - time) / MINUTE_MS));

// ---- The loop

function round(session: Session, loop: Loop): void {
  loop.due = false;
  loop.inRound = true;
  loop.next = null;
  loop.wake = null;
  loop.roundStart = Date.now();
  loop.rounds++;
  loopsChanged(session.id);
  void say(session, { text: loop.prompt, images: [], via: "loop", reminder: loopReminder(loop.every) }, null);
}

/** The time of a round has come: it begins now, or when the work of the session ends. */
function ring(session: Session, loop: Loop): void {
  if (loopOf(session.id) !== loop) return;
  if (isRunning(session.id)) { loop.due = true; loopsChanged(session.id); return; }
  round(session, loop);
}

function plan(session: Session, loop: Loop, at: number): void {
  if (at - loop.started > LOOP_LIFETIME_MS) { stopLoop(session, langText("Pętla wygasła po 7 dniach.", "The loop expired after 7 days.")); return; }
  loop.next = at;
  window.clearTimeout(loop.timer);
  loop.timer = window.setTimeout(() => ring(session, loop), Math.max(0, at - Date.now()));
  loopsChanged(session.id);
}

/** After a round: when the next one begins. */
function afterRound(session: Session, loop: Loop, end: TurnEnd): void {
  loop.inRound = false;
  if (end === "stopped") { stopLoop(session, langText("Pętla zatrzymana, bo przerwano jej rundę.", "The loop is stopped, as its round was stopped.")); return; }
  if (loop.every !== null) { plan(session, loop, nextRound(loop.roundStart, loop.every, Date.now())); return; }
  if (!loop.wake) { stopLoop(session, langText("Agent nie wyznaczył kolejnej rundy, więc pętla się skończyła.", "The agent did not set another round, so the loop has ended.")); return; }
  plan(session, loop, Date.now() + loop.wake.minutes * MINUTE_MS);
}

/** Begins a loop in the session, in the place of one that was there; its first round begins now. */
export function startLoop(session: Session, every: number | null, prompt: string): void {
  if (loopOf(session.id)) note(session, langText("Poprzednia pętla tej sesji została zastąpiona.", "The earlier loop of this session was replaced."));
  const now = Date.now(), loop: Loop = { prompt, every, started: now, roundStart: now, rounds: 0, inRound: false, due: false, next: null, timer: 0, wake: null };
  putLoop(session.id, loop);
  note(session, langText(`Pętla ${intervalText(every)}: ${prompt}. Zatrzymasz ją przez /loop stop albo w nagłówku sesji.`, `A loop ${intervalText(every)}: ${prompt}. Stop it with /loop stop or in the head of the session.`));
  ring(session, loop);
}

export function stopLoop(session: Session, why = langText("Pętla zatrzymana.", "The loop is stopped.")): boolean {
  if (!loopOf(session.id)) return false;
  putLoop(session.id, null);
  note(session, why);
  return true;
}

export function tellLoop(session: Session): boolean {
  const loop = loopOf(session.id);
  if (!loop) return false;
  const when = loop.inRound ? langText("runda trwa", "a round is going on") : loop.due ? langText("następna runda po obecnej pracy", "the next round after the work now") : loop.next ? langText(`następna runda o ${clockText(loop.next)}`, `next round at ${clockText(loop.next)}`) : "";
  note(session, langText(`Pętla ${intervalText(loop.every)}: ${loop.prompt}. Rundy: ${loop.rounds}, od ${minutesSince(loop.started)} min, ${when}.`, `A loop ${intervalText(loop.every)}: ${loop.prompt}. Rounds: ${loop.rounds}, for ${minutesSince(loop.started)} min, ${when}.`));
  return true;
}

// ---- The goal

/** The cheapest Claude model of the account checks the goal of a Claude session; a session with a model of another service (perhaps one on this computer) is checked by its own model, so the transcript goes nowhere else. */
function judgeModel(session: Session) {
  const own = agentModel(session.model, knownModels());
  return isOutsideModel(own) ? own : knownModels().find(item => /haiku/i.test(item.id)) ?? own;
}

/** Checks the goal and gives what the agent is to be told when it does not hold yet; null when the work stops here. */
async function check(session: Session, goal: Goal, run: Run): Promise<string | null> {
  setStep(run, "checking");
  const answer = await askAside(run, judgeModel(session), JUDGE_RULES, judgeRequest(goal.condition, transcriptOf(session.entries.slice(goal.fromEntry), MAX_TRANSCRIPT)));
  if (goalOf(session.id) !== goal) return null;
  const verdict = readVerdict(answer), turns = langText(`${goal.turns} tur, ${minutesSince(goal.since)} min`, `${goal.turns} turns, ${minutesSince(goal.since)} min`);
  if (!verdict) {
    if (++goal.unclear >= MAX_UNCLEAR_CHECKS) { putGoal(session.id, null); note(session, langText("Sprawdzenie celu kilka razy nie dało jasnej odpowiedzi, więc cel został zdjęty.", "The check of the goal gave no clear answer several times, so the goal was taken away."), "error"); return null; }
    goal.reason = "";
    return goalNotMet(goal.condition, "");
  }
  goal.unclear = 0;
  goal.reason = verdict.reason;
  if (verdict.state === "met") { putGoal(session.id, null); note(session, langText(`Cel osiągnięty (${turns}): ${verdict.reason}`, `The goal is reached (${turns}): ${verdict.reason}`)); return null; }
  if (verdict.state === "impossible") { putGoal(session.id, null); note(session, langText(`Cel nie do osiągnięcia bez Ciebie: ${verdict.reason}`, `The goal cannot be reached without you: ${verdict.reason}`), "error"); return null; }
  note(session, langText(`Cel jeszcze nie osiągnięty: ${verdict.reason} Agent pracuje dalej.`, `The goal is not reached yet: ${verdict.reason} The agent goes on.`));
  loopsChanged(session.id);
  return goalNotMet(goal.condition, verdict.reason);
}

/** Sets the goal of the session, in the place of one that was there, and begins working toward it. */
export function setGoal(session: Session, condition: string): void {
  if (goalOf(session.id)) note(session, langText("Poprzedni cel tej sesji został zastąpiony.", "The earlier goal of this session was replaced."));
  putGoal(session.id, { condition, since: Date.now(), fromEntry: session.entries.length, turns: 0, tokens: 0, reason: "", unclear: 0 });
  void say(session, { text: condition, images: [], via: "goal", reminder: goalReminder(condition) }, null);
}

export function clearGoal(session: Session): boolean {
  if (!goalOf(session.id)) return false;
  putGoal(session.id, null);
  note(session, langText("Cel zdjęty.", "The goal is taken away."));
  return true;
}

export function tellGoal(session: Session): boolean {
  const goal = goalOf(session.id);
  if (!goal) return false;
  const tokens = new Intl.NumberFormat(document.documentElement.lang || "en").format(goal.tokens);
  note(session, langText(
    `Cel: ${goal.condition}. Od ${minutesSince(goal.since)} min, tur: ${goal.turns}, tokenów: ${tokens}.${goal.reason ? ` Ostatnie sprawdzenie: ${goal.reason}` : ""}`,
    `Goal: ${goal.condition}. For ${minutesSince(goal.since)} min, turns: ${goal.turns}, tokens: ${tokens}.${goal.reason ? ` Last check: ${goal.reason}` : ""}`,
  ));
  return true;
}

// ---- After every turn

/** A round that came while the session was at work begins once it is free. */
function startDue(session: Session): void {
  const loop = loopOf(session.id);
  if (loop?.due && !isRunning(session.id)) round(session, loop);
}

function turnEnded(session: Session, end: TurnEnd): void {
  const goal = goalOf(session.id), loop = loopOf(session.id);
  if (loop?.inRound) afterRound(session, loop, end);
  if (goal) {
    goal.turns++;
    loopsChanged(session.id);
    // A turn that was stopped or failed waits for the person; their next message goes on toward the goal.
    if (end === "done") { void goOnBy(session, run => check(session, goal, run)).then(() => startDue(session)); return; }
  }
  startDue(session);
}

/** The session is gone: so are its loop and its goal. */
export function forgetLoops(sessionId: string): void {
  putLoop(sessionId, null);
  putGoal(sessionId, null);
}

export function installSessionLoops(): void {
  onTurnEnd(turnEnded);
  onUsage((session, usage) => {
    const goal = goalOf(session.id);
    if (goal) goal.tokens += (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.output_tokens ?? 0);
  });
}
