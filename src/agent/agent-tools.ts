/** What happens when the model asks for a tool: the input is checked, the person is asked where that is needed, the tool runs, and its result goes back to the model and into the conversation that is shown. */
import { documentState } from "../documents/document-state";
import { sameSessionPath } from "../documents/session";
import { langText } from "../i18n/language";
import { addEntry, askPerson, changed, setStaying, type Run } from "./agent-run";
import { commandOutput, editFile, findFiles, OUTSIDE, readFile, readWritten, runCommand, searchText, Stopped, stopCommand, takeScreenshot, writeFile, type Change, type ReadResult } from "./agent-backend";
import { listed, modeNote, type ProjectContext } from "./context-model";
import { agentModel } from "./agent-model";
import { callServer, isServerOn, runHooks } from "./extras";
import { scheduleWake } from "./loop-state";
import { mediaBlock, shrinkPicture } from "./media";
import { knownModels } from "./models";
import { serverResult, type ExtraTool, type Hook } from "./extras-model";
import { changeVerdict, commandVerdict, isCatastrophic, isGrave, ruleFor, SCREEN_RULE, screenVerdict } from "./permission-model";
import { rulesOf, setRules } from "./session-store";
import { countRows, diffRows, homeOf, shortPath, type Session, type ToolEntry } from "./session-model";
import type { Block, ToolCall } from "./stream-model";
import { isTool, questionsOf, wrongInput, type Todo, type ToolName } from "./tool-specs";
import { memberMay } from "./team-model";

export interface ToolResult { content: string | Block[]; failed?: boolean }
export interface Workplace { run: Run; context: ProjectContext; hooks: readonly Hook[]; /** Hands a question to a helper that only reads. */ helper: (task: string, entry: ToolEntry) => Promise<string> }

const MAX_SHOWN = 6000, MAX_ROWS = 400, DEFAULT_SECONDS = 120, LIVE_MS = 120;
const failed = (content: string): ToolResult => ({ content, failed: true });
const refused = (what: string, note?: string): ToolResult => failed(`The person declined ${what}. Do not try it again in another way.${note ? ` They wrote: ${note}` : " Carry on without it if you can; otherwise say what you need it for."}`);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const number = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);

/** One path for a file however the model writes it, to remember in which state it was seen. */
export function seenKey(folder: string, path: string): string {
  const full = /^(?:[A-Za-z]:)?[\\/]/.test(path) ? path : `${folder}/${path}`, parts: string[] = [];
  for (const part of full.replace(/\\/g, "/").split("/")) { if (part === "..") parts.pop(); else if (part && part !== ".") parts.push(part); }
  return parts.join("/").toLowerCase();
}

/** Runs `work` in the folder; when the path lies outside of it, asks the person and runs it again. Null when they said no. */
async function mayLeave<T>(run: Run, entry: ToolEntry, path: string, trusted: boolean, work: (outside: boolean) => Promise<T>): Promise<T | null> {
  // Looking anywhere is free in the "full" mode.
  try { return await work(trusted || run.session.mode === "full"); } catch (error) {
    if (String(error) !== OUTSIDE) throw error;
    const decision = await askPerson(run, entry, { kind: "outside", path });
    return decision.allow ? work(true) : null;
  }
}

/** The files that belong to a skill may be read wherever the skill is. */
function ofSkill(place: Workplace, path: string): boolean {
  const wanted = seenKey(place.run.session.folder, path);
  return listed(place.context).some(item => item.kind === "skill" && wanted.startsWith(`${seenKey("", item.path).replace(/\/skill\.md$/, "")}/`));
}

// ---- Looking

async function readContent(session: Session, path: string, result: ReadResult): Promise<ToolResult> {
  if (result.kind === "folder") return { content: result.names.join("\n") || "(empty folder)" };
  if (result.kind === "media") return { content: [await mediaBlock(agentModel(session.model, knownModels()), path, result.mediaType, result.data)] };
  session.seen[seenKey(session.folder, path)] = result.stamp;
  if (!result.total) return { content: "(empty file)" };
  return { content: result.to < result.total || result.from > 1 ? `${result.text}\n(lines ${result.from}-${result.to} of ${result.total})` : result.text };
}

