/**
 * The loop of the agent: the conversation goes to the model, what it asks for is carried out, the results go back, until it has nothing more to ask for.
 * The conversation is only ever added to (its earlier parts are read from the cache of the service, and the thoughts of the model are tied to them); when it grows too long, it is summed up
 * and begins again with the summary. What the person sees stays whole.
 */
import { AiFailure } from "../ai/ai-client";
import { langText } from "../i18n/language";
import { addEntry, beginRun, changed, dropEntries, endRun, runOf, setStep, type Message, type Run } from "./agent-run";
import { agentModel, compactAt, contextOf, costOf, plainRequest, refusedExtra, requestBody, type AgentModel } from "./agent-model";
import { prepareKit } from "./kit";
import { commandShell, readContext, readFile, readWritten, Stopped, streamAnswer } from "./agent-backend";
import { runTool, seenKey, toolEntry, type Workplace } from "./agent-tools";
import { taskBlocks } from "./task-mention";
import { continued, filesNamed, listed, modeNote, slashOf, summaryOf, SUMMARY_REQUEST, systemPrompt, titleOf, withArguments, type ProjectContext } from "./context-model";
import { hooksFor, runHooks, sessionTools } from "./extras";
import { failureText } from "./failure-text";
import { knownModels } from "./models";
import type { Entry, Session, ToolEntry } from "./session-model";
import { answerText, keptBlocks, openCalls, repairHistory, stoppedBlocks, toolCalls, type Answer, type ApiMessage, type Block, type ToolCall } from "./stream-model";
import { helperTools, runsBeside, toolsFor } from "./tool-specs";

/** How long to wait before the service is asked again when it is busy. */
const WAITS_MS = [2000, 5000, 12_000, 30_000, 60_000];
const MAX_PAUSES = 10, MAX_CUT = 2, MAX_HELD = 5, HELPER_ROUNDS = 40;

const modelOf = (session: Session): AgentModel => agentModel(session.model, knownModels());
const textBlock = (text: string): Block => ({ type: "text", text });

/** Who wants to know what every answer of a session has used (the tokens of a goal). */
const usageListeners = new Set<(session: Session, usage: Answer["usage"]) => void>();
export const onUsage = (listener: (session: Session, usage: Answer["usage"]) => void): void => { usageListeners.add(listener); };

function count(session: Session, of: AgentModel, answer: Answer): void {
  session.cost += costOf(answer.model && answer.model !== of.id ? agentModel(answer.model, [...knownModels(), of]) : of, answer.usage);
  for (const listener of usageListeners) listener(session, answer.usage);
}

const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new Stopped(null)); }, { once: true });
});

/** Models for which the service did not take the extras of a request, since the program started. */
const withoutExtras = new Set<string>(), withoutThoughts = new WeakSet<object>();

/** Asks the model, and again after a while when the service is busy or the line broke. `restart` takes back what a broken answer had shown. */
async function askModel(run: Run, request: ReturnType<typeof requestBody>, onChange: (answer: Answer, index: number) => void, restart: () => void): Promise<Answer> {
  const { signal } = run.controller, model = String(request.body.model), of = agentModel(model, knownModels());
  let asked = withoutExtras.has(model) ? plainRequest(request, true) : request;
  for (let attempt = 0; ; attempt++) {
    try { return await streamAnswer(asked, signal, onChange, of, run.session.sampling ?? {}); } catch (error) {
      const extra = error instanceof AiFailure && error.kind === "bad_request" ? refusedExtra(error.message) : null;
      if (extra === "extra" && asked === request) { withoutExtras.add(model); asked = plainRequest(request, true); restart(); continue; }
      if (extra === "thought" && !withoutThoughts.has(asked)) { asked = plainRequest(request, false); withoutThoughts.add(asked); restart(); continue; }
      const passing = error instanceof AiFailure && ["rate_limit", "server", "connection"].includes(error.kind);
      if (!passing || attempt >= WAITS_MS.length) throw error;
      restart();
      const step = run.step;
      setStep(run, "waiting-service");
      await pause(WAITS_MS[attempt] * (.8 + Math.random() * .4), signal);
      setStep(run, step);
    }
  }
}

