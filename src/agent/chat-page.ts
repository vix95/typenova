/** The "Chat" page: a conversation with a model of any provider, in the cloud or on this computer, without a folder and without tools. The chats are listed on the left; several may be answered at once. */
import { AI_ENABLED_EVENT, aiEnabled } from "../ai/ai-enabled";
import { openAiOptions } from "../ai/ai-options";
import { isDetachedWindow } from "../app/detached-window";
import { $ } from "../app/dom";
import { registerPage, showPage, shownPage } from "../app/pages";
import { relativeTime } from "../git-ui/git-graph";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { menuButton, openMenuAt, type MenuItem } from "../ui/menu-button";
import { askForName } from "../ui/name-dialog";
import { showActionToast, showToast } from "../ui/toast";
import { openActivity } from "./activity-view";
import { createChatComposer, openInstructions, type ChatComposer } from "./chat-composer";
import { chatMarkdown, chatTitle, findChats, type Chat, type ChatChoices, type ChatHead, type ChatImage } from "./chat-model";
import { answerChat, chatRunning, onChatWork, stopAllChats, stopChat } from "./chat-run";
import { chatHeads, chatsReady, createChat, deleteChat, flushChats, lastChatChoices, onChatsChanged, openChat, rememberChatChoices, renameChat, saveChatSoon } from "./chat-store";
import { ChatView, modelLabel } from "./chat-view";
import { openEngine } from "./engine-dialog";
import { openModelPicker } from "./model-picker";
import { hasAgentKey, knownModels, MODELS_EVENT, modelReady } from "./models";
import { openProviders } from "./providers-dialog";

const LAST_KEY = "typenova.chat.last";

let current: Chat | null = null;
/** What a chat that is not begun yet will have. */
let draft: { choices: ChatChoices; instructions: string } = { choices: lastChatChoices(), instructions: "" };
let query = "";
/** Chats that were answered while another one was in view. */
const unread = new Set<string>();

let view: ChatView, composer: ChatComposer;
const page = el("div", "chat-inner"), list = el("nav", "chat-list"), rows = el("div", "chat-rows"), head = el("header", "chat-head"), welcome = el("div", "chat-welcome");
const search = el("input", "chat-search");

const choicesNow = (): ChatChoices => current ?? draft.choices;
const titleNow = (chat: { title: string }): string => chat.title || langText("Nowy czat", "New chat");
const rememberLast = (id: string): void => { try { localStorage.setItem(LAST_KEY, id); } catch { /* it is just not remembered */ } };

// ---- Choosing what is shown

async function show(id: string): Promise<void> {
  const chat = await openChat(id);
  if (!chat) { await deleteChat(id); drawList(); return; }
  current = chat;
  unread.delete(id);
  rememberLast(id);
  draw();
  composer.focus();
}

function beginNew(): void {
  current = null;
  draft = { choices: lastChatChoices(), instructions: "" };
  draw();
  composer.focus();
}

function setChoices(change: Partial<ChatChoices>): void {
  const now = choicesNow();
  Object.assign(now, change);
  rememberChatChoices(now);
  if (current) { saveChatSoon(current); drawHead(); }
  composer.refresh();
}

function setInstructions(text: string): void {
  if (current) { current.instructions = text; saveChatSoon(current); } else draft.instructions = text;
  composer.refresh();
}

// ---- Sending

function send(text: string, images: ChatImage[]): void {
  if (!modelReady(choicesNow().model)) {
    composer.setText(text);
    if (hasAgentKey()) openModelPicker(choicesNow().model, item => setChoices({ model: item.id })); else openProviders();
    return;
  }
  if (!current) {
    current = createChat(draft.choices);
    current.instructions = draft.instructions;
    rememberLast(current.id);
  }
  if (!current.title && !current.named) current.title = chatTitle(text) || langText("Obraz", "Picture");
  current.turns.push({ id: crypto.randomUUID(), role: "user", text, images });
  current.updated = Date.now();
  saveChatSoon(current);
  draw();
  void answerChat(current);
}

/** The last answer goes, and the model is asked again, with the model chosen now. */
function again(chat: Chat): void {
  if (chatRunning(chat.id)) return;
  if (!modelReady(chat.model)) { showToast(langText("Wybierz dostępny model pod polem wiadomości.", "Choose an available model under the message field.")); return; }
  if (chat.turns[chat.turns.length - 1]?.role === "assistant") chat.turns.pop();
  void answerChat(chat);
}

// ---- The list of chats

async function rename(target: ChatHead): Promise<void> {
  const name = await askForName({ title: langText("Nazwa czatu", "Name of the chat"), label: langText("Nazwa", "Name"), initialValue: target.title, confirmLabel: langText("Zapisz", "Save"), validate: value => (value ? null : langText("Wpisz nazwę.", "Write a name.")) });
  if (name) { await renameChat(target.id, name); drawHead(); }
}

