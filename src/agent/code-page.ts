/** The "Code" page: the sessions of the agent on the left, the conversation in the middle, and beside it the steps and the changed files. Several sessions may be at work at once; the list shows which, and which wait for the person. */
import { open as chooseFolder } from "@tauri-apps/plugin-dialog";
import { AI_ENABLED_EVENT, aiEnabled } from "../ai/ai-enabled";
import { openAiOptions } from "../ai/ai-options";
import { isDetachedWindow } from "../app/detached-window";
import { $ } from "../app/dom";
import { onPageChanged, registerPage, showPage, shownPage } from "../app/pages";
import { documentState } from "../documents/document-state";
import { basename } from "../filesystem/path-utils";
import { gitOverview, gitRepoRoot } from "../git-ui/git-api";
import { relativeTime } from "../git-ui/git-graph";
import { cloneRepository } from "../git-ui/git-repo-actions";
import { langText } from "../i18n/language";
import { defaultTerminalRoot } from "../terminal/terminal-store";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { menuButton, type MenuItem } from "../ui/menu-button";
import { askForName } from "../ui/name-dialog";
import { showActionToast } from "../ui/toast";
import { listFiles, readContext, stopCommand } from "./agent-backend";
import { compactNow, say, tryAgain } from "./agent-loop";
import { agentModel } from "./agent-model";
import { isRunning, isWaiting, onSessionWork, setStaying, stayingIn, stopAll, stopRun, type Message } from "./agent-run";
import { createChanges, type ChangesView } from "./changes-view";
import { createComposer, tokens, type Composer } from "./composer";
import { listed, type Listed } from "./context-model";
import { ConversationView } from "./conversation-view";
import { hasAgentKey, installModels, knownModels } from "./models";
import { createSession, deleteSession, flushSessions, lastChoices, onSessionsChanged, openSession, rememberChoices, renameSession, rulesOf, sessionHeads, sessionsReady, setRules } from "./session-store";
import { groupHeads, type Choices, type Session, type SessionHead } from "./session-model";

const SIDE_KEY = "typenova.agent.side", LAST_KEY = "typenova.agent.last", FILES_FRESH_MS = 20_000;
const INIT = "Get to know this project: its purpose, its structure, how it is built, run and tested, and the conventions its code follows. Then write what an agent that comes here for the first time has to know into CLAUDE.md in this folder, short and exact: the commands, the structure in a few lines, the rules that cannot be seen from a single file. If there is a CLAUDE.md already, read it and improve it. Leave out what is obvious from the names of the files.";

let current: Session | null = null;
let draft: { folder: string | null; choices: Choices } = { folder: null, choices: lastChoices() };
let branch: string | null = null;
let commands: Listed[] = [];
let files: { folder: string; at: number; list: Promise<string[]> } | null = null;
let sideOpen = localStorage.getItem(SIDE_KEY) !== "closed";
/** In a narrow window the steps and changes lie over the conversation, so there they are shown only when asked for. */
const narrow = window.matchMedia("(max-width: 1180px)");
let sideOver = false;
const sideShown = (): boolean => (narrow.matches ? sideOver : sideOpen);
const unread = new Set<string>();

let conversation: ConversationView, composer: Composer, changes: ChangesView;
const page = el("div", "code-inner"), list = el("nav", "code-sessions"), head = el("header", "code-head"), welcome = el("div", "code-welcome");

const folderNow = (): string | null => current?.folder ?? draft.folder;
const choicesNow = (): Choices => current ?? draft.choices;
const titleNow = (session: { title: string }): string => session.title || langText("Nowa sesja", "New session");

// ---- What belongs to the folder

async function lookAtFolder(): Promise<void> {
  const folder = folderNow();
  branch = null; commands = []; files = null;
  if (!folder) { drawHead(); return; }
  const [context, repo] = await Promise.all([readContext(folder).catch(() => null), gitRepoRoot(folder).catch(() => null)]);
  const overview = repo ? await gitOverview(repo).catch(() => null) : null;
  if (folder !== folderNow()) return;
  commands = context ? listed(context) : [];
  branch = overview?.head ?? null;
  drawHead();
  if (!current) drawWelcome();
  conversation.setFiles(await filesNow());
}

