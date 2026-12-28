/** The conversation of a chat: the messages of the person and the answers of the model as Markdown, one under the other. Only what changed is drawn again, at most once a frame, and the view follows the end while the person is there. */
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { agentModel } from "./agent-model";
import { drawAnswer } from "./answer-view";
import type { AssistantTurn, Chat, ChatTurn } from "./chat-model";
import { chatRunning, chatWaiting } from "./chat-run";
import { knownModels } from "./models";

const NEAR_END_PX = 80, NO_FILES: ReadonlySet<string> = new Set(), NO_FOLDER = { folder: "" };

export interface ChatViewHost {
  /** Asks again for the last answer, in place of the one there is. */
  again: (chat: Chat) => void;
}

export const modelLabel = (id: string): string => agentModel(id, knownModels()).label;

function failureWords(turn: AssistantTurn): string {
  if (turn.error === "empty") return langText("Model nie odpowiedział.", "The model gave no answer.");
  if (turn.error === "refusal") return langText("Model odmówił odpowiedzi.", "The model declined to answer.");
  return turn.error ?? langText("Nie udało się uzyskać odpowiedzi.", "The answer could not be had.");
}

async function copy(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); showToast(langText("Skopiowano odpowiedź.", "The answer was copied.")); } catch { showToast(langText("Nie udało się skopiować.", "It could not be copied.")); }
}

export class ChatView {
  readonly element = el("div", "chat-conversation");
  private readonly scroller = el("div", "chat-scroll");
  private readonly list = el("div", "chat-entries");
  private chat: Chat | null = null;
  private readonly nodes = new Map<string, { node: HTMLElement; key: string }>();
  private readonly opened = new Map<string, boolean>();
  private frame = 0;

  constructor(private readonly host: ChatViewHost) {
    this.scroller.tabIndex = 0;
    this.scroller.setAttribute("role", "log");
    this.scroller.append(this.list);
    this.element.append(this.scroller);
  }

  show(next: Chat | null): void {
    if (this.chat !== next) { this.chat = next; this.nodes.clear(); this.opened.clear(); this.list.replaceChildren(); }
    this.scroller.setAttribute("aria-label", langText("Rozmowa z modelem", "Conversation with the model"));
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.draw(true);
    this.toEnd();
  }

  changed(): void { this.frame ||= requestAnimationFrame(() => this.draw(false)); }
  toEnd(): void { this.scroller.scrollTop = this.scroller.scrollHeight; }

  private atEnd(): boolean { return this.scroller.scrollHeight - this.scroller.scrollTop - this.scroller.clientHeight < NEAR_END_PX; }
  private isLast(turn: ChatTurn): boolean { return this.chat?.turns[this.chat.turns.length - 1] === turn; }

  private keyOf(turn: ChatTurn): string {
    const chat = this.chat!, base = `${turn.text.length}|${document.documentElement.lang}`;
    if (turn.role === "user") return base;
    return `${base}|${turn.thought.length}|${turn.state}|${this.isLast(turn) && !chatRunning(chat.id)}|${chatWaiting(chat.id)}`;
  }

  private draw(all: boolean): void {
    this.frame = 0;
    const follow = this.atEnd(), turns = this.chat?.turns ?? [], known = new Set(turns.map(turn => turn.id));
    for (const [id, { node }] of this.nodes) if (!known.has(id)) { node.remove(); this.nodes.delete(id); }
    let after: HTMLElement | null = null;
    for (const turn of turns) {
      const drawn = this.nodes.get(turn.id), key = this.keyOf(turn);
      if (!drawn || drawn.key !== key || all) {
        const node = turn.role === "user" ? this.userNode(turn) : this.answerNode(turn);
        node.dataset.turn = turn.id;
        if (drawn) drawn.node.replaceWith(node); else if (after) after.after(node); else this.list.prepend(node);
        this.nodes.set(turn.id, { node, key });
      }
      after = this.nodes.get(turn.id)!.node;
    }
    if (follow) this.toEnd();
  }

  private userNode(turn: Extract<ChatTurn, { role: "user" }>): HTMLElement {
    const box = el("div", "chat-user");
    if (turn.images.length) {
      const row = el("div", "chat-user-pictures");
      for (const [index, image] of turn.images.entries()) {
        const shown = el("img");
        shown.src = `data:${image.mediaType};base64,${image.data}`;
        shown.alt = langText(`Załączony obraz ${index + 1}`, `Attached picture ${index + 1}`);
        row.append(shown);
      }
      box.append(row);
    }
    if (turn.text) box.append(el("p", "", turn.text));
    return box;
  }

  private answerNode(turn: AssistantTurn): HTMLElement {
    const chat = this.chat!, box = el("div", "chat-turn"), writing = turn.state === "writing";
    if (turn.thought.trim()) {
      const thought = el("details", "chat-thought");
      thought.open = this.opened.get(turn.id) ?? false;
      thought.addEventListener("toggle", () => this.opened.set(turn.id, thought.open));
      thought.append(el("summary", "", langText("Przemyślenia", "Thoughts")), el("p", "", turn.thought.trim()));
      box.append(thought);
    }
    if (turn.text.trim()) {
      const words = el("div", "chat-answer markdown-body");
      drawAnswer(words, turn.text, NO_FOLDER, NO_FILES, !writing);
      box.append(words);
    }
    if (writing) box.append(this.statusLine(chat, turn));
    if (turn.state === "failed") {
      const note = el("div", "chat-note is-error");
      note.append(el("p", "", failureWords(turn)));
      if (this.isLast(turn) && !chatRunning(chat.id)) note.append(textButton("plain-button", langText("Spróbuj ponownie", "Try again"), () => this.host.again(chat), "restart"));
      box.append(note);
    }
    if (!writing && turn.state !== "failed") box.append(this.actions(chat, turn));
    return box;
  }

  private statusLine(chat: Chat, turn: AssistantTurn): HTMLElement {
    const line = el("div", "chat-status");
    line.setAttribute("role", "status");
    const words = chatWaiting(chat.id) ? langText("Usługa jest zajęta, zaraz spróbuję ponownie", "The service is busy, trying again in a moment") : turn.text ? langText("Pisze", "Writing") : langText("Myśli", "Thinking");
    line.append(el("span", "chat-pulse"), el("span", "", words));
    return line;
  }

  private actions(chat: Chat, turn: AssistantTurn): HTMLElement {
    const row = el("div", "chat-actions");
    if (turn.text.trim()) row.append(iconButton("copy", langText("Kopiuj odpowiedź", "Copy the answer"), () => void copy(turn.text.trim()), "icon-button chat-action"));
    if (this.isLast(turn) && !chatRunning(chat.id)) row.append(iconButton("restart", langText("Odpowiedz ponownie", "Answer again"), () => this.host.again(chat), "icon-button chat-action"));
    const about = el("small", "chat-model", modelLabel(turn.model));
    if (turn.state === "stopped") about.textContent = `${about.textContent} · ${langText("przerwano", "stopped")}`;
    row.append(about);
    return row;
  }
}
