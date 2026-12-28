/** `/loop` and `/goal`: what a command asks for, the time between the rounds of a loop, the transcript a goal is judged by, and the verdict of the check. Pure: no DOM, no timers. */
import type { Entry } from "./session-model.js";

export const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS, DAY_MS = 24 * HOUR_MS;
/** A loop ends by itself after this long, so that a forgotten one does not go on for ever. */
export const LOOP_LIFETIME_MS = 7 * DAY_MS;
/** Without a fixed interval the agent chooses the next round within these bounds. */
export const MIN_WAKE_MINUTES = 1, MAX_WAKE_MINUTES = 60;
/** A check that gives no clear answer this many times in a row ends the pursuit of the goal. */
export const MAX_UNCLEAR_CHECKS = 3;

export type LoopCommand = { kind: "status" } | { kind: "stop" } | { kind: "start"; every: number | null; prompt: string } | { kind: "empty" };
export type GoalCommand = { kind: "status" } | { kind: "clear" } | { kind: "set"; condition: string };

const UNIT = "s|secs?|seconds?|sek(?:und[ayę]?)?|m|mins?|minutes?|minut[aęy]?|h|hrs?|hours?|godz(?:in[aęy]?)?|godzin[aęy]?|d|days?|dni|dzie[nń]";

/** Milliseconds of a number of units; at least a minute, as the rounds are counted in minutes. */
function lengthOf(count: number, unit: string): number {
  const name = unit.toLowerCase();
  const each = /^(?:s|sec|sek)/.test(name) ? 1000 : /^(?:m)/.test(name) ? MINUTE_MS : /^(?:h|godz)/.test(name) ? HOUR_MS : DAY_MS;
  return Math.max(MINUTE_MS, Math.ceil(count * each / MINUTE_MS) * MINUTE_MS);
}

/** `/loop [interval] what to do [every interval]`: the interval before the prompt (`5m`) or after it (`every 2h`, `co 10 minut`); without one the agent chooses. Null when the text is not `/loop`. */
export function parseLoop(text: string): LoopCommand | null {
  const match = /^\/loop(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match) return null;
  let rest = (match[1] ?? "").trim(), every: number | null = null;
  if (!rest) return { kind: "status" };
  if (/^(?:stop|off|cancel|clear|zatrzymaj)$/i.test(rest)) return { kind: "stop" };
  const leading = new RegExp(`^(\\d+)\\s*(${UNIT})(?=\\s|$)`, "i").exec(rest);
  const trailing = new RegExp(`\\s*\\b(?:every|co)\\s+(?:(\\d+)\\s*)?(${UNIT})\\.?$`, "i").exec(rest);
  if (leading) { every = lengthOf(Number(leading[1]), leading[2]); rest = rest.slice(leading[0].length).trim(); }
  else if (trailing) { every = lengthOf(Number(trailing[1] ?? 1), trailing[2]); rest = rest.slice(0, trailing.index).trim(); }
  return rest ? { kind: "start", every, prompt: rest } : { kind: "empty" };
}

/** `/goal condition` sets it, `/goal` alone tells how it goes, `/goal clear` takes it away. Null when the text is not `/goal`. */
export function parseGoal(text: string): GoalCommand | null {
  const match = /^\/goal(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match) return null;
  const rest = (match[1] ?? "").trim();
  if (!rest) return { kind: "status" };
  return /^(?:clear|stop|off|cancel|wyczyść|usuń)$/i.test(rest) ? { kind: "clear" } : { kind: "set", condition: rest };
}

/** When a loop with a fixed interval begins its next round: on the grid of its first one, the first time after now (a round that took longer waits for the next place on the grid). */
export function nextRound(start: number, every: number, now: number): number {
  return start + (Math.floor(Math.max(0, now - start) / every) + 1) * every;
}

/** The minutes the agent asked to wait, within the bounds. */
export const wakeMinutes = (value: number): number => Math.min(MAX_WAKE_MINUTES, Math.max(MIN_WAKE_MINUTES, Math.round(value)));

