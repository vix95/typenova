/**
 * The agent speaks the Messages API; services of chat completions (OpenAI, OpenRouter, Mistral, Groq, Ollama, LM Studio, llama.cpp) are reached by
 * turning the body of a request into theirs, and their stream back into the events of the Messages API, so the loop of the agent stays one.
 * What only the Claude API has (its own tools, the cache, signed thoughts) is left out on the way. Pure: no DOM, no network.
 */
import type { Effort, Sampling } from "./agent-model.js";
import type { ProviderId } from "./provider-list.js";

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/** A short request (a summary, a check) keeps its limit; the long work of the agent takes what the model gives, as services refuse a limit above that of the model. */
const SHORT_LIMIT = 16_000;
const DATA = (source: Json): string => `data:${text(source.media_type) || "image/png"};base64,${text(source.data)}`;

export function systemText(body: Json): string {
  return typeof body.system === "string" ? body.system : list(body.system).map(block => text(block.text)).join("\n\n");
}

/** What a result of a tool says, as words; its pictures are given in a message after it. */
function resultParts(block: Json): { words: string; images: Json[] } {
  if (typeof block.content === "string") return { words: block.content, images: [] };
  const parts = list(block.content);
  const images = parts.filter(part => part.type === "image" && isRecord(part.source)).map(part => part.source as Json);
  const words = parts.filter(part => part.type === "text").map(part => text(part.text)).join("\n");
  return { words: words || (images.length ? "(the picture follows in the next message)" : ""), images };
}

function userMessages(content: Json[]): Json[] {
  const out: Json[] = [], parts: Json[] = [], late: Json[] = [];
  for (const block of content) {
    if (block.type === "tool_result") {
      const { words, images } = resultParts(block);
      out.push({ role: "tool", tool_call_id: text(block.tool_use_id), content: `${block.is_error ? "Error: " : ""}${words || "(no output)"}` });
      late.push(...images.map(source => ({ type: "image_url", image_url: { url: DATA(source) } })));
    } else if (block.type === "text" && text(block.text)) parts.push({ type: "text", text: text(block.text) });
    else if (block.type === "image" && isRecord(block.source)) parts.push({ type: "image_url", image_url: { url: DATA(block.source) } });
    else if (block.type === "document") parts.push({ type: "text", text: "(a document was attached that this model cannot read)" });
  }
  const all = [...late, ...parts];
  if (!all.length) return out;
  // Only words: a plain text, as every service takes it.
  const words = all.every(part => part.type === "text");
  out.push({ role: "user", content: words ? all.map(part => text(part.text)).join("\n\n") : all });
  return out;
}

function assistantMessage(content: Json[]): Json {
  const words = content.filter(block => block.type === "text").map(block => text(block.text)).join("");
  const calls = content.filter(block => block.type === "tool_use").map(block => ({ id: text(block.id), type: "function", function: { name: text(block.name), arguments: JSON.stringify(isRecord(block.input) ? block.input : {}) } }));
  return calls.length ? { role: "assistant", content: words || null, tool_calls: calls } : { role: "assistant", content: words || "(no answer)" };
}

export function chatMessages(body: Json): Json[] {
  const out: Json[] = [{ role: "system", content: systemText(body) }];
  for (const message of list(body.messages)) {
    const content = typeof message.content === "string" ? [{ type: "text", text: message.content }] : list(message.content);
    if (message.role === "assistant") out.push(assistantMessage(content));
    else out.push(...userMessages(content));
  }
  return out;
}

/** Only the tools the agent carries out itself; those of the Claude service (search, code) have no schema and are left out. */
export const chatTools = (tools: unknown): Json[] => list(tools).filter(tool => isRecord(tool.input_schema)).map(tool => ({ type: "function", function: { name: text(tool.name), description: text(tool.description), parameters: tool.input_schema } }));

/** OpenAI's models that think take an effort and no temperature. */
export const reasons = (provider: ProviderId, model: string): boolean => provider === "openai" && /^(?:o\d|gpt-5)/.test(model);