// ---- Showing an answer while it comes

class Display {
  private entries = new Map<number, string>();
  constructor(private readonly session: Session, private readonly progress: boolean) {}

  private find(index: number): Entry | undefined { const id = this.entries.get(index); return this.session.entries.find(entry => entry.id === id); }
  private put(index: number, entry: Entry): void { this.entries.set(index, entry.id); }

  show(answer: Answer, index: number): void {
    const block = answer.blocks[index];
    if (!block) return;
    const entry = this.find(index);
    if (block.type === "text" || block.type === "thinking") {
      const text = String((block.type === "text" ? block.text : block.thinking) ?? "");
      if (!text.trim()) return;
      if (!entry) { this.put(index, addEntry<Entry>(this.session, { kind: block.type === "text" || this.progress ? "text" : "thought", text } as Entry)); return; }
      if ("text" in entry) entry.text = text;
      changed(this.session, entry);
    } else if (block.type === "tool_use" || block.type === "server_tool_use") {
      const input = block.input as Record<string, unknown>;
      if (!entry) this.put(index, toolEntry(this.session, String(block.id), String(block.name), input));
      else if (entry.kind === "tool") { entry.input = input; changed(this.session, entry); }
    } else if (typeof block.tool_use_id === "string") this.finishWeb(block);
    else if (block.type === "fallback" && !entry) {
      const to = (block.to as { model?: string } | undefined)?.model ?? "", label = knownModels().find(item => item.id === to)?.label ?? to;
      this.put(index, addEntry<Entry>(this.session, { kind: "note", tone: "info", text: langText(`Wybrany model odmówił, dalej odpowiada ${label}.`, `The chosen model declined; ${label} carries on.`) } as Entry));
    }
  }

  /** A search or a page of the web: the service has carried it out itself. */
  private finishWeb(block: Block): void {
    const entry = this.session.entries.find((item): item is ToolEntry => item.id === block.tool_use_id && item.kind === "tool");
    if (!entry) return;
    const content = block.content as unknown;
    entry.state = Array.isArray(content) || !(content as { error_code?: string } | null)?.error_code ? "done" : "failed";
    if (Array.isArray(content)) entry.result = content.map(item => [item?.title, item?.url].filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
    changed(this.session, entry);
  }

  takeBack(): void { dropEntries(this.session, new Set(this.entries.values())); this.entries.clear(); }
}

// ---- What the person says

/** The message for the model: the pictures, the files it names, and a command or a skill in full. */
async function userBlocks(session: Session, context: ProjectContext, message: Message): Promise<Block[]> {
  const blocks: Block[] = message.images.map(image => ({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } }));
  const slash = slashOf(message.text), named = slash && listed(context).find(item => item.name === slash.name);
  let text = message.text;
  if (slash && named) {
    const body = await readWritten(session.folder, named.path);
    text = named.kind === "command" ? withArguments(body.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n?/, ""), slash.rest) : `Use the skill ${named.name} (from ${named.path}; files it names are beside it).\n\n${body}\n\n${slash.rest}`;
  }
  for (const path of filesNamed(message.text)) {
    try {
      const file = await readFile(session.folder, path, false);
      if (file.kind === "text") { session.seen[seenKey(session.folder, path)] = file.stamp; blocks.push(textBlock(`<file path="${path}">\n${file.text}</file>`)); }
      else if (file.kind === "folder") blocks.push(textBlock(`<folder path="${path}">\n${file.names.join("\n")}\n</folder>`));
      else blocks.push({ type: file.mediaType === "application/pdf" ? "document" : "image", source: { type: "base64", media_type: file.mediaType, data: file.data } });
    } catch { /* not a file of the folder: the words stay as they are */ }
  }
  for (const task of taskBlocks(message.text)) blocks.push(textBlock(task));
  if (session.toldMode !== session.mode) { blocks.push(textBlock(modeNote(session.mode))); session.toldMode = session.mode; }
  if (message.reminder) blocks.push(textBlock(message.reminder));
  blocks.push(textBlock(text.trim() || "(see above)"));
  return blocks;
}