/** An interval as a number and its unit, the largest that divides it. */
export function intervalParts(ms: number): { count: number; unit: "minute" | "hour" | "day" } {
  if (ms % DAY_MS === 0) return { count: ms / DAY_MS, unit: "day" };
  if (ms % HOUR_MS === 0) return { count: ms / HOUR_MS, unit: "hour" };
  return { count: Math.round(ms / MINUTE_MS), unit: "minute" };
}

// ---- The check of a goal

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function toolLine(entry: Extract<Entry, { kind: "tool" }>): string {
  const { input } = entry, what = text(input.command) || text(input.path) || text(input.pattern) || text(input.query) || text(input.url) || text(input.task) || JSON.stringify(input).slice(0, 200);
  const result = entry.result.trim().slice(-600);
  return `[tool ${entry.name}] ${what.split("\n")[0].slice(0, 300)} -> ${entry.state}${result ? `\n${result}` : ""}`;
}

/** What was said and done since the goal was set, as the check reads it: the person, the agent, the tools with the end of their results, the notes. The thoughts of the agent are left out; a long one keeps its end. */
export function transcriptOf(entries: readonly Entry[], max: number): string {
  const lines = entries.flatMap(entry => {
    switch (entry.kind) {
      case "user": return [`Person: ${entry.text}`];
      case "text": return [`Agent: ${entry.text}`];
      case "tool": return [toolLine(entry)];
      case "note": return [`(note: ${entry.text})`];
      default: return [];
    }
  });
  const all = lines.join("\n\n");
  return all.length <= max ? all : `(the earlier part is left out)\n${all.slice(all.length - max)}`;
}

export const JUDGE_RULES = `You check whether a goal has been reached, reading only the transcript of the work of a coding agent. You cannot run or open anything.
Answer with one line of JSON and nothing else: {"verdict": "met" | "not_met" | "impossible", "reason": "one or two sentences"}.
- "met": the transcript shows that the condition holds. Where the condition asks for something to be checked (tests that pass, a build), the transcript has to show that check and its result; a claim alone is not enough.
- "impossible": the transcript shows that it cannot be reached without the person (access that is missing, requirements that contradict each other, a decision only they can make). Say what is needed.
- "not_met": anything else. Say what is still missing, so that the agent knows what to do next.
Write the reason in the language of the condition.`;

export const judgeRequest = (condition: string, transcript: string): string => `<goal>\n${condition}\n</goal>\n\n<transcript>\n${transcript}\n</transcript>`;

export interface Verdict { state: "met" | "not_met" | "impossible"; reason: string }

/** The verdict in the answer of the check; null when it gives no clear one. */
export function readVerdict(answer: string): Verdict | null {
  for (const found of answer.match(/\{[^{}]*\}/g) ?? []) {
    try {
      const value = JSON.parse(found) as { verdict?: unknown; reason?: unknown };
      if (value.verdict === "met" || value.verdict === "not_met" || value.verdict === "impossible") return { state: value.verdict, reason: text(value.reason).trim() };
    } catch { /* not this one */ }
  }
  return null;
}

// ---- What the agent is told

export const goalReminder = (condition: string): string => `<system-reminder>
The person set a goal with /goal. Work until this condition holds: ${condition}
After each of your turns a separate check reads the transcript and decides whether it holds; until it does, you are asked to go on. Let the transcript show the evidence (the checks you ran and what came of them).
</system-reminder>`;

export const goalNotMet = (condition: string, reason: string): string => `<system-reminder>
The goal is not reached yet: ${condition}
The check of the transcript says: ${reason || "it gave no reason"}
Go on working toward it. When it holds, show it.
</system-reminder>`;

export const loopReminder = (every: number | null): string => every === null
  ? `<system-reminder>
This message comes from /loop without a fixed interval. Do this round of the work. When you have finished it, choose when the next round begins with schedule_wakeup (${MIN_WAKE_MINUTES} to ${MAX_WAKE_MINUTES} minutes): sooner while something is changing, later while nothing is. If the work is done for good and there is nothing left to watch, do not call it, and the loop ends.
</system-reminder>`
  : `<system-reminder>
This message comes from /loop: it is sent again every ${Math.round(every / MINUTE_MS)} minutes. Do this round of the work and finish; the next round comes by itself.
</system-reminder>`;
