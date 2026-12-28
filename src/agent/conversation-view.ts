/** The conversation of a session: what was said and done, one under the other. Only what changed is drawn again, at most once a frame, and the view follows the end while the person is there. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { isRunning, isWaiting, runOf } from "./agent-run";
import { drawAnswer } from "./answer-view";
import type { Entry, Session } from "./session-model";
import { cardKey, toolCard } from "./tool-card";

const NEAR_END_PX = 80;

/** The line under the conversation: what the agent is doing and for how long. */
class StatusLine {
  readonly element = el("div", "code-status");
  private timer = 0;
  private words = "";
  constructor() { this.element.setAttribute("role", "status"); this.element.hidden = true; }

  draw(session: Session | null, name: string | null = null): void {
    const run = session ? runOf(session.id) : undefined;
    window.clearTimeout(this.timer);
    this.element.hidden = !run;
    if (!run || !session) return;
    const steps = {
      thinking: langText("Myśli", "Thinking"), writing: langText("Pisze", "Writing"), working: langText("Pracuje", "Working"), summing: langText("Podsumowuje rozmowę", "Summing the conversation up"),
      "waiting-service": langText("API jest zajęte, zaraz spróbuje ponownie", "The API is busy, trying again in a moment"),
      checking: langText("Sprawdza, czy cel jest osiągnięty", "Checking whether the goal is reached"),
    };
    // A member of a team is named, in bold, before what it does.
    const named = {
      thinking: langText("myśli", "is thinking"), writing: langText("pisze", "is writing"), working: langText("pracuje", "is working"), summing: langText("podsumowuje rozmowę", "is summing the conversation up"),
      "waiting-service": langText("czeka, bo API jest zajęte", "waits, as the API is busy"), checking: langText("sprawdza cel", "checks the goal"),
    };
    const waiting = isWaiting(session.id), words = name ? (waiting ? langText("czeka na Twoją decyzję", "waits for your decision") : named[run.step]) : waiting ? langText("Czeka na Twoją decyzję", "Waiting for your decision") : steps[run.step];
    if (this.words !== `${name}|${words}` || !this.element.childElementCount) {
      this.words = `${name}|${words}`;
      const clock = el("span", "code-time"), said = el("span");
      // The seconds are for the eye: read out, they would never stop.
      clock.setAttribute("aria-hidden", "true");
      if (name) said.append(el("b", "", name), ` ${words}`); else said.textContent = words;
      this.element.replaceChildren(el("span", "code-pulse"), said, clock);
    }
    const seconds = Math.round((Date.now() - run.since) / 1000);
    this.element.lastElementChild!.textContent = seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
    this.timer = window.setTimeout(() => this.draw(session, name), 1000);
  }
}

/** The button that leads back to the end, while the person is somewhere else in the conversation. */
function jumpButton(scroller: HTMLElement, atEnd: () => boolean): HTMLElement {
  const jump = el("button", "code-to-end");
  jump.type = "button";
  jump.hidden = true;
  jump.innerHTML = ICONS.chevronDown;
  jump.addEventListener("click", () => { scroller.scrollTop = scroller.scrollHeight; });
  scroller.addEventListener("scroll", () => {
    const label = langText("Na koniec rozmowy", "To the end of the conversation");
    jump.hidden = atEnd();
    jump.dataset.tooltip = label;
    jump.setAttribute("aria-label", label);
  }, { passive: true });
  return jump;
}

export class ConversationView {
  readonly element = el("div", "code-conversation");
  private readonly scroller = el("div", "code-scroll");
  private readonly list = el("div", "code-entries");
  private readonly status = new StatusLine();
  private session: Session | null = null;
  private files: ReadonlySet<string> = new Set();
  private readonly nodes = new Map<string, { node: HTMLElement; key: string }>();
  /** What the person has opened or closed by hand. */
  private readonly opened = new Map<string, boolean>();
  private readonly waiting = new Set<string>();
  private all = true;
  private frame = 0;

  /** `name`: of the conversation of a member of a team, its name, shown in bold with its answers and its state. */
  constructor(private readonly onAgain: (session: Session) => void, private readonly name: () => string | null = () => null) {
    this.scroller.tabIndex = 0;
    this.scroller.setAttribute("role", "log");
    this.scroller.append(this.list, this.status.element);
    this.element.append(this.scroller, jumpButton(this.scroller, () => this.atEnd()));
  }

