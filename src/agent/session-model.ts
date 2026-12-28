/** A session of the agent: its settings, the conversation as the service has it, and what the person sees of it. Pure: no DOM, no files. */
import { agentModel, AGENT_MODELS, DEFAULT_CONTEXT, parseSampling, validContext, validEffort, type Effort, type Sampling } from "./agent-model.js";
import { validModelId } from "./provider-list.js";
import { MODES, type Mode } from "./permission-model.js";
import type { ApiMessage } from "./stream-model.js";
import type { ExtraTool } from "./extras-model.js";
import type { Todo } from "./tool-specs.js";
import { ACCESSES, parseTeamState, type Access, type TeamState } from "./team-model.js";

export interface DiffSummary { added: number; removed: number }

/** One thing in the conversation as it is shown. The list of them only grows; summing the conversation up for the model takes nothing away from it. */
export type Entry =
  | { id: string; kind: "user"; text: string; files: string[]; images: number; /** Sent by a /loop or a /goal. */ via?: "loop" | "goal" }
  | { id: string; kind: "text"; text: string }
  | { id: string; kind: "thought"; text: string }
  | { id: string; kind: "tool"; name: string; input: Record<string, unknown>; state: "running" | "waiting" | "done" | "failed" | "refused"; result: string; /** Of a change: the file and the lines that differ. */ path?: string; rows?: DiffRow[]; diff?: DiffSummary }
  | { id: string; kind: "note"; tone: "info" | "error"; text: string; /** The turn can be tried again. */ again?: boolean };
export type ToolEntry = Extract<Entry, { kind: "tool" }>;

/** A file the agent has changed: what it held before the first change. */
export interface ChangedFile { before: string | null; stamp: string }

export interface Session {
  id: string;
  title: string;
  /** The person gave the name; it is not made from the first message. */
  named: boolean;
  folder: string;
  created: number;
  updated: number;
  model: string;
  effort: Effort;
  contextSize: number;
  mode: Mode;
  web: boolean;
  /** How the words are chosen, for models of services that let it be set. */
  sampling: Sampling;
  /** The rules, put together with the first message and the same from then on. */
  system: string;
  messages: ApiMessage[];
  entries: Entry[];
  todos: Todo[];
  /** Tokens in the conversation now, and dollars spent so far. */
  context: number;
  cost: number;
  changes: Record<string, ChangedFile>;
  /** The state in which the model has last seen each file. */
  seen: Record<string, string>;
  /** The way of working the model was told last. */
  toldMode: Mode | null;
  /** The tools of servers, set with the first message. */
  extras: ExtraTool[];
  /** Of a session that works in a copy of the repository: where the copy was made from. */
  origin: { repo: string; copy: string; folder: string; branch: string } | null;
  /** Of a session of "My team": the team, its run, and the conversation of each member by its id. Null: the session is a coder. */
  team: SessionTeam | null;
  /** Of the conversation of a member inside a session of a team: who it is and what it is told. */
  member: MemberPart | null;
  /** Of the conversation of a member: the id of the session of its team. */
  parent: string | null;
}

export interface SessionTeam extends TeamState { members: Record<string, Session> }
export interface MemberPart { id: string; name: string; access: Access; /** Its part in the team, put after the rules of the agent. */ rules: string; lead: boolean }

/** The folder the person chose, also when the work goes on in a copy of it. */
export const homeOf = (session: Session): string => session.origin?.folder ?? session.folder;

/** What the list of sessions shows without opening them. */
export interface SessionHead { id: string; title: string; folder: string; created: number; updated: number; cost: number; /** A session of "My team". Not known yet (undefined) in a list kept before 0.5.230. */ team?: boolean }

export interface Choices { model: string; effort: Effort; contextSize: number; mode: Mode; web: boolean; sampling: Sampling }
export const defaultChoices = (): Choices => ({ model: AGENT_MODELS[0].id, effort: AGENT_MODELS[0].effort, contextSize: DEFAULT_CONTEXT, mode: "ask", web: true, sampling: {} });

export const newSession = (id: string, folder: string, choices: Choices, now: number): Session => ({
  id, title: "", named: false, folder, created: now, updated: now, ...choices, system: "", messages: [], entries: [], todos: [], context: 0, cost: 0, changes: {}, seen: {}, toldMode: null, extras: [], origin: null, team: null, member: null, parent: null,
});

export const headOf = (session: Session): SessionHead => ({ id: session.id, title: session.title, folder: homeOf(session), created: session.created, updated: session.updated, cost: session.cost, team: !!session.team });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const amount = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);
export const validId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id);

export function parseChoices(value: unknown): Choices {
  const fallback = defaultChoices();
  if (!isRecord(value)) return fallback;
  // A model the service has got since the program was made is kept; what it takes is known once the list has come.
  const model = validModelId(text(value.model)) ? text(value.model) : fallback.model, of = agentModel(model);
  return {
    model, effort: validEffort(of, text(value.effort)), contextSize: validContext(of, amount(value.contextSize) || fallback.contextSize),
    mode: MODES.includes(value.mode as Mode) ? value.mode as Mode : fallback.mode, web: value.web !== false, sampling: parseSampling(value.sampling),
  };
}

/** A session read from its file. What was running when the program was closed is shown as broken off. Null when the file is not one. */
export function parseSession(raw: string): Session | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  return sessionOf(value);
}

function memberOf(value: unknown): MemberPart | null {
  if (!isRecord(value) || !text(value.id)) return null;
  return { id: text(value.id), name: text(value.name), access: ACCESSES.includes(value.access as Access) ? value.access as Access : "read", rules: text(value.rules), lead: value.lead === true };
}

