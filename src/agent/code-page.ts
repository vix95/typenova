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
import { menuButton, openMenuAt, type MenuItem } from "../ui/menu-button";
import { askForName } from "../ui/name-dialog";
import { showActionToast, showToast } from "../ui/toast";
import { listFiles, readContext, stopCommand } from "./agent-backend";
import { compactNow, say, tryAgain } from "./agent-loop";
import { agentModel, isOutsideModel } from "./agent-model";
import { isRunning, isWaiting, onSessionWork, setStaying, stayingIn, stopAll, stopRun, type Message } from "./agent-run";
import { createChanges, type ChangesView } from "./changes-view";
import { createComposer, tokens, type Composer } from "./composer";
import { listed, titleOf, type Listed } from "./context-model";
import { createLoopChips } from "./loop-chip";
import { parseGoal, parseLoop } from "./loop-model";
import { onLoopsChanged } from "./loop-state";
import { clearGoal, forgetLoops, installSessionLoops, setGoal, startLoop, stopLoop, tellGoal, tellLoop } from "./session-loops";
import { openContextView } from "./context-view";
import { ConversationView } from "./conversation-view";
import { addCopy, extrasOf, removeCopy } from "./extras";
import { openExtras } from "./extras-dialog";
import { kitState, prepareKit } from "./kit";
import { openKit, type KitPart } from "./kit-dialog";
import type { KitMode } from "./kit-model";
import { branchName } from "./extras-model";
import { hasAgentKey, installModels, knownModels, modelReady } from "./models";
import { openModelPicker } from "./model-picker";
import { openProviders } from "./providers-dialog";
import { openEngine } from "./engine-dialog";
import { openActivity } from "./activity-view";
import { createSession, deleteSession, flushSessions, lastChoices, onSessionsChanged, openSession, rememberChoices, renameSession, rulesOf, sessionHeads, sessionsReady, setRules } from "./session-store";
import { groupHeads, homeOf, type Choices, type Session, type SessionHead } from "./session-model";
import { taskCommand, taskOffers } from "./task-mention";

const SIDE_KEY = "typenova.agent.side", LAST_KEY = "typenova.agent.last", FILES_FRESH_MS = 20_000;
const INIT = "Get to know this project: its purpose, its structure, how it is built, run and tested, and the conventions its code follows. Then write what an agent that comes here for the first time has to know into CLAUDE.md in this folder, short and exact: the commands, the structure in a few lines, the rules that cannot be seen from a single file. If there is a CLAUDE.md already, read it and improve it. Leave out what is obvious from the names of the files.";

let current: Session | null = null;
/** `copy`: the session is to work in a copy of the repository. */
let draft: { folder: string | null; choices: Choices; copy: boolean } = { folder: null, choices: lastChoices(), copy: false };
let branch: string | null = null;
/** The repository the folder is in, and how many of its servers and hooks are on, of how many. */
let repository: string | null = null;
let extras = { on: 0, all: 0 };
/** How the agent files of the folder are kept; null until it is known. */
let kitMode: KitMode | null = null;
/** The folder all this is known of. */
let looked: string | null = null;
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
  files = null;
  // What is known of the same folder stays until it has been read again, so that nothing flickers.
  if (folder !== looked) { branch = null; repository = null; commands = []; extras = { on: 0, all: 0 }; kitMode = null; }
  looked = folder;
  if (!folder) { drawHead(); return; }
  // Copies of the person's own files left in the project by earlier versions are taken away before the files are read.
  await prepareKit(folder).catch(() => null);
  const [context, repo, added, kit] = await Promise.all([readContext(folder).catch(() => null), gitRepoRoot(folder).catch(() => null), extrasOf(current ? homeOf(current) : folder).catch(() => null), kitState(folder).catch(() => null)]);
  const overview = repo ? await gitOverview(repo).catch(() => null) : null;
  if (folder !== folderNow()) return;
  commands = context ? listed(context) : [];
  branch = overview?.head ?? null;
  repository = repo;
  const items = [...added?.servers ?? [], ...added?.hooks ?? []];
  extras = { on: items.filter(item => item.on).length, all: items.length };
  kitMode = kit?.project?.mode ?? null;
  drawHead();
  composer.refresh();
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
  draft = { folder: folder ?? defaultTerminalRoot(), choices: lastChoices(), copy: false };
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