function showMessage(session: Session, message: Message): void {
  if (!session.title && !session.named) session.title = titleOf(message.text) || langText("Obraz", "Picture");
  addEntry<Entry>(session, { kind: "user", text: message.text, files: filesNamed(message.text), images: message.images.length, ...(message.via ? { via: message.via } : {}) } as Entry);
}

/** The rules of the session, put together once. */
async function prepare(session: Session, context: ProjectContext, branch: string | null): Promise<void> {
  if (session.system) return;
  const [shell, { tools, silent }] = await Promise.all([commandShell(), sessionTools(session)]);
  session.extras = tools;
  for (const server of silent) addEntry<Entry>(session, { kind: "note", tone: "error", text: langText(`Serwer MCP nie odpowiada, sesja zaczyna się bez niego. ${server}`, `An MCP server does not answer; the session begins without it. ${server}`) } as Entry);
  session.system = systemPrompt(context, {
    folder: session.folder, platform: navigator.userAgent.includes("Windows") ? "Windows" : navigator.userAgent.includes("Mac") ? "macOS" : "Linux",
    shell: shell.kind === "powershell" ? "PowerShell" : shell.kind, date: new Date().toISOString().slice(0, 10), branch, web: session.web,
  });
}

// ---- Summing up

/** Has the conversation summed up and begins it again with the summary. `working`: the task goes on by itself afterwards. */
async function sumUp(run: Run, working: boolean): Promise<void> {
  const { session } = run, of = modelOf(session), before = session.context;
  setStep(run, "summing");
  const messages: ApiMessage[] = [...repairHistory(session.messages), { role: "user", content: [...openCalls(session.messages), textBlock(SUMMARY_REQUEST)] }];
  const request = requestBody({ model: of, effort: "low", system: session.system, tools: toolsFor(session.web, session.extras), messages, maxTokens: 24_000 });
  const answer = await askModel(run, request, () => undefined, () => undefined), summary = summaryOf(answerText(answer));
  count(session, of, answer);
  if (!summary) throw new AiFailure("api", langText("Nie udało się podsumować rozmowy.", "The conversation could not be summed up."));
  session.messages = [{ role: "user", content: [textBlock(continued(summary, working)), ...(working ? [textBlock(modeNote(session.mode))] : [])] }];
  session.seen = {};
  session.toldMode = working ? session.mode : null;
  session.context = (answer.usage.output_tokens ?? 0) + Math.round(session.system.length / 3.5);
  addEntry<Entry>(session, { kind: "note", tone: "info", text: langText(`Rozmowa była długa (${Math.round(before / 1000)} tys. tokenów), więc agent ją podsumował i pracuje dalej z podsumowaniem.`, `The conversation was long (${Math.round(before / 1000)}k tokens), so the agent summed it up and goes on with the summary.`) } as Entry);
}

// ---- Tools

/** The answers for calls that were not carried out. */
function leftOut(session: Session, calls: readonly ToolCall[], why: string): Block[] {
  for (const call of calls) {
    const entry = session.entries.find(item => item.id === call.id);
    if (entry?.kind === "tool") { entry.state = "failed"; changed(session, entry); }
  }
  return calls.map(call => ({ type: "tool_result", tool_use_id: call.id, is_error: true, content: why }));
}