async function look(place: Workplace, name: ToolName, input: Record<string, unknown>, entry: ToolEntry): Promise<ToolResult> {
  const { run } = place, { folder } = run.session, path = text(input.path);
  if (name === "read_file") {
    const result = await mayLeave(run, entry, path, ofSkill(place, path), outside => readFile(folder, path, outside, number(input.offset), number(input.limit)));
    if (!result) return refused(`reading ${path}`);
    entry.result = result.kind === "text" ? langText(`${result.to - result.from + 1} wierszy`, `${result.to - result.from + 1} lines`) : result.kind === "folder" ? langText(`${result.names.length} pozycji`, `${result.names.length} items`) : result.mediaType;
    return await readContent(run.session, path, result);
  }
  const trusted = path !== "" && ofSkill(place, `${path}/x`);
  if (name === "find_files") {
    const found = await mayLeave(run, entry, path, trusted, outside => findFiles(folder, text(input.pattern), path || null, outside));
    if (!found) return refused(`looking in ${path}`);
    entry.result = found.files.slice(0, 100).join("\n");
    return { content: found.files.length ? `${found.files.join("\n")}${found.total > found.files.length ? `\n(${found.total} files in all; narrow the pattern to see the others)` : ""}` : "No files found." };
  }
  const request = { pattern: text(input.pattern), path: path || undefined, glob: text(input.files) || undefined, ignoreCase: input.ignore_case === true, namesOnly: input.names_only === true, context: number(input.context) ?? 0, limit: number(input.limit) };
  const found = await mayLeave(run, entry, path, trusted, outside => searchText(folder, request, outside));
  if (!found) return refused(`searching in ${path}`);
  entry.result = found.text.slice(0, MAX_SHOWN);
  return { content: found.matches ? `${found.text}(${found.matches} found in ${found.files} files${found.cut ? "; there are more, narrow the search to see them" : ""})` : "Nothing found." };
}

// ---- Changing files

const unsaved = (path: string): boolean => documentState.tabs.some(tab => tab.dirty && sameSessionPath(tab.path, path));
const UNSAVED = "The person has this file open with changes that are not saved, so it was not changed. Ask them to save or discard those changes first.";

function showChange(session: Session, entry: ToolEntry, change: Change): void {
  const rows = diffRows(change.before, change.after);
  entry.path = change.path;
  entry.rows = rows.slice(0, MAX_ROWS);
  entry.diff = countRows(rows);
  changed(session, entry);
}

async function change(place: Workplace, name: ToolName, input: Record<string, unknown>, entry: ToolEntry): Promise<ToolResult> {
  const { run } = place, { session } = run, path = text(input.path), key = seenKey(session.folder, path);
  const work = (outside: boolean, tryOnly: boolean): Promise<Change> => {
    const request = { root: session.folder, path, seen: session.seen[key] ?? null, outside, tryOnly };
    return name === "write_file" ? writeFile(request, text(input.text)) : editFile(request, { old: text(input.old_text), new: text(input.new_text), all: input.replace_all === true });
  };
  let outside = false;
  let planned: Change;
  try { planned = await work(false, true); } catch (error) {
    if (String(error) !== OUTSIDE) throw error;
    outside = true;
    planned = await work(true, true);
  }
  const verdict = changeVerdict(shortPath(session.folder, planned.path), session.mode, outside);
  if (verdict === "deny") return failed(session.mode === "plan" ? "Planning only: nothing is changed until the person has approved the plan (present_plan)." : "The inside of .git is not changed by hand.");
  if (planned.before === planned.after) return { content: "The file already holds this text." };
  showChange(session, entry, planned);
  if (unsaved(planned.path)) return failed(UNSAVED);
  if (verdict === "ask") {
    const decision = await askPerson(run, entry, { kind: "change", outside });
    if (!decision.allow) return refused(`this change of ${path}`, decision.note);
    if (decision.always && session.mode !== "full") session.mode = "edits";
    if (unsaved(planned.path)) return failed(UNSAVED);
  }
  const done = await work(outside, false);
  session.changes[done.path] = { before: session.changes[done.path] ? session.changes[done.path].before : done.before, stamp: done.stamp };
  session.seen[key] = done.stamp;
  return { content: done.before === null ? "The file was made." : `Changed (${entry.diff?.added ?? 0} lines added, ${entry.diff?.removed ?? 0} removed).` };
}