/** The choices a session begins with: the search of the web is a tool of the Claude service, so a model of another service works without it. */
const startChoices = (): Choices => ({ ...draft.choices, web: draft.choices.web && !isOutsideModel(agentModel(draft.choices.model, knownModels())) });

/** A session that works in a copy of the repository, so that several can change it at once and the person's own files stay as they are. */
async function sessionInCopy(folder: string, repo: string, text: string): Promise<Session> {
  const made = await addCopy(repo, branchName(titleOf(text), crypto.randomUUID())), inner = folder.replace(/\\/g, "/").slice(repo.replace(/[\\/]+$/, "").length).replace(/^\/+/, "");
  const session = createSession(inner ? `${made.path}/${inner}` : made.path, startChoices());
  session.origin = { repo, copy: made.path, folder, branch: made.branch };
  return session;
}

/** A copy is being made for the first message; another one waits in the field meanwhile. */
let making = false;

async function send(message: Message): Promise<void> {
  if (making) { composer.setText(message.text); return; }
  const own = /^\/(compact|clear|init|context)\s*$/.exec(message.text)?.[1];
  if (own === "clear") { beginNew(); return; }
  if (own === "compact") { if (current && !isRunning(current.id)) void compactNow(current); return; }
  if (own === "context") { showContext(); return; }
  const task = taskCommand(message.text);
  if (task === null) {
    const words = message.text.trim() === "/task", none = !taskOffers("").length;
    composer.setText(words && !none ? "/task " : message.text, words && !none);
    showToast(none ? langText("Na stronie Zadania nie ma otwartych zadań.", "There are no open tasks on the Tasks page.") : words ? langText("Wybierz zadanie z listy albo napisz kilka liter jego tytułu.", "Choose a task from the list or write a few letters of its title.") : langText("Nie znaleziono takiego otwartego zadania. Napisz # i wybierz zadanie z listy.", "No open task like that was found. Write # and choose a task from the list."));
    return;
  }
  message = { ...message, text: task };
  const loop = parseLoop(message.text), goal = parseGoal(message.text);
  if (loop && loop.kind !== "start") { loopAside(loop.kind, message.text); return; }
  if (goal && goal.kind !== "set") { goalAside(goal.kind); return; }
  if (!modelReady(choicesNow().model)) { composer.setText(message.text); if (hasAgentKey()) openModelPicker(choicesNow().model, item => setChoices({ model: item.id })); else openProviders(); return; }
  if (!current) {
    if (!draft.folder) { composer.setText(message.text); void pickFolder(); return; }
    making = true;
    try { current = draft.copy && repository ? await sessionInCopy(draft.folder, repository, message.text) : createSession(draft.folder, startChoices()); } catch (error) {
      composer.setText(message.text);
      showToast(`${langText("Nie udało się utworzyć kopii repozytorium", "The copy of the repository could not be made")}: ${String(error)}`);
      return;
    } finally { making = false; }
    if (current.origin) branch = current.origin.branch;
    rememberLast(current.id);
    draw();
    void lookAtFolder();
  }
  if (loop?.kind === "start") startLoop(current, loop.every, loop.prompt);
  else if (goal?.kind === "set") setGoal(current, goal.condition);
  else void say(current, own === "init" ? { ...message, text: INIT } : message, branch);
  conversation.toEnd();
}

/** `/loop` alone, `/loop stop`, or a loop without a prompt: nothing is sent to the agent. */
function loopAside(kind: "status" | "stop" | "empty", text: string): void {
  if (kind === "empty") {
    composer.setText(text);
    showToast(langText("Napisz, co pętla ma robić, np. /loop 10m sprawdź, czy testy przechodzą.", "Write what the loop is to do, e.g. /loop 10m check whether the tests pass."));
    return;
  }
  const done = !!current && (kind === "stop" ? stopLoop(current) : tellLoop(current));
  if (!done) showToast(langText("W tej sesji nie ma pętli. Zacznij ją przez /loop [co ile] polecenie.", "There is no loop in this session. Begin one with /loop [interval] prompt."));
}

