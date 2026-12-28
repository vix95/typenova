/** A chat with a model on the "Chat" page: no folder and no tools, only the conversation. What it is kept as, and the part of it a model is given. Pure: no DOM, no files. */
import { agentModel, AGENT_MODELS, DEFAULT_CONTEXT, isOutsideModel, parseSampling, validEffort, type AgentModel, type Effort, type Sampling } from "./agent-model.js";
import { titleOf } from "./context-model.js";
import { validModelId } from "./provider-list.js";
import type { ApiMessage, Block } from "./stream-model.js";

export interface ChatImage { mediaType: string; data: string }

export type ChatTurn =
  | { id: string; role: "user"; text: string; images: ChatImage[] }
  | {
    id: string; role: "assistant"; text: string; thought: string; model: string;
    /** `writing` only while it comes; a chat read from its file has none. */
    state: "writing" | "done" | "stopped" | "failed";
    error?: string;
  };
export type AssistantTurn = Extract<ChatTurn, { role: "assistant" }>;

export interface ChatChoices { model: string; effort: Effort; sampling: Sampling }

export interface Chat extends ChatChoices {
  id: string;
  title: string;
  /** The person gave the name; it is not made from the first message. */
  named: boolean;
  created: number;
  updated: number;
  /** What the model is to keep to in this chat, beside the rules of the program. */
  instructions: string;
  turns: ChatTurn[];
  /** Dollars spent so far, estimated from the price list. */
  cost: number;
}

export interface ChatHead { id: string; title: string; created: number; updated: number }

export const defaultChatChoices = (): ChatChoices => ({ model: AGENT_MODELS[0].id, effort: AGENT_MODELS[0].effort, sampling: {} });

export const newChat = (id: string, choices: ChatChoices, now: number): Chat => ({
  id, title: "", named: false, created: now, updated: now, ...choices, sampling: { ...choices.sampling }, instructions: "", turns: [], cost: 0,
});

export const chatHeadOf = (chat: Chat): ChatHead => ({ id: chat.id, title: chat.title, created: chat.created, updated: chat.updated });

/** The title made from the first message; a message of pictures alone has none. */
export const chatTitle = (text: string): string => titleOf(text);

// ---- Reading what was kept

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const amount = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);
export const validChatId = (id: string): boolean => /^[A-Za-z0-9_-]{1,64}$/.test(id);

export function parseChatChoices(value: unknown): ChatChoices {
  const fallback = defaultChatChoices();
  if (!isRecord(value)) return fallback;
  const model = validModelId(text(value.model)) ? text(value.model) : fallback.model;
  return { model, effort: validEffort(agentModel(model), text(value.effort)), sampling: parseSampling(value.sampling) };
}

function parseImages(value: unknown): ChatImage[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).filter(item => /^image\/(?:png|jpeg|gif|webp)$/.test(text(item.mediaType)) && text(item.data)).map(item => ({ mediaType: text(item.mediaType), data: text(item.data) }));
}

/** An answer that was coming when the program was closed is kept as stopped. */
function parseTurn(value: unknown): ChatTurn | null {
  if (!isRecord(value) || !text(value.id)) return null;
  if (value.role === "user") return { id: text(value.id), role: "user", text: text(value.text), images: parseImages(value.images) };
  if (value.role !== "assistant") return null;
  const state = ["done", "stopped", "failed"].includes(text(value.state)) ? text(value.state) as AssistantTurn["state"] : "stopped";
  return { id: text(value.id), role: "assistant", text: text(value.text), thought: text(value.thought), model: text(value.model), state, ...(text(value.error) ? { error: text(value.error) } : {}) };
}

/** A chat read from its file. Null when the file is not one. */
export function parseChat(raw: string): Chat | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!isRecord(value) || !validChatId(text(value.id)) || !Array.isArray(value.turns)) return null;
  return {
    id: text(value.id), title: text(value.title), named: value.named === true, created: amount(value.created), updated: amount(value.updated), ...parseChatChoices(value),
    instructions: text(value.instructions), turns: value.turns.map(parseTurn).filter((turn): turn is ChatTurn => !!turn), cost: amount(value.cost),
  };
}