export interface ChatOptions { provider: ProviderId; model: string; sampling: Sampling; effort: Effort }

export function chatBody(body: Json, options: ChatOptions): Json {
  const { provider, model, sampling } = options, thinking = reasons(provider, model), tools = chatTools(body.tools);
  const out: Json = { model, messages: chatMessages(body), stream: true };
  // Mistral refuses fields it does not know; it tells the use at the end anyway.
  if (provider !== "mistral") out.stream_options = { include_usage: true };
  if (tools.length) { out.tools = tools; out.tool_choice = "auto"; }
  const limit = typeof body.max_tokens === "number" ? body.max_tokens : 0;
  if (limit && limit <= SHORT_LIMIT) out[provider === "openai" ? "max_completion_tokens" : "max_tokens"] = limit;
  if (thinking) out.reasoning_effort = options.effort === "low" || options.effort === "medium" ? options.effort : "high";
  if (!thinking && sampling.temperature !== undefined) out.temperature = sampling.temperature;
  if (!thinking && sampling.topP !== undefined) out.top_p = sampling.topP;
  if (sampling.frequencyPenalty !== undefined) out.frequency_penalty = sampling.frequencyPenalty;
  if (sampling.presencePenalty !== undefined) out.presence_penalty = sampling.presencePenalty;
  return out;
}

// ---- The stream back

const STOPS: Record<string, string> = { tool_calls: "tool_use", function_call: "tool_use", length: "max_tokens", content_filter: "refusal" };
const ERRORS: Record<string, string> = { invalid_api_key: "authentication_error", authentication_error: "authentication_error", rate_limit_exceeded: "rate_limit_error", insufficient_quota: "rate_limit_error", model_not_found: "invalid_request_error", invalid_request_error: "invalid_request_error", context_length_exceeded: "invalid_request_error" };
const OPEN_THOUGHT = "<think>", CLOSE_THOUGHT = "</think>";

/** How many characters at the end of `words` may be the beginning of the closing tag. */
function partialTag(words: string): number {
  for (let size = CLOSE_THOUGHT.length - 1; size > 0; size--) if (words.endsWith(CLOSE_THOUGHT.slice(0, size))) return size;
  return 0;
}

/** Turns the chunks of chat completions into the events of the Messages API. `push` takes what came after `data:`, `end` what is left when the stream is over. */
export class ChatStream {
  private readonly events: Json[] = [];
  private started = false;
  private finished = false;
  private stop: string | null = null;
  private usage: Json = {};
  private blocks = 0;
  private open: { kind: "text" | "thinking"; index: number } | null = null;
  private readonly tools = new Map<number, number>();
  private readonly closed = new Set<number>();
  /** Words of a model that writes its thoughts between <think> tags: whether they are going on, and what waits until a tag is whole. */
  private inThought = false;
  private held = "";
  private wrote = false;

  constructor(private readonly model: string) {}

  private emit(event: Json): void { this.events.push(event); }
  private take(): string[] { return this.events.splice(0).map(event => JSON.stringify(event)); }

  private begin(): void {
    if (this.started) return;
    this.started = true;
    this.emit({ type: "message_start", message: { model: this.model, usage: { input_tokens: 0, output_tokens: 0 } } });
  }

  private close(index: number): void {
    if (this.closed.has(index)) return;
    this.closed.add(index);
    this.emit({ type: "content_block_stop", index });
  }

  private closeOpen(): void { if (this.open) { this.close(this.open.index); this.open = null; } }

  private write(kind: "text" | "thinking", words: string): void {
    if (!words) return;
    if (this.open?.kind !== kind) {
      this.closeOpen();
      this.open = { kind, index: this.blocks++ };
      this.emit({ type: "content_block_start", index: this.open.index, content_block: kind === "text" ? { type: "text", text: "" } : { type: "thinking", thinking: "", signature: "" } });
    }
    this.emit({ type: "content_block_delta", index: this.open.index, delta: kind === "text" ? { type: "text_delta", text: words } : { type: "thinking_delta", thinking: words } });
  }