// ---- Commands

function outcome(result: { output: string; code: number | null; timedOut: boolean; stopped: boolean }, seconds: number): ToolResult {
  const output = result.output.trimEnd() || "(no output)";
  if (result.timedOut) return failed(`${output}\n(ended after ${seconds} seconds; set seconds higher, or background for something that goes on)`);
  if (result.stopped) return failed(`${output}\n(stopped by the person)`);
  return { content: `${output}\n(exit code ${result.code ?? "unknown"})`, failed: result.code !== 0 };
}

async function command(place: Workplace, input: Record<string, unknown>, entry: ToolEntry): Promise<ToolResult> {
  const { run } = place, { session } = run, line = text(input.command), seconds = Math.min(number(input.seconds) || DEFAULT_SECONDS, 1800);
  const verdict = commandVerdict(line, session.mode, rulesOf(homeOf(session)));
  if (verdict === "deny") return failed("Planning only: run nothing but commands that look (ls, cat, git status, git diff, git log).");
  if (verdict === "ask") {
    const rule = ruleFor(line), decision = await askPerson(run, entry, { kind: "command", command: line, rule, grave: isGrave(line) || isCatastrophic(line) });
    if (!decision.allow) return refused("this command", decision.note);
    if (decision.always && rule) setRules(homeOf(session), [...rulesOf(homeOf(session)), rule]);
  }
  let shown = "", timer = 0;
  const live = (more: string): void => {
    shown = (shown + more).slice(-MAX_SHOWN);
    timer ||= window.setTimeout(() => { timer = 0; if (entry.state === "running") { entry.result = shown; changed(session, entry); } }, LIVE_MS);
  };
  const stop = (): void => { void stopCommand(entry.id).catch(() => undefined); };
  run.controller.signal.addEventListener("abort", stop, { once: true });
  try {
    const result = await runCommand({ id: entry.id, root: session.folder, command: line, seconds, background: input.background === true }, live);
    if (run.controller.signal.aborted) throw new Stopped(null);
    entry.result = result.output.slice(-MAX_SHOWN).trimEnd();
    if (!result.running) return outcome(result, seconds);
    setStaying(session, entry.id, true);
    return { content: `It is running in the background with the id ${entry.id}. So far it printed:\n${result.output.trimEnd() || "(nothing yet)"}` };
  } finally { window.clearTimeout(timer); run.controller.signal.removeEventListener("abort", stop); }
}

async function stayingCommand(place: Workplace, name: ToolName, id: string, entry: ToolEntry): Promise<ToolResult> {
  const { session } = place.run;
  if (name === "stop_command") { await stopCommand(id); setStaying(session, id, false); return { content: "Stopped." }; }
  const result = await commandOutput(id);
  entry.result = result.output.slice(-MAX_SHOWN).trimEnd();
  if (!result.running) setStaying(session, id, false);
  return { content: `${result.output.trimEnd() || "(no output)"}\n(${result.running ? "still running" : `ended, exit code ${result.code ?? "unknown"}`})` };
}

// ---- The screen

async function screen(place: Workplace, input: Record<string, unknown>, entry: ToolEntry): Promise<ToolResult> {
  const { run } = place, home = homeOf(run.session), monitor = number(input.monitor) ?? null;
  if (screenVerdict(run.session.mode, rulesOf(home)) === "ask") {
    const decision = await askPerson(run, entry, { kind: "screen", monitor });
    if (!decision.allow) return refused("the screenshot", decision.note);
    if (decision.always) setRules(home, [...rulesOf(home), SCREEN_RULE]);
  }
  const shot = await takeScreenshot(monitor), picture = await shrinkPicture(shot.mediaType, shot.data);
  entry.result = `${shot.width} × ${shot.height}`;
  const about = `A screenshot of ${monitor ? `monitor ${monitor}` : "all monitors together"} (${shot.monitors} in all), ${shot.width} × ${shot.height} pixels${picture.width && picture.width !== shot.width ? `, shown to you as ${picture.width} × ${picture.height}` : ""}.`;
  return { content: [{ type: "image", source: { type: "base64", media_type: picture.mediaType, data: picture.data } }, { type: "text", text: about }] };
}