  show(next: Session | null): void {
    if (this.session !== next) { this.session = next; this.nodes.clear(); this.opened.clear(); this.list.replaceChildren(); }
    const name = this.name();
    this.scroller.setAttribute("aria-label", name ? langText(`Rozmowa: ${name}`, `Conversation: ${name}`) : langText("Rozmowa z agentem", "Conversation with the agent"));
    this.all = true;
    cancelAnimationFrame(this.frame);
    this.draw();
    this.toEnd();
  }

  changed(entry: Entry | null): void { if (entry) this.waiting.add(entry.id); else this.all = true; this.later(); }
  setFiles(list: readonly string[]): void { this.files = new Set(list.map(path => path.toLowerCase())); this.all = true; this.later(); }
  toEnd(): void { this.scroller.scrollTop = this.scroller.scrollHeight; }

  private atEnd(): boolean { return this.scroller.scrollHeight - this.scroller.scrollTop - this.scroller.clientHeight < NEAR_END_PX; }
  private later(): void { this.frame ||= requestAnimationFrame(() => this.draw()); }
  private isLast(entry: Entry): boolean { return this.session?.entries[this.session.entries.length - 1] === entry; }
  /** The agent is still writing it. */
  private isComing(entry: Entry): boolean { return isRunning(this.session!.id) && this.isLast(entry); }

  private keyOf(entry: Entry): string {
    if (entry.kind === "tool") return cardKey(this.session!, entry);
    return `${entry.text.length}|${this.isComing(entry)}|${this.files.size}|${document.documentElement.lang}${entry.kind === "note" ? this.isLast(entry) : ""}`;
  }

  private draw(): void {
    this.frame = 0;
    const { session } = this, follow = this.atEnd(), known = new Set(session?.entries.map(entry => entry.id));
    for (const [id, { node }] of this.nodes) if (!known.has(id)) { node.remove(); this.nodes.delete(id); }
    let after: HTMLElement | null = null;
    for (const entry of session?.entries ?? []) {
      const drawn = this.nodes.get(entry.id), key = !drawn || this.all || this.waiting.has(entry.id) ? this.keyOf(entry) : drawn.key;
      if (!drawn || drawn.key !== key) {
        const node = this.nodeOf(entry);
        node.dataset.entry = entry.id;
        if (drawn) drawn.node.replaceWith(node); else if (after) after.after(node); else this.list.prepend(node);
        this.nodes.set(entry.id, { node, key });
      }
      after = this.nodes.get(entry.id)!.node;
    }
    this.waiting.clear();
    this.all = false;
    this.status.draw(session, this.name());
    if (follow) this.toEnd();
  }

  private nodeOf(entry: Entry): HTMLElement {
    const session = this.session!;
    switch (entry.kind) {
      case "tool": return toolCard(session, entry, this.opened.get(entry.id) ?? null, open => this.opened.set(entry.id, open));
      case "user": {
        const box = el("div", "code-user");
        if (entry.via) {
          const from = el("small", "code-user-via", entry.via === "loop" ? langText("Pętla", "Loop") : langText("Cel", "Goal"));
          from.insertAdjacentHTML("afterbegin", ICONS[entry.via === "loop" ? "restart" : "check"]);
          box.append(from);
        }
        if (entry.text) box.append(el("p", "", entry.text));
        if (entry.images) box.append(el("small", "", langText(`Załączone obrazy: ${entry.images}`, `Pictures attached: ${entry.images}`)));
        return box;
      }
      case "note": {
        const box = el("div", `code-note is-${entry.tone}`);
        box.append(el("p", "", entry.text));
        if (entry.again && this.isLast(entry) && !isRunning(session.id)) box.append(textButton("plain-button", langText("Spróbuj ponownie", "Try again"), () => this.onAgain(session), "restart"));
        return box;
      }
      case "thought": {
        const box = el("details", "code-thought");
        box.open = this.opened.get(entry.id) ?? false;
        box.addEventListener("toggle", () => this.opened.set(entry.id, box.open));
        box.append(el("summary", "", langText("Przemyślenia", "Thoughts")), el("p", "", entry.text));
        return box;
      }
      case "text": {
        const box = el("div", "code-answer markdown-body"), name = this.name();
        drawAnswer(box, entry.text, session, this.files, !this.isComing(entry));
        if (name) box.prepend(el("b", "code-answer-name", name));
        return box;
      }
    }
  }
}