  /** Words that may carry <think> tags: only at the start of an answer, as models that think write them there. */
  private words(piece: string): void {
    let rest = this.held + piece;
    this.held = "";
    while (rest) {
      if (!this.inThought && !this.wrote) {
        const lead = rest.trimStart();
        if (OPEN_THOUGHT.startsWith(lead) && lead.length < OPEN_THOUGHT.length) { this.held = rest; return; }
        if (lead.startsWith(OPEN_THOUGHT)) { this.inThought = true; rest = lead.slice(OPEN_THOUGHT.length); continue; }
      }
      if (!this.inThought) { this.wrote = true; this.write("text", rest); return; }
      const end = rest.indexOf(CLOSE_THOUGHT);
      if (end >= 0) { this.write("thinking", rest.slice(0, end)); this.inThought = false; this.wrote = true; rest = rest.slice(end + CLOSE_THOUGHT.length).replace(/^\s+/, ""); continue; }
      // A part of the closing tag may come in the next piece.
      const keep = partialTag(rest);
      this.write("thinking", rest.slice(0, rest.length - keep));
      this.held = rest.slice(rest.length - keep);
      return;
    }
  }

  private call(part: Json, position: number): void {
    const at = typeof part.index === "number" ? part.index : position, fn = isRecord(part.function) ? part.function : {};
    let index = this.tools.get(at);
    if (index === undefined) {
      this.closeOpen();
      index = this.blocks++;
      this.tools.set(at, index);
      this.emit({ type: "content_block_start", index, content_block: { type: "tool_use", id: text(part.id) || `call_${index}`, name: text(fn.name), input: {} } });
    }
    const args = text(fn.arguments);
    if (args) this.emit({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: args } });
  }

  private takeUsage(usage: Json): void {
    const cached = isRecord(usage.prompt_tokens_details) && typeof usage.prompt_tokens_details.cached_tokens === "number" ? usage.prompt_tokens_details.cached_tokens : 0;
    const prompt = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0;
    this.usage = { input_tokens: Math.max(0, prompt - cached), cache_read_input_tokens: cached, output_tokens: typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0 };
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.begin();
    if (this.held) { const held = this.held; this.held = ""; this.write(this.inThought ? "thinking" : "text", held); }
    this.closeOpen();
    for (const index of [...this.tools.values()].sort((a, b) => a - b)) this.close(index);
    // Some local servers end a call of a tool with "stop".
    const stop = this.tools.size && (this.stop === null || this.stop === "end_turn") ? "tool_use" : this.stop ?? "end_turn";
    this.emit({ type: "message_delta", delta: { stop_reason: stop }, usage: this.usage });
    this.emit({ type: "message_stop" });
  }

  push(data: string): string[] {
    if (this.finished) return [];
    if (data.trim() === "[DONE]") { this.finish(); return this.take(); }
    let chunk: unknown;
    try { chunk = JSON.parse(data); } catch { return []; }
    if (!isRecord(chunk)) return [];
    if (isRecord(chunk.error)) {
      const error = chunk.error, code = text(error.code) || text(error.type);
      this.emit({ type: "error", error: { type: ERRORS[code] ?? "api_error", message: text(error.message) || code || "The service failed." } });
      return this.take();
    }
    this.begin();
    if (isRecord(chunk.usage)) this.takeUsage(chunk.usage);
    for (const choice of list(chunk.choices)) {
      const delta = isRecord(choice.delta) ? choice.delta : {};
      const thought = text(delta.reasoning_content) || text(delta.reasoning);
      if (thought) this.write("thinking", thought);
      if (text(delta.content)) this.words(text(delta.content));
      list(delta.tool_calls).forEach((part, position) => this.call(part, position));
      if (typeof choice.finish_reason === "string" && choice.finish_reason) this.stop = STOPS[choice.finish_reason] ?? "end_turn";
    }
    return this.take();
  }

  /** The stream is over: an answer that told how it ended is closed; one that broke off is left without its end, so it is not taken for whole. */
  end(): string[] {
    if (!this.finished && this.stop !== null) this.finish();
    return this.take();
  }
}