/** Carries out everything the model asked for: what only looks side by side, the rest one after another. Every call gets an answer, also when the work is stopped in the middle. */
async function carryOut(place: Workplace, calls: readonly ToolCall[]): Promise<{ results: Block[]; stopped: boolean }> {
  const { session } = place.run, results = new Map<string, Block>();
  let stopped = false;
  const one = async (call: ToolCall): Promise<void> => {
    const entry = session.entries.find((item): item is ToolEntry => item.id === call.id && item.kind === "tool") ?? toolEntry(session, call.id, call.name, call.input);
    try {
      const result = await runTool(place, call, entry);
      results.set(call.id, { type: "tool_result", tool_use_id: call.id, content: result.content, ...(result.failed ? { is_error: true } : {}) });
    } catch (error) { if (!(error instanceof Stopped)) throw error; stopped = true; }
  };
  setStep(place.run, "working");
  for (let at = 0; at < calls.length && !stopped;) {
    let end = at + 1;
    while (runsBeside(calls[at].name) && end < calls.length && runsBeside(calls[end].name)) end++;
    await Promise.all(calls.slice(at, end).map(one));
    at = end;
  }
  const left = leftOut(session, calls.filter(call => !results.has(call.id)), "The person stopped the work before this was done.");
  return { results: calls.map(call => results.get(call.id) ?? left.find(block => block.tool_use_id === call.id)!), stopped };
}

/** A helper that reads and searches for the agent, in a conversation of its own. */
async function help(run: Run, context: ProjectContext, hooks: Workplace["hooks"], task: string, entry: ToolEntry): Promise<string> {
  const { session } = run, of = modelOf(session), messages: ApiMessage[] = [{ role: "user", content: [textBlock(task)] }];
  const system = `You look things up in a project for another agent. You can read and search, not change anything. Work in ${session.folder}; paths may be relative to it. Ask for everything that does not depend on another result in one go. Answer with what was asked, complete and brief, naming files and lines (path:line). Say so when you did not find something.`;
  let looked = 0;
  for (let round = 0; round < HELPER_ROUNDS; round++) {
    const answer = await askModel(run, requestBody({ model: of, effort: "low", system, tools: helperTools(), messages }), () => undefined, () => undefined), calls = toolCalls(answer);
    count(session, of, answer);
    messages.push({ role: "assistant", content: keptBlocks(answer) });
    if (answer.stop !== "tool_use" || !calls.length) return answerText(answer) || "The helper gave no answer.";
    const results = await Promise.all(calls.map(async call => {
      const shown: ToolEntry = { id: `${entry.id}-${call.id}`, kind: "tool", name: call.name, input: call.input, state: "running", result: "" };
      const result = await runTool({ run: { ...run, alone: true }, context, hooks, helper: () => Promise.resolve("") }, call, shown);
      return { type: "tool_result", tool_use_id: call.id, content: result.content, ...(result.failed ? { is_error: true } : {}) } as Block;
    }));
    looked += calls.length;
    entry.result = langText(`Sprawdzono ${looked} miejsc…`, `Looked in ${looked} places…`);
    changed(session, entry);
    messages.push({ role: "user", content: results });
  }
  return "The helper looked for too long and was stopped.";
}

// ---- A turn

/** What was written meanwhile goes along with the next message. */
async function takeQueue(run: Run, context: ProjectContext): Promise<Block[]> {
  const blocks: Block[] = [];
  for (const message of run.queue.splice(0)) blocks.push(textBlock("The person wrote this while you were at work:"), ...await userBlocks(run.session, context, message));
  return blocks;
}

