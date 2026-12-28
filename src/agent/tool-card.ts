/** A tool in the conversation: one line that says what is done and to what, the details under it, and the question to the person when there is one. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { ICONS, type IconName } from "../ui/icons";
import { answerAsk, askOf, setStaying, stays, type Ask, type Decision } from "./agent-run";
import { stopCommand } from "./agent-backend";
import { diffCount, diffTable, drawAnswer } from "./answer-view";
import { wakeMinutes } from "./loop-model";
import { shortPath, type Session, type ToolEntry } from "./session-model";
import type { Question, Todo } from "./tool-specs";

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const MAX_DIFF_ROWS = 400;

/** What the tool does, its icon, and what it does it to. */
function wordsOf(entry: ToolEntry, session: Session): { icon: IconName; verb: string; target: string } {
  const { input } = entry, path = shortPath(session.folder, entry.path ?? text(input.path));
  switch (entry.name) {
    case "read_file": return { icon: "note", verb: langText("Czyta", "Reads"), target: path || "." };
    case "edit_file": return { icon: "edit", verb: langText("Zmienia", "Changes"), target: path };
    case "write_file": return { icon: "edit", verb: langText("Zapisuje", "Writes"), target: path };
    case "find_files": return { icon: "search", verb: langText("Szuka plików", "Looks for files"), target: text(input.pattern) };
    case "search_text": return { icon: "search", verb: langText("Szuka w plikach", "Searches files for"), target: text(input.pattern) };
    case "run_command": return { icon: "terminal", verb: text(input.why) || langText("Uruchamia", "Runs"), target: text(input.command).split("\n")[0] };
    case "command_output": return { icon: "terminal", verb: langText("Sprawdza polecenie w tle", "Checks the command in the background"), target: "" };
    case "stop_command": return { icon: "stop", verb: langText("Zatrzymuje polecenie w tle", "Stops the command in the background"), target: "" };
    case "update_todos": { const todos = Array.isArray(input.todos) ? input.todos as Todo[] : []; return { icon: "check", verb: langText("Lista kroków", "List of steps"), target: todos.length ? `${todos.filter(todo => todo?.state === "done").length}/${todos.length}` : "" }; }
    case "ask_user": return { icon: "sparkle", verb: langText("Pyta Cię", "Asks you"), target: "" };
    case "use_skill": return { icon: "bookmark", verb: langText("Czyta umiejętność", "Reads the skill"), target: text(input.name) };
    case "explore": return { icon: "search", verb: langText("Pomocnik sprawdza", "A helper looks into"), target: text(input.task).split("\n")[0] };
    case "present_plan": return { icon: "note", verb: langText("Plan", "Plan"), target: "" };
    case "take_screenshot": return { icon: "image", verb: text(input.why) || langText("Robi zrzut ekranu", "Takes a screenshot"), target: typeof input.monitor === "number" ? `monitor ${input.monitor}` : langText("cały ekran", "the whole screen") };
    case "delegate": return { icon: "team", verb: langText(`Przekazuje: ${text(input.member)}`, `Hands to ${text(input.member)}`), target: text(input.task).split("\n")[0] };
    case "schedule_wakeup": { const minutes = wakeMinutes(typeof input.minutes === "number" ? input.minutes : 0); return { icon: "history", verb: langText(`Następna runda pętli za ${minutes} min`, `Next round of the loop in ${minutes} min`), target: text(input.reason) }; }
    case "web_search": return { icon: "search", verb: langText("Szuka w internecie", "Searches the web for"), target: text(input.query) };
    case "web_fetch": return { icon: "arrowRight", verb: langText("Czyta stronę", "Reads the page"), target: text(input.url) };
    default: { const extra = session.extras.find(item => item.name === entry.name); return { icon: "play", verb: extra ? `${extra.server}: ${extra.tool}` : entry.name, target: "" }; }
  }
}

function stateText(entry: ToolEntry): string {
  if (stays(entry.id)) return langText("działa w tle", "runs in the background");
  switch (entry.state) {
    case "running": return langText("trwa", "in progress");
    case "waiting": return langText("czeka na Ciebie", "waits for you");
    case "failed": return entry.name === "run_command" ? langText("zakończone błędem", "ended with an error") : langText("nie udało się", "did not work");
    case "refused": return langText("odrzucone", "declined");
    default: return "";
  }
}

// ---- Questions

/** A field for a few words that go along with the answer. */
function noteField(label: string): HTMLTextAreaElement {
  const field = el("textarea", "code-ask-note");
  field.rows = 1;
  field.placeholder = label;
  field.setAttribute("aria-label", label);
  field.addEventListener("keydown", event => event.stopPropagation());
  return field;
}