/** `/goal` alone or `/goal clear`: nothing is sent to the agent. */
function goalAside(kind: "status" | "clear"): void {
  const done = !!current && (kind === "clear" ? clearGoal(current) : tellGoal(current));
  if (!done) showToast(langText("W tej sesji nie ma celu. Ustaw go przez /goal warunek.", "There is no goal in this session. Set one with /goal condition."));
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
  forgetLoops(target.id);
  await Promise.allSettled(stayingIn(target.id).map(stopCommand));
  const origin = (await openSession(target.id))?.origin;
  await deleteSession(target.id);
  if (current?.id === target.id) beginNew(target.folder);
  if (origin) await removeCopy(origin.repo, origin.copy).catch(() => showActionToast(langText(`Kopia repozytorium zostaje, bo są w niej niezapisane w Git zmiany: ${origin.copy}`, `The copy of the repository stays, as it holds changes that are not in Git: ${origin.copy}`), langText("Otwórz", "Open"), () => beginNew(origin.copy)));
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
  const more = menuButton(iconButton("more", langText(`Więcej: ${titleNow(item)}`, `More: ${titleNow(item)}`), () => undefined, "icon-button code-session-more"), langText("Polecenia sesji", "Commands of the session"), () => [
    { label: langText("Zmień nazwę…", "Rename…"), run: () => void rename(item) },
    { label: langText("Usuń sesję…", "Delete the session…"), danger: true, run: () => void erase(item) },
  ]);
  // A right click on the session opens the same menu as its button.
  row.addEventListener("contextmenu", event => openMenuAt(more, event));
  row.append(open, more);
  return row;
}

let listTimer = 0;
function drawList(): void {
  window.clearTimeout(listTimer);
  // An open menu belongs to a row that would go: the list waits until it is closed.
  if (list.querySelector(".pop-menu:not([hidden])")) { listTimer = window.setTimeout(drawList, 250); return; }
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
  const home = homeOf(session), rules = rulesOf(home), staying = stayingIn(session.id);
  return [
    { label: langText("Zmień nazwę…", "Rename…"), run: () => void rename(session) },
    { label: langText("Podsumuj rozmowę i zwolnij miejsce", "Sum the conversation up and make room"), disabled: isRunning(session.id) || !session.messages.length, run: () => void compactNow(session) },
    { label: langText("Pokaż, co zajmuje kontekst…", "Show what takes up the context…"), run: showContext },
    { label: langText("Dziennik aktywności…", "Activity log…"), run: openActivity },
    { label: langText("Dostawcy modeli…", "Model providers…"), run: openProviders },
    { label: langText("Nowa sesja w tym folderze", "New session in this folder"), run: () => beginNew(home) },
    { label: langText("Serwery MCP i hooki…", "MCP servers and hooks…"), run: () => void showExtras(home) },
    { label: langText("Pliki agenta…", "Agent files…"), run: () => void showKit(home) },
    { label: langText("Otwórz Claude w terminalu", "Open Claude in the terminal"), run: () => openClaudeInTerminal(session.folder) },
    { label: langText("Wróć do ostatniej rozmowy w terminalu", "Go on with the last conversation in the terminal"), run: () => openClaudeInTerminal(session.folder, true) },
    ...(staying.length ? [{ label: langText(`Zatrzymaj polecenia w tle (${staying.length})`, `Stop the commands in the background (${staying.length})`), run: () => { for (const id of staying) void stopCommand(id).then(() => setStaying(session, id, false)); } }] : []),
    ...(rules.length ? [{ label: langText(`Zapomnij stałe zezwolenia (${rules.length})`, `Forget what is always allowed (${rules.length})`), run: () => setRules(home, []) }] : []),
    null,
    { label: langText("Usuń sesję…", "Delete the session…"), danger: true, run: () => void erase(session) },
  ];
}

/** The person's own program in a terminal, for those who pay by subscription and not by the key. */
export function openClaudeInTerminal(folder: string | null = folderNow(), last = false): void {
  if (!folder) { void pickFolder(); return; }
  void import("../terminal/terminal-run").then(module => module.openClaude(folder, last));
}

async function showExtras(folder: string): Promise<void> { await openExtras(folder); void lookAtFolder(); }
async function showKit(folder: string | null, part: KitPart = "project"): Promise<void> { await openKit(folder, part); void lookAtFolder(); }

/** The window of the agent files, for the folder of the session that is open or being begun. */
export const openAgentFiles = (part: KitPart = "project"): Promise<void> => showKit(current ? homeOf(current) : folderNow(), part);