/** One answer of the model and what follows from it. True when the turn goes on. */
async function step(run: Run, place: Workplace, state: { pauses: number; cut: number; held: number; container: string | null }): Promise<boolean> {
  const { session } = run, of = modelOf(session);
  // A session saved with a call of a server tool that never got its result is mended here, so that it can go on.
  session.messages = repairHistory(session.messages);
  if (session.context >= compactAt(of, session.contextSize)) await sumUp(run, true);
  setStep(run, "thinking");
  const display = new Display(session, of.tellsProgress);
  const request = requestBody({ model: of, effort: session.effort, system: session.system, tools: toolsFor(session.web, session.extras), messages: session.messages, container: state.container });
  let answer: Answer;
  try { answer = await askModel(run, request, (partial, index) => { display.show(partial, index); if (index >= 0) setStep(run, "writing"); }, () => display.takeBack()); } catch (error) {
    if (error instanceof Stopped && error.answer) { const kept = stoppedBlocks(error.answer); if (kept.length) session.messages.push({ role: "assistant", content: kept }); }
    throw error;
  }
  count(session, of, answer);
  session.context = contextOf(answer.usage) || session.context;
  state.container = answer.container ?? state.container;
  if (answer.stop === "refusal") {
    addEntry<Entry>(session, { kind: "note", tone: "error", text: `${langText("Model odmówił odpowiedzi. Zmień polecenie albo zacznij nową sesję.", "The model declined to answer. Put it in another way or begin a new session.")}${answer.declined ? ` (${answer.declined})` : ""}` } as Entry);
    return false;
  }
  const kept = keptBlocks(answer), calls = toolCalls(answer);
  if (kept.length) session.messages.push({ role: "assistant", content: kept });
  if (calls.length) {
    // Cut off by the length of the answer: the last call may be missing its end, so none of them runs.
    const { results, stopped } = answer.stop === "max_tokens" ? { results: leftOut(session, calls, "Your answer was cut off at its greatest length, so this did not run. Do it in smaller steps."), stopped: false } : await carryOut(place, calls);
    session.messages.push({ role: "user", content: [...results, ...(stopped ? [] : await takeQueue(run, place.context))] });
    if (stopped) throw new Stopped(null);
    return true;
  }
  if (answer.stop === "pause_turn" && ++state.pauses <= MAX_PAUSES) return true;
  if (answer.stop === "max_tokens" && ++state.cut <= MAX_CUT) { session.messages.push({ role: "user", content: [textBlock("Your answer was cut off at its greatest length. Go on from where it stopped.")] }); return true; }
  const more = await takeQueue(run, place.context);
  if (more.length) { session.messages.push({ role: "user", content: more }); return true; }
  // A hook may hold the agent at the end: it says what is still missing.
  const end = await runHooks(session, place.hooks, { event: "Stop", again: state.held > 0 });
  if (end.refused === null || ++state.held > MAX_HELD) return false;
  session.messages.push({ role: "user", content: [textBlock(`A hook of the person says that the work is not done: ${end.refused}`)] });
  return true;
}

/** How a turn of the agent ended: it finished, the person stopped it, or it failed. */
export type TurnEnd = "done" | "stopped" | "failed";
const turnListeners = new Set<(session: Session, end: TurnEnd) => void>();
/** Told after every turn of the agent, when the session is free again (not after summing up on request). */
export const onTurnEnd = (listener: (session: Session, end: TurnEnd) => void): void => { turnListeners.add(listener); };

/** Runs `work` as the work of a session and tells the person how it ended when it did not end well. `work` gives false when no turn of the agent took place. */
async function during(session: Session, work: (run: Run) => Promise<boolean | void>): Promise<void> {
  if (runOf(session.id)) return;
  const run = beginRun(session);
  let end: TurnEnd | null = "done";
  changed(session);
  try { if (await work(run) === false) end = null; } catch (error) {
    if (error instanceof Stopped) { end = "stopped"; addEntry<Entry>(session, { kind: "note", tone: "info", text: langText("Przerwano.", "Stopped.") } as Entry); }
    else { end = "failed"; console.warn("The agent stopped", error); addEntry<Entry>(session, { kind: "note", tone: "error", text: failureText(error), again: true } as Entry); }
  } finally {
    session.updated = Date.now();
    endRun(run);
  }
  if (end) for (const listener of turnListeners) listener(session, end);
}