function questionBox(question: Question, index: number, entryId: string): { element: HTMLElement; answers: () => string[] } {
  const box = el("fieldset", "code-question"), name = `${entryId}-${index}`, other = el("input", "code-question-other");
  box.append(el("legend", "", question.question));
  const choices = question.options.map(option => {
    const row = el("label", "code-question-option"), input = el("input");
    input.type = question.several ? "checkbox" : "radio";
    input.name = name;
    input.value = option;
    row.append(input, el("span", "", option));
    box.append(row);
    return input;
  });
  other.type = "text";
  other.placeholder = langText("Inna odpowiedź", "Another answer");
  other.setAttribute("aria-label", `${question.question}: ${other.placeholder}`);
  other.addEventListener("input", () => { if (other.value && !question.several) for (const choice of choices) choice.checked = false; });
  box.append(other);
  return { element: box, answers: () => [...choices.filter(choice => choice.checked).map(choice => choice.value), ...(other.value.trim() ? [other.value.trim()] : [])] };
}

/** The questions one at a time, as "1/3" with Previous and Next; the answer goes when every question has one. Enter in a question takes the next one. */
function questionForm(entry: ToolEntry, ask: Extract<Ask, { kind: "questions" }>, answer: (decision: Decision) => void): HTMLElement {
  const form = el("div", "code-ask"), boxes = ask.questions.map((question, index) => questionBox(question, index, entry.id)), last = boxes.length - 1;
  let at = 0;
  const count = el("span", "code-ask-count");
  const sendAll = (): void => answer({ allow: true, answers: boxes.map(box => box.answers()) });
  const back = textButton("plain-button", langText("Wstecz", "Previous"), () => go(at - 1), "chevronLeft");
  const next = textButton("primary", langText("Dalej", "Next"), () => go(at + 1), "chevronRight");
  const send = textButton("primary", langText("Wyślij odpowiedź", "Send the answer"), sendAll);
  const sync = (): void => {
    boxes.forEach((box, index) => { box.element.hidden = index !== at; });
    count.textContent = `${at + 1}/${boxes.length}`;
    count.setAttribute("aria-label", langText(`Pytanie ${at + 1} z ${boxes.length}`, `Question ${at + 1} of ${boxes.length}`));
    back.disabled = at === 0;
    next.hidden = at === last;
    next.disabled = !boxes[at].answers().length;
    send.hidden = at !== last;
    send.disabled = boxes.some(box => !box.answers().length);
  };
  function go(index: number): void {
    at = Math.max(0, Math.min(last, index));
    sync();
    boxes[at].element.querySelector<HTMLInputElement>("input:checked, input")?.focus({ preventScroll: true });
  }
  form.addEventListener("input", sync);
  form.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || !(event.target instanceof HTMLInputElement) || !boxes[at].answers().length) return;
    event.preventDefault();
    if (at < last) go(at + 1);
    else if (!send.disabled) sendAll();
  });
  sync();
  const actions = el("div", "code-ask-actions");
  if (boxes.length > 1) actions.append(back, next);
  actions.append(send, textButton("plain-button", langText("Pomiń", "Skip"), () => answer({ allow: false })));
  if (boxes.length > 1) actions.append(el("span", "code-ask-gap"), count);
  form.append(...boxes.map(box => box.element), actions);
  return form;
}

function planForm(answer: (decision: Decision) => void): HTMLElement {
  const form = el("div", "code-ask"), actions = el("div", "code-ask-actions"), note = noteField(langText("Co zmienić w planie? (opcjonalnie)", "What should be different? (optional)"));
  actions.append(
    textButton("primary", langText("Zatwierdź i wykonaj", "Approve and carry out"), () => answer({ allow: true, mode: "edits", note: note.value.trim() || undefined })),
    textButton("plain-button", langText("Zatwierdź, pytaj o każdą zmianę", "Approve, ask about every change"), () => answer({ allow: true, mode: "ask", note: note.value.trim() || undefined })),
    textButton("plain-button", langText("Popraw plan", "Change the plan"), () => answer({ allow: false, note: note.value.trim() || undefined })),
  );
  form.append(note, actions);
  return form;
}