function teamOf(value: unknown): SessionTeam | null {
  const state = parseTeamState(value);
  if (!state || !isRecord(value)) return null;
  const members: Record<string, Session> = {};
  for (const [id, member] of Object.entries(isRecord(value.members) ? value.members : {})) { const session = sessionOf(member); if (session?.member) members[id] = session; }
  return { ...state, members };
}

function sessionOf(value: unknown): Session | null {
  if (!isRecord(value) || !validId(text(value.id)) || !text(value.folder) || !Array.isArray(value.messages) || !Array.isArray(value.entries)) return null;
  const entries = (value.entries as Entry[]).filter(entry => isRecord(entry) && typeof entry.id === "string").map(entry => (entry.kind === "tool" && (entry.state === "running" || entry.state === "waiting") ? { ...entry, state: "failed" as const } : entry));
  return {
    id: text(value.id), title: text(value.title), named: value.named === true, folder: text(value.folder), created: amount(value.created), updated: amount(value.updated), ...parseChoices(value),
    system: text(value.system), messages: value.messages as ApiMessage[], entries, todos: Array.isArray(value.todos) ? value.todos as Todo[] : [], context: amount(value.context), cost: amount(value.cost),
    changes: isRecord(value.changes) ? value.changes as Record<string, ChangedFile> : {}, seen: isRecord(value.seen) ? value.seen as Record<string, string> : {}, toldMode: MODES.includes(value.toldMode as Mode) ? value.toldMode as Mode : null,
    extras: Array.isArray(value.extras) ? value.extras as ExtraTool[] : [], origin: isRecord(value.origin) ? value.origin as Session["origin"] : null,
    team: teamOf(value.team), member: memberOf(value.member), parent: text(value.parent) || null,
  };
}

export function parseHeads(raw: string): SessionHead[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter(isRecord).filter(item => validId(text(item.id)) && text(item.folder)).map(item => ({ id: text(item.id), title: text(item.title), folder: text(item.folder), created: amount(item.created), updated: amount(item.updated), cost: amount(item.cost), ...(typeof item.team === "boolean" ? { team: item.team } : {}) }));
  } catch { return []; }
}

/** The sessions by folder: the folder that was worked in last comes first, and in it the newest session. */
export function groupHeads(heads: readonly SessionHead[]): { folder: string; heads: SessionHead[] }[] {
  const groups = new Map<string, SessionHead[]>();
  for (const head of [...heads].sort((a, b) => b.updated - a.updated)) {
    const key = head.folder.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), head]);
  }
  return [...groups.values()].map(list => ({ folder: list[0].folder, heads: list }));
}

// ---- Differences

export interface DiffRow { kind: "same" | "del" | "add" | "gap"; text: string; line: number }
const MAX_CELLS = 3_000_000;

/** The middle of two lists of lines that are the same at the beginning and the end. */
function middleRows(before: readonly string[], after: readonly string[], first: number): DiffRow[] {
  const rows: DiffRow[] = [];
  const del = (i: number): void => { rows.push({ kind: "del", text: before[i], line: first + i }); };
  const add = (j: number): void => { rows.push({ kind: "add", text: after[j], line: first + j }); };
  if (before.length * after.length > MAX_CELLS) { before.forEach((_, i) => del(i)); after.forEach((_, j) => add(j)); return rows; }
  const width = after.length + 1, table = new Uint32Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i--) for (let j = after.length - 1; j >= 0; j--) table[i * width + j] = before[i] === after[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  let i = 0, j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) { rows.push({ kind: "same", text: after[j], line: first + j }); i++; j++; }
    else if (j >= after.length || (i < before.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) del(i++);
    else add(j++);
  }
  return rows;
}

const linesOf = (value: string): string[] => { if (!value) return []; const lines = value.replace(/\r\n/g, "\n").split("\n"); if (lines[lines.length - 1] === "") lines.pop(); return lines; };

/** The lines that differ with a few around them; `gap` stands for the ones left out. The number is the one the line has in the new text (of a line that went away: in the old one). */
export function diffRows(before: string | null, after: string | null, context = 3): DiffRow[] {
  const a = linesOf(before ?? ""), b = linesOf(after ?? "");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const rows: DiffRow[] = [
    ...b.slice(Math.max(0, head - context), head).map((value, index) => ({ kind: "same" as const, text: value, line: Math.max(0, head - context) + index + 1 })),
    ...middleRows(a.slice(head, a.length - tail), b.slice(head, b.length - tail), head + 1),
    ...b.slice(b.length - tail, b.length - tail + context).map((value, index) => ({ kind: "same" as const, text: value, line: b.length - tail + index + 1 })),
  ];
  const near = rows.map((_, index) => rows.slice(Math.max(0, index - context), index + context + 1).some(row => row.kind !== "same"));
  const shown: DiffRow[] = [];
  rows.forEach((row, index) => { if (near[index]) shown.push(row); else if (shown.length && shown[shown.length - 1].kind !== "gap") shown.push({ kind: "gap", text: "", line: 0 }); });
  return shown[shown.length - 1]?.kind === "gap" ? shown.slice(0, -1) : shown;
}

export const countRows = (rows: readonly DiffRow[]): DiffSummary => ({ added: rows.filter(row => row.kind === "add").length, removed: rows.filter(row => row.kind === "del").length });

/** A path as it is shown: without the folder of the session. */
export function shortPath(folder: string, path: string): string {
  const base = folder.replace(/\\/g, "/").replace(/\/+$/, ""), full = path.replace(/\\/g, "/");
  return full.toLowerCase().startsWith(`${base.toLowerCase()}/`) ? full.slice(base.length + 1) : full;
}