async function erase(target: ChatHead): Promise<void> {
  const sure = await appConfirm(langText(`Usunąć czat „${titleNow(target)}”? Rozmowa zniknie na stałe.`, `Delete the chat “${titleNow(target)}”? The conversation is gone for good.`), { confirmLabel: langText("Usuń", "Delete"), primaryAction: "cancel" });
  if (!sure) return;
  stopChat(target.id);
  // A new chat begins before the file is gone, so the deleted one is not shown meanwhile.
  if (current?.id === target.id) beginNew();
  await deleteChat(target.id);
}

async function copyChat(chat: Chat): Promise<void> {
  const text = chatMarkdown(chat, { person: langText("Ty", "You"), model: langText("Model", "Model") });
  try { await navigator.clipboard.writeText(text); showToast(langText("Skopiowano rozmowę jako Markdown.", "The conversation was copied as Markdown.")); } catch { showToast(langText("Nie udało się skopiować.", "It could not be copied.")); }
}

function chatItems(target: ChatHead): (MenuItem | null)[] {
  return [
    { label: langText("Zmień nazwę…", "Rename…"), run: () => void rename(target) },
    { label: langText("Usuń czat…", "Delete the chat…"), danger: true, run: () => void erase(target) },
  ];
}

function chatRow(item: ChatHead): HTMLElement {
  const row = el("div", "chat-row"), open = el("button", "side-row"), mark = el("span", "chat-row-mark"), time = relativeTime(new Date(item.updated).toISOString(), Date.now(), document.documentElement.lang || "en");
  const state = chatRunning(item.id) ? "running" : unread.has(item.id) ? "unread" : "";
  open.type = "button";
  mark.dataset.state = state;
  open.append(mark, el("span", "", titleNow(item)), el("small", "side-count", state === "running" ? langText("odpowiada", "answering") : state ? langText("nowa odpowiedź", "new answer") : time));
  if (current?.id === item.id) open.setAttribute("aria-current", "true");
  open.dataset.tooltip = titleNow(item);
  open.addEventListener("click", () => void show(item.id));
  const more = menuButton(iconButton("more", langText(`Więcej: ${titleNow(item)}`, `More: ${titleNow(item)}`), () => undefined, "icon-button chat-row-more"), langText("Polecenia czatu", "Commands of the chat"), () => chatItems(item));
  // A right click on the chat opens the same menu as its button.
  row.addEventListener("contextmenu", event => openMenuAt(more, event));
  row.append(open, more);
  return row;
}

let listTimer = 0;
function drawList(): void {
  window.clearTimeout(listTimer);
  // An open menu belongs to a row that would go: the list waits until it is closed.
  if (rows.querySelector(".pop-menu:not([hidden])")) { listTimer = window.setTimeout(drawList, 250); return; }
  const top = rows.scrollTop, found = findChats(chatHeads(), query);
  list.setAttribute("aria-label", langText("Czaty", "Chats"));
  search.placeholder = langText("Szukaj czatów", "Search the chats");
  search.setAttribute("aria-label", search.placeholder);
  rows.replaceChildren(...found.map(chatRow));
  if (!found.length) rows.append(el("p", "muted chat-none", chatHeads().length ? langText("Żaden czat nie pasuje.", "No chat matches.") : langText("Tu pojawią się Twoje czaty.", "Your chats will appear here.")));
  rows.scrollTop = top;
  const works = chatHeads().filter(item => chatRunning(item.id)).length;
  $("chatCount").textContent = works ? String(works) : "";
}

// ---- The head of the conversation

function headItems(chat: Chat): (MenuItem | null)[] {
  return [
    { label: langText("Zmień nazwę…", "Rename…"), run: () => void rename(chat) },
    { label: langText("Instrukcje czatu…", "Instructions of the chat…"), run: () => openInstructions(chat.instructions, setInstructions) },
    { label: langText("Kopiuj rozmowę jako Markdown", "Copy the conversation as Markdown"), disabled: !chat.turns.length, run: () => void copyChat(chat) },
    { label: langText("Dziennik aktywności…", "Activity log…"), run: openActivity },
    { label: langText("Dostawcy modeli…", "Model providers…"), run: openProviders },
    { label: langText("Modele lokalne…", "Local models…"), run: openEngine },
    null,
    { label: langText("Usuń czat…", "Delete the chat…"), danger: true, run: () => void erase(chat) },
  ];
}

// The head stays the same element, so that an open menu stays open while an answer comes.
const headNow = el("div", "chat-head-now"), moreButton = iconButton("more", "", () => undefined), moreMenu = menuButton(moreButton, "", () => (current ? headItems(current) : []));
head.append(headNow, moreMenu);

function drawHead(): void {
  const chat = current;
  head.hidden = !chat;
  if (!chat) return;
  const cost = chat.cost >= .01 ? ` · ${langText(`${chat.cost.toFixed(2).replace(".", ",")} $`, `$${chat.cost.toFixed(2)}`)}` : "";
  const names = el("div", "chat-names-now"), about = el("small", "", `${modelLabel(chat.model)}${cost}`);
  if (cost) about.dataset.tooltip = langText("Koszt czatu: szacunek według cennika", "Cost of the chat: estimated from the price list");
  names.append(el("h1", "", titleNow(chat)), about);
  headNow.replaceChildren(names);
  moreButton.dataset.tooltip = langText("Więcej poleceń czatu", "More commands of the chat");
  moreButton.setAttribute("aria-label", moreButton.dataset.tooltip);
  moreMenu.querySelector(".pop-menu")!.setAttribute("aria-label", langText("Polecenia czatu", "Commands of the chat"));
}

