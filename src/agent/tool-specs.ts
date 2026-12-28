/** The tools the agent has: how they are described to the model, and the check of what it asks for (the service passes the input on as it is written, so nothing runs before it fits its description). Pure: no DOM. */
import { memberMay, type Access } from "./team-model.js";

export type ToolName = "read_file" | "write_file" | "edit_file" | "find_files" | "search_text" | "run_command" | "command_output" | "stop_command" | "update_todos" | "ask_user" | "use_skill" | "explore" | "present_plan" | "schedule_wakeup" | "take_screenshot" | "delegate";

type Kind = "string" | "integer" | "boolean" | "strings" | "todos" | "questions";
interface Field { kind: Kind; about: string; required?: true }
interface Spec { about: string; fields: Record<string, Field> }

export interface Todo { text: string; state: "open" | "now" | "done" }
export interface Question { question: string; options: string[]; several: boolean }

const PATH = "Path of the file, relative to the folder of the session or absolute.";

const SPECS: Record<ToolName, Spec> = {
  read_file: {
    about: "Reads a file. A text comes with the numbers of its lines, at most 2000 lines at a time; pictures and PDF files are shown to you. For a folder it lists what is in it. A file must be read before it is changed.",
    fields: { path: { kind: "string", about: PATH, required: true }, offset: { kind: "integer", about: "The first line to read, from 1." }, limit: { kind: "integer", about: "How many lines to read." } },
  },
  edit_file: {
    about: "Replaces an exact piece of text in a file that was read before. old_text must be in the file exactly once, with its indentation and without the numbers of the lines; give enough around it to make it so, or set replace_all to change every place.",
    fields: {
      path: { kind: "string", about: PATH, required: true }, old_text: { kind: "string", about: "The text as it is now.", required: true },
      new_text: { kind: "string", about: "The text that takes its place.", required: true }, replace_all: { kind: "boolean", about: "Change every place where the text stands." },
    },
  },
  write_file: {
    about: "Writes a whole file: a new one (its folders are made too), or one that was read before and changes almost entirely. For anything smaller use edit_file.",
    fields: { path: { kind: "string", about: PATH, required: true }, text: { kind: "string", about: "All of the text of the file.", required: true } },
  },
  find_files: {
    about: "Finds files by name with a pattern such as `src/**/*.ts` or `*config*`, the newest first. Files that .gitignore leaves out are left out.",
    fields: { pattern: { kind: "string", about: "The pattern.", required: true }, path: { kind: "string", about: "The folder to look in; the folder of the session when it is left out." } },
  },
  search_text: {
    about: "Searches the text of files with a regular expression, line by line. Gives the lines with their numbers, or with names_only just the files.",
    fields: {
      pattern: { kind: "string", about: "The regular expression.", required: true }, path: { kind: "string", about: "A file or a folder to search in." }, files: { kind: "string", about: "Only files that fit this pattern, such as `*.ts`." },
      ignore_case: { kind: "boolean", about: "Small and capital letters are the same." }, names_only: { kind: "boolean", about: "Give only the names of the files." },
      context: { kind: "integer", about: "Lines to show before and after each one found, up to 10." }, limit: { kind: "integer", about: "The most lines to give; 200 when it is left out." },
    },
  },
  run_command: {
    about: "Runs a command in the folder of the session and gives what it printed and its exit code. Each command has a shell of its own, so a change of the folder or a variable does not last to the next one. Nothing can be typed in: use options that do not ask. For a server or a watcher set background; it goes on running, and command_output reads what it printed.",
    fields: {
      command: { kind: "string", about: "The command.", required: true }, why: { kind: "string", about: "What it is for, in a few words in the language of the person; it is shown to them.", required: true },
      seconds: { kind: "integer", about: "The most time it may take; 120 when it is left out, at most 1800." }, background: { kind: "boolean", about: "Let it go on running." },
    },
  },
  command_output: { about: "Reads what a command in the background has printed so far, and whether it still runs.", fields: { id: { kind: "string", about: "The id that run_command gave.", required: true } } },
  stop_command: { about: "Stops a command in the background.", fields: { id: { kind: "string", about: "The id that run_command gave.", required: true } } },
  update_todos: {
    about: "Sets the list of steps the person sees beside the conversation. Give the whole list each time. One step at a time is `now`; a step is `done` as soon as it is finished, and only then.",
    fields: { todos: { kind: "todos", about: "All steps in their order.", required: true } },
  },
  ask_user: {
    about: "Asks the person something you need to go on and cannot find out yourself, with answers to choose from; they can always write another one. Not for permission to change files or run commands (that is asked for by itself), nor for what has an obvious answer.",
    fields: { questions: { kind: "questions", about: "One to four questions, each with two to four short answers; put the one you recommend first.", required: true } },
  },
  use_skill: { about: "Reads the instructions of a skill from the list of skills. Read it before you begin the work it is for, and follow it.", fields: { name: { kind: "string", about: "The name of the skill.", required: true }, details: { kind: "string", about: "What it is to be used for." } } },
  explore: {
    about: "Hands a question about the project to a helper that can only read and search, and gives its answer. It is worth it when many files have to be looked through and only the conclusion matters; it costs about as much as doing the search yourself, but leaves the conversation short. Look at a few known files yourself. The helper knows nothing of this conversation.",
    fields: { task: { kind: "string", about: "What to find out, with everything the helper needs to know and what the answer should contain.", required: true } },
  },
  present_plan: { about: "Shows your plan to the person for approval. Only while the way of working is planning. The plan says what will be changed, where and how it will be checked, so that it can be judged without the conversation.", fields: { plan: { kind: "string", about: "The plan, as Markdown.", required: true } } },
  take_screenshot: {
    about: "Takes a picture of the screen of the person's computer and shows it to you: all monitors together, or one of them. Use it to see a program or a page you started, or what the person points to. The person may be asked first.",
    fields: { monitor: { kind: "integer", about: "The monitor, counted from 1; all of them together when it is left out." }, why: { kind: "string", about: "What you want to see, in a few words in the language of the person; it is shown to them.", required: true } },
  },
  schedule_wakeup: {
    about: "Only in a round of a /loop without a fixed interval: chooses when the next round begins, counted from the end of this one. Without it the loop ends after this round.",
    fields: { minutes: { kind: "integer", about: "Minutes to wait, 1 to 60.", required: true }, reason: { kind: "string", about: "Why this time, in a few words in the language of the person; it is shown to them." } },
  },
  delegate: {
    about: "Only for the lead of a team: hands a part of the work to another member of the team and gives what it wrote when it is done. Several calls in one go work at once. The member knows only what you tell it here and the task of the person.",
    fields: { member: { kind: "string", about: "The name of the member, as in the list of the team.", required: true }, task: { kind: "string", about: "What the member is to do, with everything it needs to know and what its answer should contain.", required: true } },
  },
};