/** The files of the folder, read again after a while: the agent makes new ones. */
function filesNow(): Promise<string[]> {
  const folder = folderNow();
  if (!folder) return Promise.resolve([]);
  if (!files || files.folder !== folder || Date.now() - files.at > FILES_FRESH_MS) files = { folder, at: Date.now(), list: listFiles(folder).catch(() => []) };
  return files.list;
}

// ---- Choosing what is shown

const rememberLast = (id: string): void => { try { localStorage.setItem(LAST_KEY, id); } catch { /* it is just not remembered */ } };

async function show(id: string): Promise<void> {
  const session = await openSession(id);
  if (!session) { await deleteSession(id); drawList(); return; }
  current = session;
  unread.delete(id);
  rememberLast(id);
  draw();
  void lookAtFolder();
  composer.focus();
}

function beginNew(folder: string | null = folderNow()): void {
  draft = { folder: folder ?? defaultTerminalRoot(), choices: lastChoices() };
  current = null;
  draw();
  void lookAtFolder();
  composer.focus();
}

function setChoices(change: Partial<Choices>): void {
  const now = choicesNow();
  Object.assign(now, change);
  rememberChoices(now);
  if (current) { changes.show(current); drawHead(); }
  composer.refresh();
}

async function pickFolder(): Promise<void> {
  const chosen = await chooseFolder({ directory: true, multiple: false, recursive: true, title: langText("Wybierz folder albo repozytorium dla agenta", "Choose the folder or repository for the agent") });
  if (typeof chosen === "string") beginNew(chosen);
}

/** The folders to begin in: the open ones, those of earlier sessions, another one, or a repository from the web. */
function folderItems(): (MenuItem | null)[] {
  const same = (a: string, b: string): boolean => a.replace(/\\/g, "/").toLowerCase() === b.replace(/\\/g, "/").toLowerCase();
  const known = [...documentState.projectRoots];
  for (const group of groupHeads(sessionHeads())) if (!known.some(folder => same(folder, group.folder))) known.push(group.folder);
  return [
    ...known.slice(0, 12).map(folder => ({ label: `${basename(folder)} (${folder})`, checked: !!draft.folder && same(draft.folder, folder), run: () => beginNew(folder) })),
    ...(known.length ? [null] : []),
    { label: langText("Inny folder…", "Another folder…"), run: () => void pickFolder() },
    { label: langText("Sklonuj repozytorium…", "Clone a repository…"), run: () => void cloneRepository().then(cloned => { if (cloned) beginNew(documentState.projectRoots[documentState.projectRoots.length - 1] ?? null); }) },
  ];
}

// ---- Sending

function send(message: Message): void {
  const own = /^\/(compact|clear|init)\s*$/.exec(message.text)?.[1];
  if (own === "clear") { beginNew(); return; }
  if (own === "compact") { if (current && !isRunning(current.id)) void compactNow(current); return; }
  if (!hasAgentKey()) { composer.setText(message.text); openAiOptions(); return; }
  if (!current) {
    if (!draft.folder) { composer.setText(message.text); void pickFolder(); return; }
    current = createSession(draft.folder, { ...draft.choices });
    rememberLast(current.id);
    draw();
    void lookAtFolder();
  }
  void say(current, own === "init" ? { ...message, text: INIT } : message, branch);
  conversation.toEnd();
}

// ---- The list of sessions

async function rename(target: SessionHead): Promise<void> {
  const name = await askForName({ title: langText("Nazwa sesji", "Name of the session"), label: langText("Nazwa", "Name"), initialValue: target.title, confirmLabel: langText("Zapisz", "Save"), validate: value => (value ? null : langText("Wpisz nazwę.", "Write a name.")) });
  if (name) { await renameSession(target.id, name); drawHead(); }
}