// ---- The person

async function ask(place: Workplace, input: Record<string, unknown>, entry: ToolEntry): Promise<ToolResult> {
  const questions = questionsOf(input), decision = await askPerson(place.run, entry, { kind: "questions", questions });
  if (!decision.allow) return refused("to answer", decision.note);
  entry.result = questions.map((item, index) => `${item.question}\n${(decision.answers?.[index] ?? []).join(", ") || "–"}`).join("\n\n");
  return { content: questions.map((item, index) => `${item.question}\nAnswer: ${(decision.answers?.[index] ?? []).join("; ") || "(none)"}`).join("\n\n") };
}

async function plan(place: Workplace, entry: ToolEntry): Promise<ToolResult> {
  const { session } = place.run;
  if (session.mode !== "plan") return failed("The way of working is not planning. Go on with the work.");
  const decision = await askPerson(place.run, entry, { kind: "plan" });
  if (!decision.allow) return failed(`The person does not approve the plan yet.${decision.note ? ` They wrote: ${decision.note}` : " Ask what should be different."}`);
  session.mode = decision.mode ?? "ask";
  session.toldMode = session.mode;
  return { content: `The person approved the plan. Carry it out now.${decision.note ? ` They added: ${decision.note}` : ""}\n${modeNote(session.mode)}` };
}

async function skill(place: Workplace, input: Record<string, unknown>): Promise<ToolResult> {
  const found = listed(place.context).find(item => item.name === text(input.name));
  if (!found) return failed(`There is no skill ${text(input.name)}.`);
  return { content: `The skill ${found.name}, from ${found.path}. Files it names are beside it.\n\n${await readWritten(place.run.session.folder, found.path)}` };
}

// ---- Tools of other servers

/** What such a tool does is known only to its server, so the person is asked, until they allow it for good (not in the "full" mode). */
async function serverTool(place: Workplace, extra: ExtraTool, input: Record<string, unknown>, entry: ToolEntry): Promise<ToolResult> {
  const { run } = place, { session } = run, home = homeOf(session), rule = `mcp:${extra.name}`;
  if (!await isServerOn(session, extra)) return failed(`The person has switched the server ${extra.server} off, or its setup has changed. Do without it.`);
  if (session.mode === "plan" && !extra.readOnly) return failed("Planning only: this tool may change something, so it waits until the plan is approved.");
  if (session.mode !== "full" && !rulesOf(home).includes(rule)) {
    const decision = await askPerson(run, entry, { kind: "server", server: extra.server, tool: extra.tool });
    if (!decision.allow) return refused("this tool", decision.note);
    if (decision.always) setRules(home, [...rulesOf(home), rule]);
  }
  const result = serverResult(await callServer(session, extra, input, run.controller.signal));
  entry.result = result.text.slice(0, MAX_SHOWN);
  return { content: result.content, failed: result.failed };
}

// ---- All together

/** Who carries out `delegate`: the run of a team sets it. */
type Delegate = (run: Run, member: string, task: string, entry: ToolEntry) => Promise<ToolResult>;
let delegateTo: Delegate | null = null;
export const setDelegate = (handler: Delegate): void => { delegateTo = handler; };

function delegate(run: Run, member: string, task: string, entry: ToolEntry): Promise<ToolResult> {
  if (!run.session.member?.lead || !delegateTo || run.alone) return Promise.resolve(failed("Only the lead of a team can hand work to its members."));
  return delegateTo(run, member, task, entry);
}