function kitButton(folder: string): HTMLButtonElement {
  const where = kitMode === "repo" ? langText("w repozytorium", "in the repository") : langText("poza repozytorium", "outside of the repository");
  const button = textButton("quiet-button", langText(`Pliki agenta: ${where}`, `Agent files: ${where}`), () => void showKit(folder), "layers");
  button.dataset.tooltip = langText("Twoje instrukcje, umiejętności i polecenia dla każdego projektu oraz to, czy pliki agenta tego projektu są w repozytorium.", "Your instructions, skills and commands for every project, and whether the agent files of this project are in the repository.");
  return button;
}

function drawMeter(session: Session): void {
  const bar = el("span", "code-meter-bar"), fill = el("span"), share = Math.min(1, session.context / session.contextSize);
  const amount = Math.max(session.cost, .01).toFixed(2), little = session.cost < .01 ? "< " : "", cost = session.cost ? ` · ${little}${langText(`${amount.replace(".", ",")} $`, `$${amount}`)}` : "";
  fill.style.width = `${Math.round(share * 100)}%`;
  bar.append(fill);
  meterButton.replaceChildren(bar, el("span", "", `${Math.round(share * 100)}%${cost}`));
  const label = langText(`Kontekst: ${tokens(session.context)} z ${tokens(session.contextSize)} tokenów. Koszt sesji: około ${session.cost.toFixed(2)} $ (szacunek według cennika). Kliknij, aby zobaczyć, co go zajmuje.`, `Context: ${tokens(session.context)} of ${tokens(session.contextSize)} tokens. Cost of the session: about $${session.cost.toFixed(2)} (estimated from the price list). Click to see what takes it up.`);
  meterButton.dataset.tooltip = label;
  meterButton.setAttribute("aria-label", label);
}

function showContext(): void {
  const session = current;
  if (!session) { showToast(langText("Kontekst ma dopiero rozpoczęta sesja.", "Only a session that has begun has a context.")); return; }
  openContextView(session, { running: () => isRunning(session.id), compact: () => void compactNow(session) });
}

function toggleSide(): void {
  if (narrow.matches) sideOver = !sideOver;
  else { sideOpen = !sideOpen; try { localStorage.setItem(SIDE_KEY, sideOpen ? "open" : "closed"); } catch { /* it is just not remembered */ } }
  drawHead();
}

// The head is drawn again with every step of the agent; its buttons stay the same ones, so that no click is lost and an open menu stays open.
const headNow = el("div", "code-head-now"), meterButton = el("button", "code-meter"), sideButton = textButton("code-choice", "", toggleSide), moreButton = iconButton("more", "", () => undefined);
const moreMenu = menuButton(moreButton, "", () => (current ? sessionMenu(current) : []));
const loopChips = createLoopChips();
meterButton.type = "button";
meterButton.addEventListener("click", showContext);
head.append(headNow, loopChips.element, meterButton, sideButton, moreMenu);

function drawHead(): void {
  const session = current;
  head.hidden = !session;
  page.classList.toggle("is-side-open", !!session && sideShown());
  loopChips.draw(session);
  if (!session) return;
  const names = el("div", "code-names-now"), where = el("small", "", [basename(homeOf(session)), session.origin ? langText(`kopia na gałęzi ${session.origin.branch}`, `copy on the branch ${session.origin.branch}`) : branch].filter(Boolean).join(" · ")), count = changes.count();
  where.dataset.tooltip = session.folder;
  names.append(el("h1", "", titleNow(session)), where);
  headNow.replaceChildren(names);
  drawMeter(session);
  sideButton.querySelector("span")!.textContent = `${langText("Zmiany", "Changes")}${count ? ` ${count}` : ""}`;
  sideButton.setAttribute("aria-pressed", String(sideShown()));
  sideButton.dataset.tooltip = langText("Pokaż albo ukryj kroki i zmienione pliki", "Show or hide the steps and the changed files");
  moreButton.dataset.tooltip = langText("Więcej poleceń sesji", "More commands of the session");
  moreButton.setAttribute("aria-label", moreButton.dataset.tooltip);
  moreMenu.querySelector(".pop-menu")!.setAttribute("aria-label", langText("Polecenia sesji", "Commands of the session"));
}