function drawWelcome(): void {
  welcome.hidden = !!current;
  if (current) return;
  welcome.replaceChildren(
    el("h1", "", langText("O czym porozmawiamy?", "What shall we talk about?")),
    el("p", "", langText("Rozmowa z wybranym modelem: w chmurze albo na tym komputerze. Czat nie ma dostępu do Twoich plików. Do pracy w projekcie służy strona Kod.", "A conversation with the model you choose: in the cloud or on this computer. The chat has no access to your files. The Code page is for work in a project.")),
  );
  if (hasAgentKey()) return;
  const note = el("div", "chat-note is-info");
  note.append(
    el("p", "", langText("Potrzebny jest dostawca modeli: klucz API Claude, inna usługa w chmurze albo model lokalny. Klucze są szyfrowane i zostają na tym komputerze.", "A provider of models is needed: a Claude API key, another cloud service or a local model. Keys are encrypted and stay on this computer.")),
    textButton("primary", langText("Dodaj klucz API Claude", "Add the Claude API key"), () => openAiOptions()),
    textButton("", langText("Modele lokalne…", "Local models…"), openEngine),
    textButton("", langText("Inni dostawcy…", "Other providers…"), openProviders),
  );
  welcome.append(note);
}

function draw(): void {
  page.classList.toggle("is-new", !current);
  view.element.hidden = !current;
  view.show(current);
  drawHead();
  drawWelcome();
  drawList();
  composer.refresh();
}

// ---- The page

/** Chats that were being answered when they were last looked at: the list and the head change only when that does, not with every word. */
const answering = new Set<string>();

function onWork(chat: Chat): void {
  const running = chatRunning(chat.id), mine = current?.id === chat.id;
  if (mine) view.changed();
  if (running === answering.has(chat.id)) return;
  if (running) answering.add(chat.id); else answering.delete(chat.id);
  if (!running && !(shownPage() === "chat" && mine)) {
    unread.add(chat.id);
    showActionToast(langText(`Model odpowiedział: ${titleNow(chat)}`, `The model has answered: ${titleNow(chat)}`), langText("Pokaż", "Show"), () => { showPage("chat"); void show(chat.id); });
  }
  if (mine) { drawHead(); composer.refresh(); }
  drawList();
}

function build(): void {
  view = new ChatView({ again });
  composer = createChatComposer({
    choices: choicesNow, setChoices, instructions: () => current?.instructions ?? draft.instructions, setInstructions,
    running: () => !!current && chatRunning(current.id), send, stop: () => { if (current) stopChat(current.id); },
  });
  search.type = "search";
  search.autocomplete = "off";
  search.spellcheck = false;
  search.addEventListener("input", () => { query = search.value; drawList(); });
  list.append(textButton("plain-button chat-new", langText("Nowy czat", "New chat"), beginNew, "plus"), search, rows);
  const main = el("div", "chat-main"), foot = el("div", "chat-foot");
  foot.append(composer.element);
  main.append(head, welcome, view.element, foot);
  page.append(list, main);
  $("chatPage").append(page);
  page.addEventListener("keydown", event => { if (event.key === "Escape" && current && chatRunning(current.id) && !event.defaultPrevented) { event.preventDefault(); stopChat(current.id); } });
}

function label(): void {
  $("chatPage").setAttribute("aria-label", langText("Czat: rozmowa z modelem", "Chat: talking with a model"));
  const newButton = list.querySelector(".chat-new > span");
  if (newButton) newButton.textContent = langText("Nowy czat", "New chat");
  draw();
}

/** The page is opened: the chat that was shown last, or a new one. */
async function opened(): Promise<void> {
  if (!current) {
    await chatsReady;
    const last = localStorage.getItem(LAST_KEY);
    if (last && chatHeads().some(item => item.id === last)) { await show(last); return; }
  }
  if (current) unread.delete(current.id);
  draw();
  composer.focus();
}

export function openChatPage(newOne = false): void { if (!aiEnabled()) return; showPage("chat"); if (newOne) beginNew(); }

export function initChatPage(): void {
  // A window with one document taken out of the main one has only that document.
  if (isDetachedWindow) { $("sidebarChatTab").hidden = true; return; }
  build();
  registerPage("chat", { element: "chatPage", button: "sidebarChatTab", shown: () => void opened() });
  onChatWork(onWork);
  onChatsChanged(drawList);
  document.addEventListener(MODELS_EVENT, () => {
    if (knownModels().length && !modelReady(draft.choices.model)) draft.choices.model = knownModels()[0].id;
    drawHead();
    drawWelcome();
    composer.refresh();
  });
  document.addEventListener("typenova:language-changed", label);
  document.addEventListener(AI_ENABLED_EVENT, () => { if (!aiEnabled()) { stopAllChats(); if (shownPage() === "chat") showPage(null); } });
  window.addEventListener("beforeunload", flushChats);
  label();
}
