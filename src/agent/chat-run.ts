/** Asks the model of a chat for its next answer, which grows in the chat while it comes. Several chats may be answered at once; each can be stopped. */
import { agentModel, costOf, requestBody, validEffort } from "./agent-model";
import { Stopped } from "./agent-backend";
import { askWithRetry } from "./ask-model";
import { chatBudget, chatMessages, chatSystem, tokenGuess, type AssistantTurn, type Chat } from "./chat-model";
import { saveChatSoon } from "./chat-store";
import { failureText } from "./failure-text";
import { knownModels } from "./models";
import type { Answer } from "./stream-model";

const running = new Map<string, AbortController>();
const busy = new Set<string>();
const listeners = new Set<(chat: Chat) => void>();

export const chatRunning = (id: string): boolean => running.has(id);
/** The service was busy and is asked again in a moment. */
export const chatWaiting = (id: string): boolean => busy.has(id);
/** `listener` is told whenever a chat changed while it is answered, and when the answer is over. */
export const onChatWork = (listener: (chat: Chat) => void): void => { listeners.add(listener); };
const tell = (chat: Chat): void => { for (const listener of listeners) listener(chat); };

export const stopChat = (id: string): void => running.get(id)?.abort();
export const stopAllChats = (): void => { for (const controller of running.values()) controller.abort(); };

const today = (): string => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; };
const partsOf = (answer: Answer, type: "text" | "thinking"): string => answer.blocks.filter(block => block?.type === type).map(block => String((type === "text" ? block.text : block.thinking) ?? "")).join("");

/** Adds the answer to the last message of the chat. */
export async function answerChat(chat: Chat): Promise<void> {
  if (running.has(chat.id)) return;
  const of = agentModel(chat.model, knownModels()), system = chatSystem(chat.instructions, today());
  const { messages } = chatMessages(chat.turns, Math.max(1000, chatBudget(of) - tokenGuess(system)));
  if (!messages.length) return;
  const turn: AssistantTurn = { id: crypto.randomUUID(), role: "assistant", text: "", thought: "", model: chat.model, state: "writing" };
  const controller = new AbortController();
  chat.turns.push(turn);
  running.set(chat.id, controller);
  tell(chat);
  const show = (answer: Answer): void => { turn.text = partsOf(answer, "text"); turn.thought = partsOf(answer, "thinking"); tell(chat); };
  try {
    const request = requestBody({ model: of, effort: validEffort(of, chat.effort), system, tools: [], messages });
    const answer = await askWithRetry(request, {
      signal: controller.signal, of, sampling: chat.sampling, onChange: show,
      restart: () => { turn.text = ""; turn.thought = ""; tell(chat); },
      waiting: on => { if (on) busy.add(chat.id); else busy.delete(chat.id); tell(chat); },
    });
    show(answer);
    chat.cost += costOf(of, answer.usage);
    turn.state = turn.text.trim() ? "done" : "failed";
    if (turn.state === "failed") turn.error = answer.declined ?? (answer.stop === "refusal" ? "refusal" : "empty");
  } catch (error) {
    if (error instanceof Stopped) {
      if (error.answer) show(error.answer);
      turn.state = "stopped";
    } else {
      turn.state = "failed";
      turn.error = failureText(error);
    }
  } finally {
    running.delete(chat.id);
    busy.delete(chat.id);
    chat.updated = Date.now();
    saveChatSoon(chat);
    tell(chat);
  }
}
