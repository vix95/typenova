/** Beside the conversation of a session of a team: what the team does now, how far the flow is, the conversation of each member (with its questions for permission) and the log of the run. */
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { ICONS, type IconName } from "../ui/icons";
import { isWaiting } from "./agent-run";
import { openActivity } from "./activity-view";
import { tokens } from "./composer";
import { ConversationView } from "./conversation-view";
import type { Session } from "./session-model";
import type { Member, StepState, TeamLog } from "./team-model";
import { accessName } from "./team-dialog";
import { knowMembers } from "./team-run";

const STATE_ICON: Record<StepState, IconName> = { waiting: "blank", working: "arrowRight", done: "check", "sent-back": "revert", failed: "close" };
const stateWords = (state: StepState): string => ({ waiting: langText("czeka", "waits"), working: langText("pracuje", "at work"), done: langText("gotowe", "done"), "sent-back": langText("odesłane", "sent back"), failed: langText("błąd", "failed") })[state];

const clock = (ms: number): string => { const seconds = Math.max(0, Math.round(ms / 1000)); return seconds < 60 ? `${seconds} s` : seconds < 3600 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${Math.floor(seconds / 3600)} h ${Math.floor(seconds / 60) % 60} min`; };
const timeOf = (at: number): string => new Date(at).toLocaleTimeString(document.documentElement.lang || "en", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export interface TeamBoard { element: HTMLElement; show: (session: Session | null) => void; changed: (member: Session | null) => void }

/** What the team does now, in a few words, and whether it waits for the person. */
function nowOf(session: Session): { words: string; waiting: boolean } {
  const state = session.team!, waiting = Object.values(state.members).find(member => isWaiting(member.id)), working = state.now.map(id => state.team.members.find(member => member.id === id)?.name).filter(Boolean).join(", ");
  if (waiting) return { words: langText(`Czeka na Twoją zgodę: ${waiting.member?.name}`, `Waits for your permission: ${waiting.member?.name}`), waiting: true };
  if (state.status === "working") return { words: langText(`Pracuje: ${working || "…"}`, `At work: ${working || "…"}`), waiting: false };
  return { words: { idle: langText("Czeka na zadanie", "Waits for a task"), done: langText("Skończył pracę", "Has finished"), stopped: langText("Przerwany", "Stopped"), failed: langText("Zatrzymany przez błąd", "Stopped by a failure") }[state.status], waiting: false };
}

/** The time, tokens, cost and send-backs of the run. */
function factsOf(session: Session): HTMLElement {
  const state = session.team!, facts = el("dl", "team-facts");
  const time = state.started ? clock((state.ended || Date.now()) - state.started) : "–", cost = session.cost ? langText(`${session.cost.toFixed(2).replace(".", ",")} $`, `$${session.cost.toFixed(2)}`) : "–";
  for (const [name, value] of [[langText("Czas", "Time"), time], [langText("Tokeny", "Tokens"), state.tokens ? tokens(state.tokens) : "0"], [langText("Koszt", "Cost"), cost], [langText("Odesłania", "Send-backs"), `${state.sentBack}/${state.team.rounds}`]]) facts.append(el("dt", "", name), el("dd", "", value));
  return facts;
}

export function createTeamBoard(): TeamBoard {
  const element = el("aside", "code-side team-board"), summary = el("section", "code-side-part team-summary"), flow = el("section", "code-side-part"), inside = el("section", "code-side-part team-inside"), logs = el("section", "code-side-part");
  const transcript = new ConversationView(() => undefined, () => (chosen ? memberOf(chosen)?.name ?? null : null)), insideHead = el("div", "team-inside-head"), logList = el("ol", "team-log");
  inside.append(insideHead, transcript.element);
  logs.append(el("h2"), logList, textButton("quiet-button", "", openActivity, "history"));
  element.append(summary, flow, inside, logs);
  let session: Session | null = null, chosen: string | null = null, timer = 0, frame = 0, logCount = -1, shown: Session | null = null;

  const memberOf = (id: string): Member | undefined => session?.team?.team.members.find(member => member.id === id);

  function drawSummary(): void {
    const state = session!.team!, now = nowOf(session!), line = el("p", `team-now is-${now.waiting ? "waiting" : state.status}`, now.words);
    line.setAttribute("role", "status");
    summary.replaceChildren(el("h2", "", langText(`Zespół: ${state.team.name}`, `Team: ${state.team.name}`)), line, factsOf(session!));
    window.clearTimeout(timer);
    if (state.status === "working") timer = window.setTimeout(drawSummary, 1000);
  }

  function flowRow(member: Member, state: StepState, number: string, task: string): HTMLElement {
    const row = el("li", `team-flow-row is-${state}`), button = el("button", "team-flow-open"), waits = Object.values(session!.team!.members).some(item => item.member?.id === member.id && isWaiting(item.id));
    button.type = "button";
    button.innerHTML = ICONS[waits ? "sparkle" : STATE_ICON[state]];
    button.append(el("span", "team-flow-number", number), el("span", "team-flow-words"), el("small", "team-flow-state", waits ? langText("czeka na Ciebie", "waits for you") : stateWords(state)));
    button.querySelector(".team-flow-words")!.append(el("b", "", member.name), el("small", "", task || member.role || accessName(member.access)));
    button.setAttribute("aria-pressed", String(chosen === member.id));
    button.dataset.tooltip = langText(`Pokaż rozmowę: ${member.name}`, `Show the conversation: ${member.name}`);
    button.addEventListener("click", () => { chosen = chosen === member.id ? null : member.id; draw(); });
    row.append(button);
    return row;
  }

  function drawFlow(): void {
    const state = session!.team!, team = state.team, list = el("ol", "team-flow");
    if (team.kind === "steps") team.steps.forEach((step, index) => { const member = memberOf(step.member); if (member) list.append(flowRow(member, state.states[step.id] ?? "waiting", String(index + 1), step.task)); });
    else for (const member of [...team.members].sort((a, b) => Number(b.id === team.lead) - Number(a.id === team.lead))) list.append(flowRow(member, state.states[member.id] ?? "waiting", member.id === team.lead ? "★" : "•", member.id === team.lead ? langText("kierownik", "lead") : ""));
    flow.replaceChildren(el("h2", "", team.kind === "steps" ? langText("Przepływ: po kolei", "Flow: one after another") : langText("Przepływ: kierownik", "Flow: a lead")), list);
  }

  function drawInside(): void {
    const member = chosen ? memberOf(chosen) : undefined, conversation = member ? session!.team!.members[member.id] ?? null : null;
    inside.hidden = !member;
    if (!member) { shown = null; transcript.show(null); return; }
    insideHead.replaceChildren(el("h2", "", langText(`Rozmowa: ${member.name}`, `Conversation: ${member.name}`)), iconButton("close", langText("Zamknij rozmowę członka", "Close the conversation of the member"), () => { chosen = null; draw(); }));
    // The same conversation is only added to (by `changed`), so that it does not jump to its end while the person reads it.
    if (conversation !== shown) { shown = conversation; transcript.show(conversation); }
    transcript.element.querySelector(".team-none")?.remove();
    if (!conversation) transcript.element.append(el("p", "muted team-none", langText("Ten członek jeszcze nie pracował.", "This member has not worked yet.")));
  }

  function drawLog(): void {
    const state = session!.team!, top = logList.scrollHeight - logList.scrollTop - logList.clientHeight < 40;
    logs.querySelector("h2")!.textContent = langText("Dziennik", "Log");
    const more = logs.querySelector("button")!;
    more.querySelector("span")!.textContent = langText("Dziennik aktywności…", "Activity log…");
    more.dataset.tooltip = langText("Każde zapytanie do modeli: dostawca, model, tokeny, koszt i czas", "Every request to the models: the provider, the model, the tokens, the cost and the time");
    logList.setAttribute("aria-label", langText("Dziennik pracy zespołu", "Log of the work of the team"));
    if (logCount === state.log.length && logList.childElementCount) return;
    logCount = state.log.length;
    logList.replaceChildren(...state.log.map((line: TeamLog) => {
      const row = el("li", `is-${line.kind}`);
      row.append(el("time", "", timeOf(line.at)), el("span", "", line.text.replace(/ #[\w-]+$/, "")));
      return row;
    }));
    if (!state.log.length) logList.append(el("li", "muted", langText("Tu pojawi się przebieg pracy.", "The course of the work will appear here.")));
    if (top) logList.scrollTop = logList.scrollHeight;
  }

  function draw(): void {
    frame = 0;
    element.hidden = !session?.team;
    if (!session?.team) { window.clearTimeout(timer); shown = null; transcript.show(null); return; }
    element.setAttribute("aria-label", langText("Tablica zespołu", "Board of the team"));
    // A member that asks the person is shown, so that the question can be answered here.
    const waiting = Object.values(session.team.members).find(member => isWaiting(member.id));
    if (waiting?.member) chosen = waiting.member.id;
    drawSummary();
    drawFlow();
    drawInside();
    drawLog();
  }

  return {
    element,
    show(next) {
      if (session !== next) { chosen = null; logCount = -1; }
      session = next;
      if (next?.team) knowMembers(next);
      draw();
    },
    changed(member) {
      if (member && chosen === member.member?.id) transcript.changed(null);
      frame ||= requestAnimationFrame(draw);
    },
  };
}