export function parseChatHeads(raw: string): ChatHead[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter(isRecord).filter(item => validChatId(text(item.id))).map(item => ({ id: text(item.id), title: text(item.title), created: amount(item.created), updated: amount(item.updated) }));
  } catch { return []; }
}

/** The newest first; with a query only those whose title holds it, in any case of the letters. */
export function findChats(heads: readonly ChatHead[], query: string): ChatHead[] {
  const wanted = query.trim().toLocaleLowerCase();
  return [...heads].sort((a, b) => b.updated - a.updated).filter(head => !wanted || head.title.toLocaleLowerCase().includes(wanted));
}

// ---- What the model is given

/** The rules of the program, and after them the instructions of the chat. */
export function chatSystem(instructions: string, today: string): string {
  const rules = `You are a helpful assistant in TypeNova, a Markdown editor. Answer in the language the person writes in. Use Markdown when it helps: lists, tables, code blocks with a language. Today is ${today}.`;
  return instructions.trim() ? `${rules}\n\nThe person's instructions for this chat:\n${instructions.trim()}` : rules;
}

/** A careful guess of tokens: about four characters each, and a picture as a large one. */
const PICTURE_TOKENS = 1600;
export const tokenGuess = (value: string): number => Math.ceil(value.length / 4);
const turnTokens = (turn: ChatTurn): number => tokenGuess(turn.text) + (turn.role === "user" ? turn.images.length * PICTURE_TOKENS : 0) + 8;

/** How much of the chat a model is given: most of a small model, with room for its answer; a Claude model would take very much, which costs, so it gets as much as a session of the agent. */
export const chatBudget = (of: AgentModel): number => (isOutsideModel(of) ? Math.floor(of.context * .7) : Math.round(Math.min(of.context, DEFAULT_CONTEXT) * .85));

const userContent = (turn: Extract<ChatTurn, { role: "user" }>): Block[] => [
  ...turn.images.map(image => ({ type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } })),
  { type: "text", text: turn.text.trim() || "(see the picture)" },
];

/**
 * The messages for the next answer: the newest turns that fit in `budget` tokens, beginning with a message of the person. The last message of the person
 * is always there. Answers that failed are left out, and two messages of the same side one after another become one. `left`: turns that did not fit.
 */
export function chatMessages(turns: readonly ChatTurn[], budget: number): { messages: ApiMessage[]; left: number } {
  const useful = turns.filter(turn => (turn.role === "user" ? turn.text.trim() || turn.images.length : turn.state !== "failed" && turn.state !== "writing" && turn.text.trim()));
  let from = useful.length, used = 0;
  while (from > 0) {
    const cost = turnTokens(useful[from - 1]);
    if (used + cost > budget && from < useful.length) break;
    used += cost;
    from--;
  }
  while (from < useful.length && useful[from].role !== "user") from++;
  const messages: ApiMessage[] = [];
  for (const turn of useful.slice(from)) {
    const content = turn.role === "user" ? userContent(turn) : [{ type: "text", text: turn.text.trim() }];
    const last = messages[messages.length - 1];
    if (last?.role === turn.role) last.content = [...last.content, ...content];
    else messages.push({ role: turn.role, content });
  }
  return { messages, left: from };
}

/** The whole chat as Markdown, for the clipboard or a note. */
export function chatMarkdown(chat: Chat, names: { person: string; model: string }): string {
  const parts = chat.turns.filter(turn => turn.text.trim()).map(turn => `**${turn.role === "user" ? names.person : names.model}:**\n\n${turn.text.trim()}`);
  return `# ${chat.title || "Chat"}\n\n${parts.join("\n\n")}\n`;
}