function permissionForm(ask: Exclude<Ask, { kind: "questions" } | { kind: "plan" }>, answer: (decision: Decision) => void): HTMLElement {
  const form = el("div", "code-ask"), actions = el("div", "code-ask-actions"), note = noteField(langText("Powiedz, co zrobić inaczej (opcjonalnie)", "Say what to do instead (optional)"));
  const why = ask.kind === "outside" ? langText(`Ten plik leży poza folderem sesji: ${ask.path}`, `This file lies outside the folder of the session: ${ask.path}`)
    : ask.kind === "server" ? langText(`Serwer MCP „${ask.server}” ma wykonać „${ask.tool}” z danymi powyżej.`, `The MCP server “${ask.server}” is to carry out “${ask.tool}” with the data above.`)
    : ask.kind === "screen" ? langText("Agent chce zobaczyć zrzut ekranu. Może na nim być wszystko, co jest teraz widoczne.", "The agent wants to see a screenshot. It may show anything that is on the screen now.")
    : ask.kind === "change" ? (ask.outside ? langText("Ten plik leży poza folderem sesji.", "This file lies outside the folder of the session.") : "")
      : ask.grave ? langText("Tego polecenia może nie dać się cofnąć albo sięga poza ten komputer.", "This command may be impossible to undo, or it reaches beyond this computer.") : "";
  if (why) form.append(el("p", "code-ask-why", why));
  actions.append(textButton("primary", ask.kind === "command" ? langText("Uruchom", "Run") : langText("Zezwól", "Allow"), () => answer({ allow: true })));
  if (ask.kind === "change" && !ask.outside) actions.append(textButton("plain-button", langText("Zezwól na wszystkie zmiany w tej sesji", "Allow all changes in this session"), () => answer({ allow: true, always: true })));
  if (ask.kind === "screen") actions.append(textButton("plain-button", langText("Zawsze zezwalaj na zrzuty w tym folderze", "Always allow screenshots in this folder"), () => answer({ allow: true, always: true })));
  if (ask.kind === "server") actions.append(textButton("plain-button", langText("Zawsze zezwalaj na to narzędzie", "Always allow this tool"), () => answer({ allow: true, always: true })));
  if (ask.kind === "command" && ask.rule) {
    const rule = ask.rule.replace(/^=/, ""), short = rule.length > 40 ? `${rule.slice(0, 40)}…` : rule;
    actions.append(textButton("plain-button", langText(`Zawsze zezwalaj: ${short}`, `Always allow: ${short}`), () => answer({ allow: true, always: true })));
  }
  actions.append(textButton("plain-button", langText("Odrzuć", "Decline"), () => answer({ allow: false, note: note.value.trim() || undefined })));
  form.append(actions, note);
  return form;
}

function askForm(session: Session, entry: ToolEntry): HTMLElement | null {
  const ask = askOf(session.id, entry.id);
  if (!ask) return null;
  const answer = (decision: Decision): void => answerAsk(session.id, entry.id, decision);
  const form = ask.kind === "questions" ? questionForm(entry, ask, answer) : ask.kind === "plan" ? planForm(answer) : permissionForm(ask, answer);
  form.setAttribute("role", "group");
  form.setAttribute("aria-label", langText("Agent czeka na Twoją decyzję", "The agent waits for your decision"));
  return form;
}

// ---- Details

function detailsOf(session: Session, entry: ToolEntry): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (entry.name === "present_plan") {
    const plan = el("div", "markdown-body code-plan");
    drawAnswer(plan, text(entry.input.plan), session, new Set(), true);
    parts.push(plan);
  }
  if (entry.name === "run_command") parts.push(el("pre", "code-command", text(entry.input.command)));
  if (session.extras.some(item => item.name === entry.name)) parts.push(el("pre", "code-command", JSON.stringify(entry.input, null, 2)));
  if (entry.rows?.length) parts.push(diffTable(entry.rows, entry.rows.length >= MAX_DIFF_ROWS));
  if (entry.result && !(entry.rows && entry.state === "done") && entry.name !== "present_plan") parts.push(el("pre", "code-output", entry.result));
  return parts;
}

/** Everything about the entry that its card shows; the card is drawn again only when this changed, so that what the person is writing in it stays. */
export const cardKey = (session: Session, entry: ToolEntry): string => JSON.stringify([entry.state, entry.result.length, entry.result.slice(-80), entry.rows?.length, entry.diff, askOf(session.id, entry.id)?.kind, stays(entry.id), JSON.stringify(entry.input).length, document.documentElement.lang]);

/** `opened`: whether the person has opened or closed the details; null when they have not touched them. */
export function toolCard(session: Session, entry: ToolEntry, opened: boolean | null, onToggle: (open: boolean) => void): HTMLElement {
  const { icon, verb, target } = wordsOf(entry, session), state = stateText(entry), card = el("div", `code-tool is-${entry.state}`), form = askForm(session, entry), details = detailsOf(session, entry);
  const head = el("button", "code-tool-head"), words = el("span", "code-tool-words");
  head.type = "button";
  head.innerHTML = ICONS[icon];
  words.append(el("b", "", verb));
  if (target) words.append(el("code", "", target));
  head.append(words);
  if (entry.diff) head.append(diffCount(entry.diff.added, entry.diff.removed));
  if (state) head.append(el("span", "code-tool-state", state));
  const open = form ? true : opened ?? entry.name === "present_plan", body = el("div", "code-tool-body");
  body.append(...details);
  if (stays(entry.id)) body.append(textButton("plain-button", langText("Zatrzymaj", "Stop"), () => { void stopCommand(entry.id).then(() => setStaying(session, entry.id, false)); }, "stop"));
  body.hidden = !open || !body.childElementCount;
  head.disabled = !body.childElementCount || !!form;
  head.setAttribute("aria-expanded", String(!body.hidden));
  head.addEventListener("click", () => { body.hidden = !body.hidden; head.setAttribute("aria-expanded", String(!body.hidden)); onToggle(!body.hidden); });
  card.append(head, body);
  if (form) card.append(form);
  return card;
}