async function carryOut(place: Workplace, name: ToolName, input: Record<string, unknown>, entry: ToolEntry): Promise<ToolResult> {
  switch (name) {
    case "read_file": case "find_files": case "search_text": return look(place, name, input, entry);
    case "write_file": case "edit_file": return change(place, name, input, entry);
    case "run_command": return command(place, input, entry);
    case "command_output": case "stop_command": return stayingCommand(place, name, text(input.id), entry);
    case "update_todos": place.run.session.todos = input.todos as Todo[]; return { content: "The list is shown." };
    case "ask_user": return ask(place, input, entry);
    case "present_plan": return plan(place, entry);
    case "use_skill": return skill(place, input);
    case "explore": return { content: await place.helper(text(input.task), entry) };
    case "take_screenshot": return screen(place, input, entry);
    case "delegate": return delegate(place.run, text(input.member), text(input.task), entry);
    case "schedule_wakeup": {
      const result = scheduleWake(place.run.session.id, number(input.minutes) ?? 0, text(input.reason));
      entry.result = result.content;
      return result;
    }
  }
}

async function known(place: Workplace, call: ToolCall, entry: ToolEntry): Promise<ToolResult> {
  const { member } = place.run.session, extra = place.run.alone ? undefined : place.run.session.extras.find(item => item.name === call.name);
  // The tools of a member were chosen by its access; this holds also when a model asks for one it was not given.
  if (member && call.name !== "delegate" && !memberMay(member.access, call.name, !!extra && !isTool(call.name))) return failed(`${call.name} is not yours to use in this team. Do what your part allows, and say in your account what someone else has to do.`);
  if (isTool(call.name)) return carryOut(place, call.name, call.input, entry);
  return extra ? serverTool(place, extra, call.input, entry) : failed(`There is no tool ${call.name}.`);
}

/** The hooks of the person and the project stand before and after a tool: the first may refuse it, the second may say something about what came of it. */
async function withHooks(place: Workplace, call: ToolCall, entry: ToolEntry): Promise<ToolResult> {
  const { session } = place.run, wrong = isTool(call.name) ? wrongInput(call.name, call.input) : null;
  if (wrong) return failed(wrong);
  const before = await runHooks(session, place.hooks, { event: "PreToolUse", tool: call.name, input: call.input });
  if (before.refused !== null) return failed(`A hook of the person refused this: ${before.refused}`);
  const result = await known(place, call, entry);
  const text = typeof result.content === "string" ? result.content : result.content.filter(block => block.type === "text").map(block => String(block.text)).join("\n");
  const after = await runHooks(session, place.hooks, { event: "PostToolUse", tool: call.name, input: call.input, response: text.slice(0, 20_000) }), said = [before.context, after.refused, after.context].filter(Boolean).join("\n");
  if (!said) return result;
  const note = `A hook of the person says: ${said}`;
  return { ...result, content: typeof result.content === "string" ? `${result.content}\n\n${note}` : [...result.content, { type: "text", text: note }] };
}

/** Carries out one call. Whatever goes wrong is told to the model, which can then do better; only stopping the work gets out of here as an error. */
export async function runTool(place: Workplace, call: ToolCall, entry: ToolEntry): Promise<ToolResult> {
  let result: ToolResult;
  try {
    if (call.broken !== undefined) result = failed(JSON.stringify({ INVALID_JSON: call.broken.slice(0, 2000) }));
    else result = await withHooks(place, call, entry);
  } catch (error) {
    if (error instanceof Stopped || place.run.controller.signal.aborted) { entry.state = "failed"; changed(place.run.session, entry); throw new Stopped(null); }
    result = failed(error instanceof Error ? error.message : String(error));
  }
  if (result.failed && !entry.result && typeof result.content === "string") entry.result = result.content.slice(0, MAX_SHOWN);
  if (entry.state !== "refused") entry.state = result.failed ? "failed" : "done";
  changed(place.run.session, entry);
  return result;
}

/** The entry of a tool in the conversation that is shown; made when the model begins to ask for it. */
export const toolEntry = (session: Session, id: string, name: string, input: Record<string, unknown>): ToolEntry => addEntry<ToolEntry>(session, { id, kind: "tool", name, input, state: "running", result: "" });