async function erase(target: SessionHead): Promise<void> {
  const sure = await appConfirm(langText(`Usunąć sesję „${titleNow(target)}”? Rozmowa zniknie na stałe. Zmienione pliki zostają.`, `Delete the session “${titleNow(target)}”? The conversation is gone for good. The changed files stay.`), { confirmLabel: langText("Usuń", "Delete"), primaryAction: "cancel" });
  if (!sure) return;
  stopRun(target.id);
  for (const id of stayingIn(target.id)) void stopCommand(id);
  await deleteSession(target.id);
  if (current?.id === target.id) beginNew(target.folder);
}

function sessionRow(item: SessionHead): HTMLElement {
  const row = el("div", "code-session"), open = el("button", "side-row"), mark = el("span", "code-session-mark"), time = relativeTime(new Date(item.updated).toISOString(), Date.now(), document.documentElement.lang || "en");
  const state = isWaiting(item.id) ? "waiting" : isRunning(item.id) ? "running" : unread.has(item.id) ? "unread" : "";
  const words = { waiting: langText("czeka na Ciebie", "waits for you"), running: langText("pracuje", "at work"), unread: langText("skończone", "finished"), "": "" }[state];
  open.type = "button";
  mark.dataset.state = state;
  open.append(mark, el("span", "", titleNow(item)), el("small", "side-count", words || time));
  if (current?.id === item.id) open.setAttribute("aria-current", "true");
  open.dataset.tooltip = `${titleNow(item)}\n${item.folder}`;
  open.addEventListener("click", () => void show(item.id));
  row.append(open, menuButton(iconButton("more", langText(`Więcej: ${titleNow(item)}`, `More: ${titleNow(item)}`), () => undefined, "icon-button code-session-more"), langText("Polecenia sesji", "Commands of the session"), () => [
    { label: langText("Zmień nazwę…", "Rename…"), run: () => void rename(item) },
    { label: langText("Usuń sesję…", "Delete the session…"), danger: true, run: () => void erase(item) },
  ]));
  return row;
}

function drawList(): void {
  const top = list.scrollTop, groups = groupHeads(sessionHeads());
  list.setAttribute("aria-label", langText("Sesje agenta", "Sessions of the agent"));
  list.replaceChildren(textButton("plain-button code-new", langText("Nowa sesja", "New session"), () => beginNew(), "plus"), ...groups.flatMap(group => [el("div", "side-label", basename(group.folder)), ...group.heads.map(sessionRow)]));
  if (!groups.length) list.append(el("p", "muted code-none", langText("Tu pojawią się Twoje sesje.", "Your sessions will appear here.")));
  list.scrollTop = top;
  const waits = sessionHeads().filter(item => isWaiting(item.id)).length, works = sessionHeads().filter(item => isRunning(item.id)).length, badge = $("codeCount");
  badge.textContent = waits ? langText("czeka", "waits") : works ? String(works) : "";
  badge.classList.toggle("is-waiting", waits > 0);
}

// ---- The head of the conversation

function sessionMenu(session: Session): (MenuItem | null)[] {
  const rules = rulesOf(session.folder), staying = stayingIn(session.id);
  return [
    { label: langText("Zmień nazwę…", "Rename…"), run: () => void rename(session) },
    { label: langText("Podsumuj rozmowę i zwolnij miejsce", "Sum the conversation up and make room"), disabled: isRunning(session.id) || !session.messages.length, run: () => void compactNow(session) },
    { label: langText("Nowa sesja w tym folderze", "New session in this folder"), run: () => beginNew(session.folder) },
    ...(staying.length ? [{ label: langText(`Zatrzymaj polecenia w tle (${staying.length})`, `Stop the commands in the background (${staying.length})`), run: () => { for (const id of staying) void stopCommand(id).then(() => setStaying(session, id, false)); } }] : []),
    ...(rules.length ? [{ label: langText(`Zapomnij dozwolone polecenia (${rules.length})`, `Forget the allowed commands (${rules.length})`), run: () => setRules(session.folder, []) }] : []),
    null,
    { label: langText("Usuń sesję…", "Delete the session…"), danger: true, run: () => void erase(session) },
  ];
}