async function turn(run: Run, context: ProjectContext, hooks: Workplace["hooks"]): Promise<void> {
  const place: Workplace = { run, context, hooks, helper: (task, entry) => help(run, context, hooks, task, entry) }, state = { pauses: 0, cut: 0, held: 0, container: null };
  while (await step(run, place, state)) { /* until there is nothing more to do */ }
}

/** Messages that are shown and did not get into the conversation yet (the folder could not be read): trying again begins with them. */
const unsent = new Map<string, { message: Message; branch: string | null }>();

async function begin(run: Run): Promise<boolean | void> {
  const { session } = run, waiting = unsent.get(session.id);
  // Copies of the person's own files left in the project by earlier versions are taken away before the files are read.
  await prepareKit(session.folder).catch(() => null);
  const [context, hooks] = await Promise.all([readContext(session.folder), hooksFor(session)]), open = openCalls(session.messages);
  if (waiting) {
    const first = !session.system, start = first ? await runHooks(session, hooks, { event: "SessionStart" }) : null, sent = await runHooks(session, hooks, { event: "UserPromptSubmit", prompt: waiting.message.text });
    if (sent.refused !== null) {
      unsent.delete(session.id);
      addEntry<Entry>(session, { kind: "note", tone: "error", text: langText(`Hook zatrzymał tę wiadomość: ${sent.refused}`, `A hook stopped this message: ${sent.refused}`) } as Entry);
      return false;
    }
    await prepare(session, context, waiting.branch);
    const said = [start?.context, sent.context].filter(Boolean).join("\n");
    session.messages.push({ role: "user", content: [...open, ...(said ? [textBlock(`<system-reminder>\nFrom the hooks of the person:\n${said}\n</system-reminder>`)] : []), ...await userBlocks(session, context, waiting.message)] });
    unsent.delete(session.id);
  } else if (open.length) session.messages.push({ role: "user", content: open });
  else if (session.messages[session.messages.length - 1]?.role !== "user") session.messages.push({ role: "user", content: [textBlock("Go on.")] });
  await turn(run, context, hooks);
}

/** Says something to the agent. While it is at work, the message is handed over at its next step. */
export function say(session: Session, message: Message, branch: string | null): Promise<void> {
  showMessage(session, message);
  const running = runOf(session.id);
  if (running) { running.queue.push(message); return Promise.resolve(); }
  unsent.set(session.id, { message, branch });
  return during(session, begin);
}

/** Goes on after a failure, with the conversation as it is. */
export const tryAgain = (session: Session): Promise<void> => during(session, begin);

/** Sums the conversation up because the person asked for it. */
export const compactNow = (session: Session): Promise<void> => during(session, async run => { if (session.messages.length) await sumUp(run, false); return false; });

// ---- Work that goes on by itself (a goal)

/** Asks the model once within a run, outside of the conversation and without tools; what it costs counts for the session. */
export async function askAside(run: Run, of: AgentModel, system: string, text: string): Promise<string> {
  const answer = await askModel(run, requestBody({ model: of, effort: "low", system, tools: [], messages: [{ role: "user", content: [textBlock(text)] }], maxTokens: 4000 }), () => undefined, () => undefined);
  count(run.session, of, answer);
  return answerText(answer);
}

/** Goes on without the person: `first` runs within the same work (a check) and gives what the model is to be told, or null to stop there. The words are not shown. */
export const goOnBy = (session: Session, first: (run: Run) => Promise<string | null>): Promise<void> => during(session, async run => {
  const told = await first(run);
  if (told === null) return false;
  await prepareKit(session.folder).catch(() => null);
  const [context, hooks] = await Promise.all([readContext(session.folder), hooksFor(session)]);
  const blocks = [...openCalls(session.messages), ...(session.toldMode !== session.mode ? [textBlock(modeNote(session.mode))] : []), textBlock(told)];
  session.toldMode = session.mode;
  session.messages.push({ role: "user", content: blocks });
  await turn(run, context, hooks);
  return true;
});
