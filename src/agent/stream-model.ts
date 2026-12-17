/** Puts an answer of the model together from the events of its stream, and makes of it the message that is kept in the conversation. Pure: no DOM, no network. */
import type { Usage } from "./agent-model.js";

/** A part of a message as the API has it. Parts of a kind that is not known here are kept and sent back as they came. */
export interface Block { type: string; [key: string]: unknown }
export interface ApiMessage { role: "user" | "assistant"; content: Block[] }
export interface ToolCall { id: string; name: string; input: Record<string, unknown>; /** What came instead of a readable input. */ broken?: string }

export interface Answer {
  blocks: Block[];
  model: string;
  stop: string | null;
  /** Why it was declined, in the words of the service. */
  declined: string | null;
  usage: Usage;
  container: string | null;
  /** The input of a tool as it has come so far, by the place of its part. */
  partial: Map<number, string>;
  broken: Map<string, string>;
  done: boolean;
}

export const newAnswer = (): Answer => ({ blocks: [], model: "", stop: null, declined: null, usage: {}, container: null, partial: new Map(), broken: new Map(), done: false });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export class StreamError extends Error {
  constructor(readonly kind: string, message: string) { super(message); }
}

function takeMessage(answer: Answer, message: Record<string, unknown>): void {
  if (typeof message.model === "string") answer.model = message.model;
  if (typeof message.stop_reason === "string") answer.stop = message.stop_reason;
  if (isRecord(message.stop_details)) answer.declined = text(message.stop_details.explanation) || text(message.stop_details.category) || null;
  if (isRecord(message.container) && typeof message.container.id === "string") answer.container = message.container.id;
  if (isRecord(message.usage)) for (const [name, value] of Object.entries(message.usage)) if (value !== null && value !== undefined) (answer.usage as Record<string, unknown>)[name] = value;
}

function addDelta(answer: Answer, index: number, delta: Record<string, unknown>): void {
  const block = answer.blocks[index];
  if (!block) return;
  if (delta.type === "text_delta") block.text = text(block.text) + text(delta.text);
  else if (delta.type === "thinking_delta") block.thinking = text(block.thinking) + text(delta.thinking);
  else if (delta.type === "signature_delta") block.signature = text(block.signature) + text(delta.signature);
  else if (delta.type === "input_json_delta") answer.partial.set(index, (answer.partial.get(index) ?? "") + text(delta.partial_json));
  else if (delta.type === "citations_delta") block.citations = [...(Array.isArray(block.citations) ? block.citations : []), delta.citation];
}

/** The input of a tool is read strictly: a part that was cut off must never run as if it were whole. */
function closeBlock(answer: Answer, index: number): void {
  const block = answer.blocks[index], raw = answer.partial.get(index);
  if (!block || raw === undefined) return;
  answer.partial.delete(index);
  if (!raw.trim()) return;
  try {
    const input: unknown = JSON.parse(raw);
    if (isRecord(input)) { block.input = input; return; }
  } catch { /* told below */ }
  answer.broken.set(text(block.id), raw);
  block.input = {};
}

/** Adds one event (the text after `data:`). Returns the place of the part that changed, or -1. */
export function addEvent(answer: Answer, data: string): number {
  let event: unknown;
  try { event = JSON.parse(data); } catch { return -1; }
  if (!isRecord(event)) return -1;
  const index = typeof event.index === "number" ? event.index : -1;
  switch (event.type) {
    case "message_start": if (isRecord(event.message)) takeMessage(answer, event.message); return -1;
    case "content_block_start": if (isRecord(event.content_block) && index >= 0) answer.blocks[index] = { ...event.content_block } as Block; return index;
    case "content_block_delta": if (isRecord(event.delta)) addDelta(answer, index, event.delta); return index;
    case "content_block_stop": closeBlock(answer, index); return index;
    case "message_delta": takeMessage(answer, { ...(isRecord(event.delta) ? event.delta : {}), usage: event.usage }); return -1;
    case "message_stop": answer.done = true; return -1;
    case "error": { const error = isRecord(event.error) ? event.error : {}; throw new StreamError(text(error.type), text(error.message)); }
    default: return -1;
  }
}

