/** The chats of the "Chat" page on this computer: the list, and one file for each in the application data. A chat is read when it is opened and written a moment after it changed. */
import { BaseDirectory, mkdir, readTextFile, remove, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { createStore, newId } from "../app/data-store";
import { langText } from "../i18n/language";
import { showToast } from "../ui/toast";
import { chatHeadOf, defaultChatChoices, newChat, parseChat, parseChatChoices, parseChatHeads, type Chat, type ChatChoices, type ChatHead } from "./chat-model";

const FOLDER = "chat", base = { baseDir: BaseDirectory.AppData };
const CHOICES_KEY = "typenova.chat.choices", SAVE_DELAY_MS = 800;

const fileOf = (id: string): string => `${FOLDER}/${id}.json`;
const heads = createStore<ChatHead[]>("chat-sessions", () => [], raw => parseChatHeads(JSON.stringify(raw)));
export const chatsReady = heads.ready;
export const chatHeads = (): readonly ChatHead[] => heads.get();
export const onChatsChanged = heads.onChange;

/** The chats that were opened or made since the program started. */
const open = new Map<string, Chat>();
const timers = new Map<string, number>();
let queue: Promise<unknown> = Promise.resolve();
let complained = false;

async function write(chat: Chat): Promise<void> {
  try {
    await mkdir(FOLDER, { ...base, recursive: true });
    await writeTextFile(`${fileOf(chat.id)}.new`, JSON.stringify(chat), base);
    await rename(`${fileOf(chat.id)}.new`, fileOf(chat.id), { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
    complained = false;
  } catch (error) {
    console.warn("A chat could not be saved", error);
    if (!complained) showToast(langText("Nie udało się zapisać czatu. Zostaje do zamknięcia programu.", "The chat could not be saved. It stays until the program is closed."));
    complained = true;
  }
}

function saveNow(id: string): void {
  window.clearTimeout(timers.get(id));
  timers.delete(id);
  const chat = open.get(id);
  if (!chat) return;
  heads.set([chatHeadOf(chat), ...heads.get().filter(head => head.id !== id)]);
  queue = queue.then(() => (open.has(id) ? write(chat) : undefined));
}

/** The chat changed: its file follows in a moment. An empty one is not kept; a new one is in the list at once. */
export function saveChatSoon(chat: Chat): void {
  if (!chat.turns.length || timers.has(chat.id) || !open.has(chat.id)) return;
  if (!heads.get().some(head => head.id === chat.id)) { saveNow(chat.id); return; }
  timers.set(chat.id, window.setTimeout(() => saveNow(chat.id), SAVE_DELAY_MS));
}

export const flushChats = (): void => { for (const id of [...timers.keys()]) saveNow(id); };

export function createChat(choices: ChatChoices): Chat {
  const chat = newChat(newId(), choices, Date.now());
  open.set(chat.id, chat);
  return chat;
}

/** A chat by its id: the one that is open already, else read from its file. Null when there is none to be read. */
export async function openChat(id: string): Promise<Chat | null> {
  const known = open.get(id);
  if (known) return known;
  try {
    const chat = parseChat(await readTextFile(fileOf(id), base));
    if (chat && !open.has(id)) open.set(id, chat);
  } catch (error) { console.warn("A chat could not be read", error); }
  return open.get(id) ?? null;
}

export async function deleteChat(id: string): Promise<void> {
  window.clearTimeout(timers.get(id));
  timers.delete(id);
  open.delete(id);
  heads.set(heads.get().filter(head => head.id !== id));
  queue = queue.then(async () => { try { await remove(fileOf(id), base); } catch { /* it was never written */ } });
  await queue;
}

export async function renameChat(id: string, title: string): Promise<void> {
  const chat = await openChat(id);
  if (!chat) return;
  chat.title = title;
  chat.named = true;
  saveNow(id);
}

// ---- What a new chat begins with

export function lastChatChoices(): ChatChoices {
  try { const value: unknown = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "null"); return value ? parseChatChoices(value) : defaultChatChoices(); } catch { return defaultChatChoices(); }
}
export function rememberChatChoices({ model, effort, sampling }: ChatChoices): void {
  try { localStorage.setItem(CHOICES_KEY, JSON.stringify({ model, effort, sampling })); } catch { /* it is just not remembered */ }
}
