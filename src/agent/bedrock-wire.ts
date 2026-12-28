/**
 * Amazon Bedrock through its Converse API: the body of a request of the Messages API turned into a Converse one, and the events of ConverseStream
 * (which the Rust side reads out of the binary stream of AWS and hands over as `{ event, payload }` or `{ exception, message }`) turned back into
 * the events of the Messages API. Pure: no DOM, no network.
 */
import type { Sampling } from "./agent-model.js";
import { systemText } from "./openai-wire.js";

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/** Claude models take a long answer; for the others the limit of the model is left as it is, as Bedrock refuses one above it. */
const CLAUDE_LIMIT = 32_000, SHORT_LIMIT = 4_096;
const FORMATS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif", "image/webp": "webp" };

function image(source: Json): Json {
  return { image: { format: FORMATS[text(source.media_type)] ?? "png", source: { bytes: text(source.data) } } };
}

function resultContent(block: Json): Json[] {
  if (typeof block.content === "string") return [{ text: block.content || "(no output)" }];
  const parts = list(block.content).flatMap(part => (part.type === "text" && text(part.text) ? [{ text: text(part.text) }] : part.type === "image" && isRecord(part.source) ? [image(part.source)] : []));
  return parts.length ? parts : [{ text: "(no output)" }];
}

/** A block of the Messages API as Converse has it. Without tools in the request a call and its result are told in words, as Bedrock refuses them then. */
function converseBlock(block: Json, tools: boolean): Json[] {
  switch (block.type) {
    case "text": return text(block.text).trim() ? [{ text: text(block.text) }] : [];
    case "image": return isRecord(block.source) ? [image(block.source)] : [];
    case "tool_use": {
      const input = isRecord(block.input) ? block.input : {};
      return tools ? [{ toolUse: { toolUseId: text(block.id), name: text(block.name), input } }] : [{ text: `[called the tool ${text(block.name)} with ${JSON.stringify(input)}]` }];
    }
    case "tool_result": {
      if (tools) return [{ toolResult: { toolUseId: text(block.tool_use_id), content: resultContent(block), status: block.is_error ? "error" : "success" } }];
      return [{ text: `[the result of the tool: ${resultContent(block).map(part => text(part.text)).join("\n")}]` }];
    }
    default: return [];
  }
}

export function converseMessages(body: Json, tools: boolean): Json[] {
  const out: { role: string; content: Json[] }[] = [];
  for (const message of list(body.messages)) {
    const role = message.role === "assistant" ? "assistant" : "user";
    const content = (typeof message.content === "string" ? [{ type: "text", text: message.content }] : list(message.content)).flatMap(block => converseBlock(block, tools));
    if (!content.length) continue;
    // Converse wants the roles in turn, beginning with the person.
    const last = out[out.length - 1];
    if (last?.role === role) last.content.push(...content);
    else if (!out.length && role === "assistant") out.push({ role: "user", content: [{ text: "(the conversation goes on)" }] }, { role, content });
    else out.push({ role, content });
  }
  return out;
}

export const converseTools = (tools: unknown): Json[] => list(tools).filter(tool => isRecord(tool.input_schema)).map(tool => ({ toolSpec: { name: text(tool.name), description: text(tool.description) || text(tool.name), inputSchema: { json: tool.input_schema } } }));

export function converseBody(body: Json, model: string, sampling: Sampling): Json {
  const tools = converseTools(body.tools), limit = typeof body.max_tokens === "number" ? body.max_tokens : 0;
  const inference: Json = {};
  if (/anthropic\.claude/.test(model)) inference.maxTokens = Math.min(limit || CLAUDE_LIMIT, CLAUDE_LIMIT);
  else if (limit && limit <= SHORT_LIMIT) inference.maxTokens = limit;
  if (sampling.temperature !== undefined) inference.temperature = Math.min(1, sampling.temperature);
  if (sampling.topP !== undefined) inference.topP = sampling.topP;
  const out: Json = { system: [{ text: systemText(body) }], messages: converseMessages(body, tools.length > 0), inferenceConfig: inference };
  if (tools.length) out.toolConfig = { tools };
  return out;
}