const isThought = (block: Block): boolean => block.type === "thinking" || block.type === "redacted_thinking";

/** What is kept of an answer. After another model took over, the thoughts and the unfinished calls of the first one must not be sent back; a text of nothing but spaces is refused by the service. */
export function keptBlocks(answer: Answer): Block[] {
  const blocks = answer.blocks.filter(Boolean);
  const handed = blocks.map(block => block.type).lastIndexOf("fallback");
  const answered = new Set(blocks.map(block => block.tool_use_id).filter(id => typeof id === "string"));
  return blocks.filter((block, index) => {
    if (block.type === "text") return text(block.text).trim() !== "";
    if (index >= handed) return true;
    return !isThought(block) && block.type !== "tool_use" && (block.type !== "server_tool_use" || answered.has(block.id as string));
  });
}

/** What is kept of an answer that was stopped: only the words that had come. A thought without its end and a call that is not whole cannot be sent back. */
export const stoppedBlocks = (answer: Answer): Block[] => answer.blocks.filter(block => block?.type === "text" && text(block.text).trim() !== "").map(block => ({ type: "text", text: text(block.text).trimEnd() }));

export const toolCalls = (answer: Answer): ToolCall[] => keptBlocks(answer).filter(block => block.type === "tool_use").map(block => {
  const broken = answer.broken.get(text(block.id));
  return { id: text(block.id), name: text(block.name), input: isRecord(block.input) ? block.input : {}, ...(broken === undefined ? {} : { broken }) };
});

const isServerResult = (block: Block): boolean => typeof block.type === "string" && block.type.endsWith("_tool_result") && block.type !== "tool_result";

/**
 * The history as the service accepts it. A tool the service runs itself (code execution, web search) answers in the same message as its call; a turn
 * paused while it ran (`pause_turn`) holds the call alone, which is right only as the last message, to be continued. When a message came after it
 * (the person wrote meanwhile, the pause ran out), every later request was refused: such calls without their results, and results without their
 * calls, are left out of the earlier answers. The last answer stays as it is.
 */
export function repairHistory(messages: readonly ApiMessage[]): ApiMessage[] {
  const out = [...messages];
  // A paused turn goes on in the next answers: a run of answers one after another is one turn, and a call may get its result in a later one of them.
  for (let start = 0; start < out.length; start++) {
    if (out[start].role !== "assistant") continue;
    let end = start;
    while (end + 1 < out.length && out[end + 1].role === "assistant") end++;
    if (end < out.length - 1) {
      const run = out.slice(start, end + 1).flatMap(message => message.content);
      const results = new Set(run.filter(isServerResult).map(block => block.tool_use_id));
      const calls = new Set(run.filter(block => block.type === "server_tool_use").map(block => block.id));
      for (let index = start; index <= end; index++) {
        const content = out[index].content.filter(block => (block.type !== "server_tool_use" || results.has(block.id)) && (!isServerResult(block) || calls.has(block.tool_use_id)));
        if (content.length !== out[index].content.length) out[index] = { ...out[index], content: content.length ? content : [{ type: "text", text: "(interrupted)" }] };
      }
    }
    start = end;
  }
  return out;
}

/** Calls that never got an answer (the program was closed meanwhile) are answered, as the service wants one for each. Returns the parts to put at the head of the next message. */
export function openCalls(messages: readonly ApiMessage[]): Block[] {
  const last = messages[messages.length - 1];
  if (last?.role !== "assistant") return [];
  return last.content.filter(block => block.type === "tool_use").map(block => ({ type: "tool_result", tool_use_id: block.id, is_error: true, content: "Interrupted: this was not carried out." }));
}

/** The words of the answer to a question that has no tools (a summary). */
export const answerText = (answer: Answer): string => answer.blocks.filter(block => block?.type === "text").map(block => text(block.text)).join("").trim();