function meter(session: Session): HTMLElement {
  const box = el("span", "code-meter"), bar = el("span", "code-meter-bar"), fill = el("span"), share = Math.min(1, session.context / session.contextSize);
  const amount = Math.max(session.cost, .01).toFixed(2), little = session.cost < .01 ? "< " : "", cost = session.cost ? ` · ${little}${langText(`${amount.replace(".", ",")} $`, `$${amount}`)}` : "";
  fill.style.width = `${Math.round(share * 100)}%`;
  bar.append(fill);
  box.append(bar, el("span", "", `${Math.round(share * 100)}%${cost}`));
  const label = langText(`Kontekst: ${tokens(session.context)} z ${tokens(session.contextSize)} tokenów. Koszt sesji: około ${session.cost.toFixed(2)} $ (szacunek według cennika).`, `Context: ${tokens(session.context)} of ${tokens(session.contextSize)} tokens. Cost of the session: about $${session.cost.toFixed(2)} (estimated from the price list).`);
  box.dataset.tooltip = label;
  box.tabIndex = 0;
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", label);
  return box;
}

function toggleSide(): void {
  if (narrow.matches) sideOver = !sideOver;
  else { sideOpen = !sideOpen; try { localStorage.setItem(SIDE_KEY, sideOpen ? "open" : "closed"); } catch { /* it is just not remembered */ } }
  drawHead();
}

function drawHead(): void {
  const session = current;
  head.hidden = !session;
  page.classList.toggle("is-side-open", !!session && sideShown());
  if (!session) return;
  const names = el("div", "code-names-now"), where = el("small", "", [basename(session.folder), branch].filter(Boolean).join(" · ")), count = changes.count();
  where.dataset.tooltip = session.folder;
  names.append(el("h1", "", titleNow(session)), where);
  const side = textButton("code-choice", `${langText("Zmiany", "Changes")}${count ? ` ${count}` : ""}`, toggleSide);
  side.setAttribute("aria-pressed", String(sideShown()));
  side.dataset.tooltip = langText("Pokaż albo ukryj kroki i zmienione pliki", "Show or hide the steps and the changed files");
  head.replaceChildren(names, meter(session), side, menuButton(iconButton("more", langText("Więcej poleceń sesji", "More commands of the session"), () => undefined), langText("Polecenia sesji", "Commands of the session"), () => sessionMenu(session)));
}

function drawWelcome(): void {
  welcome.hidden = !!current;
  if (current) return;
  const folder = draft.folder, choose = el("button", "plain-button code-folder");
  choose.type = "button";
  choose.innerHTML = ICONS.folder;
  choose.append(el("b", "", folder ? basename(folder) : langText("Wybierz folder albo repozytorium", "Choose a folder or a repository")));
  if (folder && branch) choose.append(el("small", "", branch));
  if (folder) choose.dataset.tooltip = folder;
  choose.insertAdjacentHTML("beforeend", ICONS.chevronDown);
  welcome.replaceChildren(
    el("h1", "", langText("Co robimy?", "What shall we do?")),
    el("p", "", langText("Agent czyta projekt, zmienia pliki i uruchamia polecenia w wybranym folderze. Korzysta z Twoich instrukcji (CLAUDE.md), umiejętności i poleceń.", "The agent reads the project, changes files and runs commands in the folder you choose. It uses your instructions (CLAUDE.md), skills and commands.")),
    menuButton(choose, langText("Folder sesji", "Folder of the session"), folderItems),
  );
  if (hasAgentKey()) return;
  const note = el("div", "code-note is-info");
  note.append(el("p", "", langText("Do pracy potrzebny jest klucz API Claude. Płacisz dostawcy za zużycie; klucz jest szyfrowany i zostaje na tym komputerze.", "A Claude API key is needed. You pay the provider for what is used; the key is encrypted and stays on this computer.")), textButton("primary", langText("Dodaj klucz API", "Add the API key"), () => openAiOptions()));
  welcome.append(note);
}

function draw(): void {
  page.classList.toggle("is-new", !current);
  conversation.element.hidden = !current;
  conversation.show(current);
  changes.show(current);
  drawHead();
  drawWelcome();
  drawList();
  composer.refresh();
}