// ---- The stream back

const STOPS: Record<string, string> = { tool_use: "tool_use", max_tokens: "max_tokens", guardrail_intervened: "refusal", content_filtered: "refusal" };
const ERRORS: Record<string, string> = { throttlingException: "rate_limit_error", validationException: "invalid_request_error", accessDeniedException: "permission_error", unrecognizedClientException: "authentication_error", expiredTokenException: "authentication_error", resourceNotFoundException: "invalid_request_error", serviceUnavailableException: "overloaded_error", modelNotReadyException: "overloaded_error" };

export class ConverseStream {
  private readonly events: Json[] = [];
  private started = false;
  private finished = false;
  private stop: string | null = null;
  private usage: Json = {};
  private blocks = 0;
  /** Our place of each block of Bedrock, and what kind it is. */
  private readonly places = new Map<number, { index: number; kind: string }>();
  private readonly closed = new Set<number>();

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

  /** The block of Bedrock at `at`, opened as `kind` when it is not there yet (a new kind in the same place closes the earlier one). */
  private place(at: number, kind: string, start: Json): number {
    const known = this.places.get(at);
    if (known?.kind === kind) return known.index;
    if (known) this.close(known.index);
    const index = this.blocks++;
    this.places.set(at, { index, kind });
    this.emit({ type: "content_block_start", index, content_block: start });
    return index;
  }

  private delta(at: number, delta: Json): void {
    if (typeof delta.text === "string") {
      const index = this.place(at, "text", { type: "text", text: "" });
      this.emit({ type: "content_block_delta", index, delta: { type: "text_delta", text: delta.text } });
    } else if (isRecord(delta.toolUse)) {
      const index = this.places.get(at)?.index;
      if (index !== undefined) this.emit({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: text(delta.toolUse.input) } });
    } else if (isRecord(delta.reasoningContent) && typeof delta.reasoningContent.text === "string") {
      const index = this.place(at, "thinking", { type: "thinking", thinking: "", signature: "" });
      this.emit({ type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: delta.reasoningContent.text } });
    }
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.begin();
    for (const { index } of [...this.places.values()].sort((a, b) => a.index - b.index)) this.close(index);
    this.emit({ type: "message_delta", delta: { stop_reason: this.stop ?? "end_turn" }, usage: this.usage });
    this.emit({ type: "message_stop" });
  }

  push(data: string): string[] {
    if (this.finished) return [];
    let item: unknown;
    try { item = JSON.parse(data); } catch { return []; }
    if (!isRecord(item)) return [];
    if (typeof item.exception === "string") {
      this.emit({ type: "error", error: { type: ERRORS[item.exception] ?? "api_error", message: text(item.message) || item.exception } });
      return this.take();
    }
    const payload = isRecord(item.payload) ? item.payload : {}, at = typeof payload.contentBlockIndex === "number" ? payload.contentBlockIndex : 0;
    this.begin();
    switch (item.event) {
      case "contentBlockStart": {
        const start = isRecord(payload.start) && isRecord(payload.start.toolUse) ? payload.start.toolUse : null;
        if (start) this.place(at, "tool_use", { type: "tool_use", id: text(start.toolUseId), name: text(start.name), input: {} });
        break;
      }
      case "contentBlockDelta": if (isRecord(payload.delta)) this.delta(at, payload.delta); break;
      case "contentBlockStop": { const known = this.places.get(at); if (known) this.close(known.index); break; }
      case "messageStop": this.stop = STOPS[text(payload.stopReason)] ?? "end_turn"; break;
      case "metadata": {
        const usage = isRecord(payload.usage) ? payload.usage : {}, count = (name: string): number => (typeof usage[name] === "number" ? usage[name] as number : 0);
        this.usage = { input_tokens: count("inputTokens"), output_tokens: count("outputTokens"), cache_read_input_tokens: count("cacheReadInputTokens"), cache_creation_input_tokens: count("cacheWriteInputTokens") };
        this.finish();
        break;
      }
      default: break;
    }
    return this.take();
  }

  end(): string[] {
    if (!this.finished && this.stop !== null) this.finish();
    return this.take();
  }
}