function claudeButtons(folder: string): HTMLElement {
  const row = el("div", "code-claude"), button = textButton("quiet-button", langText("Otwórz Claude w terminalu (abonament)", "Open Claude in the terminal (subscription)"), () => openClaudeInTerminal(folder), "terminal");
  button.dataset.tooltip = langText("Uruchamia w tym folderze zainstalowane polecenie claude. Logujesz się w nim swoim kontem, bez klucza API.", "Starts the installed claude command in this folder. You sign in there with your account, without an API key.");
  const last = textButton("quiet-button", langText("Wróć do ostatniej rozmowy", "Go on with the last conversation"), () => openClaudeInTerminal(folder, true), "history");
  last.dataset.tooltip = langText("Otwiera w terminalu ostatnią rozmowę z Claude w tym folderze. To nie są sesje z listy obok.", "Opens the last conversation with Claude in this folder in the terminal. These are not the sessions of the list beside.");
  row.append(button, last);
  return row;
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
    ...(folder ? [textButton("quiet-button", extras.all ? langText(`Serwery MCP i hooki: włączone ${extras.on} z ${extras.all}`, `MCP servers and hooks: ${extras.on} of ${extras.all} on`) : langText("Dodaj serwer MCP", "Add an MCP server"), () => void showExtras(folder), "settings"), kitButton(folder), claudeButtons(folder)] : []),
  );
  if (hasAgentKey()) return;
  const note = el("div", "code-note is-info");
  note.append(
    el("p", "", langText("Do pracy potrzebny jest dostawca modeli: klucz API Claude, inna usługa w chmurze (OpenAI, OpenRouter, Mistral, Groq, Amazon Bedrock) albo model lokalny (pobrany przez TypeNova, Ollama, LM Studio, llama.cpp). Klucze są szyfrowane i zostają na tym komputerze.", "A provider of models is needed: a Claude API key, another cloud service (OpenAI, OpenRouter, Mistral, Groq, Amazon Bedrock) or a local model (downloaded by TypeNova, Ollama, LM Studio, llama.cpp). Keys are encrypted and stay on this computer.")),
    textButton("primary", langText("Dodaj klucz API Claude", "Add the Claude API key"), () => openAiOptions()),
    textButton("", langText("Modele lokalne…", "Local models…"), openEngine),
    textButton("", langText("Inni dostawcy…", "Other providers…"), openProviders),
  );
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
let filesTimer = 0;
/** The agent may have made new files: the places it names are to open them. */
function filesChanged(): void {
  window.clearTimeout(filesTimer);
  filesTimer = window.setTimeout(() => { files = null; void filesNow().then(list => conversation.setFiles(list)); }, 400);
}

function onWork(session: Session, entry: Parameters<Parameters<typeof onSessionWork>[0]>[1]): void {
  tell(session);
  if (current?.id !== session.id) return;
  conversation.changed(entry);
  if (entry?.kind === "tool" && (entry.name === "edit_file" || entry.name === "write_file" || entry.name === "update_todos") && entry.state === "done") changes.show(session);
  if (entry?.kind === "tool" && (entry.name === "write_file" || entry.name === "run_command") && entry.state === "done") filesChanged();
  headFrame ||= requestAnimationFrame(() => { headFrame = 0; drawHead(); composer.refresh(); });
}

function build(): void {
  conversation = new ConversationView(session => void tryAgain(session));
  changes = createChanges(() => drawHead());
  composer = createComposer({
    choices: choicesNow, setChoices, isNew: () => !current, copy: () => (repository && branch ? draft.copy : null), setCopy: on => { draft.copy = on; composer.refresh(); }, running: () => !!current && isRunning(current.id), send: message => void send(message), stop: () => { if (current) stopRun(current.id); }, commands: () => commands, files: filesNow,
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
  installSessionLoops();
  onLoopsChanged(id => { if (current?.id === id) drawHead(); });
  onPageChanged(() => { if (shownPage() !== "code") composer.refresh(); });
  installModels(() => { if (knownModels().length && !modelReady(draft.choices.model)) draft.choices.model = knownModels()[0].id; draw(); });
  document.addEventListener("typenova:language-changed", label);
  document.addEventListener(AI_ENABLED_EVENT, () => { if (!aiEnabled()) { stopAll(); if (shownPage() === "code") showPage(null); } });
  narrow.addEventListener("change", () => { sideOver = false; drawHead(); });
  window.addEventListener("beforeunload", flushSessions);
  label();
}