const TODO_SCHEMA = { type: "array", items: { type: "object", properties: { text: { type: "string" }, state: { type: "string", enum: ["open", "now", "done"] } }, required: ["text", "state"] } };
const QUESTION_SCHEMA = { type: "array", items: { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } }, several: { type: "boolean", description: "More than one answer can be chosen." } }, required: ["question", "options"] } };

const schemaOf = (field: Field): Record<string, unknown> => {
  if (field.kind === "strings") return { type: "array", items: { type: "string" }, description: field.about };
  if (field.kind === "todos") return { ...TODO_SCHEMA, description: field.about };
  if (field.kind === "questions") return { ...QUESTION_SCHEMA, description: field.about };
  return { type: field.kind, description: field.about };
};

const definition = (name: ToolName): Record<string, unknown> => {
  const { about, fields } = SPECS[name];
  return {
    name, description: about, eager_input_streaming: true,
    input_schema: { type: "object", properties: Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, schemaOf(field)])), required: Object.keys(fields).filter(key => fields[key].required) },
  };
};

const WEB = [{ type: "web_search_20260318", name: "web_search", max_uses: 8 }, { type: "web_fetch_20260318", name: "web_fetch", max_uses: 8 }];

/** All tools of a session. The list is the same from its first request to its last: the thoughts of the model are tied to it, and so is the cache. */
export const toolsFor = (web: boolean, extras: readonly { definition: unknown }[] = []): unknown[] => [...(Object.keys(SPECS) as ToolName[]).filter(name => name !== "delegate").map(definition), ...(web ? WEB : []), ...extras.map(extra => extra.definition)];

/** The tools of a member of a team: what its access allows, and `delegate` for the one who leads. */
export function memberTools(web: boolean, extras: readonly { definition: unknown }[], access: Access, lead: boolean): unknown[] {
  const own = (Object.keys(SPECS) as ToolName[]).filter(name => (name === "delegate" ? lead : memberMay(access, name, false)));
  return [...own.map(definition), ...(web ? WEB : []), ...extras.filter(() => memberMay(access, "", true)).map(extra => extra.definition)];
}

/** What a helper may use. */
export const LOOKING_TOOLS: readonly ToolName[] = ["read_file", "find_files", "search_text"];
export const helperTools = (): unknown[] => LOOKING_TOOLS.map(definition);

export const isTool = (name: string): name is ToolName => Object.hasOwn(SPECS, name);
/** Tools that change nothing and ask nobody: several of them may run side by side. */
export const runsBeside = (name: string): boolean => (LOOKING_TOOLS as readonly string[]).includes(name) || name === "explore" || name === "command_output" || name === "use_skill" || name === "delegate";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");

function fitsKind(kind: Kind, value: unknown): boolean {
  switch (kind) {
    case "string": return typeof value === "string";
    case "integer": return typeof value === "number" && Number.isInteger(value) && value >= 0;
    case "boolean": return typeof value === "boolean";
    case "strings": return strings(value);
    case "todos": return Array.isArray(value) && value.every(item => isRecord(item) && typeof item.text === "string" && ["open", "now", "done"].includes(item.state as string));
    case "questions": return Array.isArray(value) && value.length > 0 && value.length <= 4 && value.every(item => isRecord(item) && typeof item.question === "string" && strings(item.options) && item.options.length > 0);
  }
}

/** What is wrong with the input of a tool, in words for the model; null when it can run. */
export function wrongInput(name: ToolName, input: Record<string, unknown>): string | null {
  const { fields } = SPECS[name];
  for (const [key, field] of Object.entries(fields)) {
    const value = input[key];
    if (value === undefined || value === null) { if (field.required) return `${key} is missing.`; continue; }
    if (!fitsKind(field.kind, value)) return `${key} has another form than it should: ${JSON.stringify(schemaOf(field))}`;
  }
  const unknown = Object.keys(input).find(key => !Object.hasOwn(fields, key));
  return unknown ? `There is no field ${unknown}. The fields are: ${Object.keys(fields).join(", ")}.` : null;
}

export const questionsOf = (input: Record<string, unknown>): Question[] => (input.questions as Record<string, unknown>[]).map(item => ({ question: item.question as string, options: (item.options as string[]).slice(0, 6), several: item.several === true }));