// ---- The page

/** Says when a session that is not in view has finished or asks something. */
const before = new Map<string, string>();
function tell(session: Session): void {
  const state = isWaiting(session.id) ? "waiting" : isRunning(session.id) ? "running" : "", last = before.get(session.id) ?? "";
  if (state === last) return;
  before.set(session.id, state);
  const inView = shownPage() === "code" && current?.id === session.id;
  if (!inView && (state === "waiting" || (!state && last))) {
    if (!state) unread.add(session.id);
    showActionToast(state ? langText(`Agent czeka na Twoją decyzję: ${titleNow(session)}`, `The agent waits for your decision: ${titleNow(session)}`) : langText(`Agent skończył: ${titleNow(session)}`, `The agent has finished: ${titleNow(session)}`), langText("Pokaż", "Show"), () => { showPage("code"); void show(session.id); });
  }
  drawList();
  if (current?.id !== session.id) return;
  composer.refresh();
  if (!state) { files = null; changes.show(session); document.dispatchEvent(new CustomEvent("typenova:git-changed")); }
}

let headFrame = 0;
function onWork(session: Session, entry: Parameters<Parameters<typeof onSessionWork>[0]>[1]): void {
  tell(session);
  if (current?.id !== session.id) return;
  conversation.changed(entry);
  if (entry?.kind === "tool" && (entry.name === "edit_file" || entry.name === "write_file" || entry.name === "update_todos") && entry.state === "done") changes.show(session);
  headFrame ||= requestAnimationFrame(() => { headFrame = 0; drawHead(); composer.refresh(); });
}

function build(): void {
  conversation = new ConversationView(session => void tryAgain(session));
  changes = createChanges(() => drawHead());
  composer = createComposer({
    choices: choicesNow, setChoices, canSetWeb: () => !current, running: () => !!current && isRunning(current.id), send, stop: () => { if (current) stopRun(current.id); }, commands: () => commands, files: filesNow,
  });
  const main = el("div", "code-main"), foot = el("div", "code-foot");
  foot.append(composer.element);
  main.append(head, welcome, conversation.element, foot);
  page.append(list, main, changes.element);
  $("codePage").append(page);
  page.addEventListener("keydown", event => { if (event.key === "Escape" && current && isRunning(current.id) && !event.defaultPrevented) { event.preventDefault(); stopRun(current.id); } });
}

function label(): void { $("codePage").setAttribute("aria-label", langText("Kod: praca z agentem", "Code: working with the agent")); draw(); }

/** The page is opened: the session that was shown last, or a new one. */
async function opened(): Promise<void> {
  if (!current && !draft.folder) {
    await sessionsReady;
    const last = localStorage.getItem(LAST_KEY);
    if (last && sessionHeads().some(item => item.id === last)) { await show(last); return; }
    draft.folder = defaultTerminalRoot();
  }
  if (current) unread.delete(current.id);
  draw();
  void lookAtFolder();
  composer.focus();
}

export function openCode(newOne = false): void { if (!aiEnabled()) return; showPage("code"); if (newOne) beginNew(); }

export function initCodePage(): void {
  // A window with one document taken out of the main one has only that document.
  if (isDetachedWindow) { $("sidebarCodeTab").hidden = true; return; }
  build();
  registerPage("code", { element: "codePage", button: "sidebarCodeTab", shown: () => void opened() });
  onSessionWork(onWork);
  onSessionsChanged(drawList);
  onPageChanged(() => { if (shownPage() !== "code") composer.refresh(); });
  installModels(() => { if (!knownModels().some(item => item.id === draft.choices.model)) draft.choices.model = agentModel("").id; draw(); });
  document.addEventListener("typenova:language-changed", label);
  document.addEventListener(AI_ENABLED_EVENT, () => { if (!aiEnabled()) { stopAll(); if (shownPage() === "code") showPage(null); } });
  narrow.addEventListener("change", () => { sideOver = false; drawHead(); });
  window.addEventListener("beforeunload", flushSessions);
  label();
}
