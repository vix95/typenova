/**
 * The transfers of the servers page and their log, under the two folders. Jobs wait in order and at most two run at once, each over a
 * connection of its own; a running one can be stopped, a failed or stopped one tried again (and then it goes on from where it stopped).
 */
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { cancelTransfer, transfer } from "./ftp-backend";
import { parallelTransfers } from "./server-prefs";
import { formatDuration, formatSize, jobsToStart, queueSummary, secondsLeft, withoutFinished, type Job } from "./ftp-model";

const LOG_LINES = 500;

export interface QueueHost {
  /** The connection transfers go over now, or null without one. */
  session: () => string | null;
  /** A job ended (well or not): the folder it went to may be read again. */
  ended: (job: Job) => void;
}

type View = "queue" | "log";
let jobSequence = 0;

export class TransferQueue {
  readonly element = el("section", "server-transfers");
  jobs: Job[] = [];
  private view: View = "queue";
  private readonly switcher = el("div", "mode-switch");
  private readonly summary = el("span", "server-summary");
  private readonly tools = el("div", "server-transfer-tools");
  private readonly queueList = el("div", "server-queue");
  private readonly logList = el("div", "server-log");
  private readonly rows = new Map<string, HTMLElement>();

  constructor(private readonly host: QueueHost) {
    const head = el("div", "server-transfers-head");
    this.switcher.setAttribute("role", "group");
    head.append(this.switcher, this.summary, el("span", "page-bar-gap"), this.tools);
    this.queueList.setAttribute("role", "list");
    this.logList.setAttribute("role", "log");
    this.logList.tabIndex = 0;
    this.element.append(head, this.queueList, this.logList);
    this.label();
  }

  label(): void {
    this.switcher.setAttribute("aria-label", langText("Przesyłanie i dziennik", "Transfers and log"));
    this.switcher.replaceChildren(...([["queue", langText("Kolejka", "Queue")], ["log", langText("Dziennik", "Log")]] as const).map(([view, words]) => {
      const button = textButton("", words, () => { this.view = view; this.label(); });
      button.setAttribute("aria-pressed", String(this.view === view));
      button.dataset.view = view;
      return button;
    }));
    this.queueList.hidden = this.view !== "queue";
    this.logList.hidden = this.view !== "log";
    this.queueList.setAttribute("aria-label", langText("Kolejka przesyłania", "Transfer queue"));
    this.logList.setAttribute("aria-label", langText("Dziennik połączenia", "Connection log"));
    this.tools.replaceChildren(textButton("quiet-button server-clear", this.view === "queue" ? langText("Usuń zakończone", "Clear finished") : langText("Wyczyść dziennik", "Clear the log"), () => this.clear(), "trash"));
    this.drawAll();
  }

  log(text: string, kind: "info" | "ok" | "error" | "command" = "info"): void {
    const line = el("div", `server-log-line is-${kind}`);
    const time = new Date().toLocaleTimeString(langText("pl-PL", "en-GB"));
    line.append(el("span", "server-log-time", time), el("span", "", text));
    const atEnd = this.logList.scrollTop + this.logList.clientHeight >= this.logList.scrollHeight - 4;
    this.logList.append(line);
    while (this.logList.childElementCount > LOG_LINES) this.logList.firstElementChild?.remove();
    if (atEnd) this.logList.scrollTop = this.logList.scrollHeight;
  }

  add(jobs: Omit<Job, "id" | "done" | "speed" | "state">[]): void {
    if (!jobs.length) return;
    this.jobs.push(...jobs.map(job => ({ ...job, id: `t${++jobSequence}`, done: 0, speed: 0, state: "waiting" as const })));
    if (this.view !== "queue") { this.view = "queue"; this.label(); } else this.drawAll();
    this.pump();
  }

  /** Stops every job (the connection is closing). */
  stopAll(): void {
    for (const job of this.jobs) if (job.state === "waiting" || job.state === "running") { if (job.state === "running") void cancelTransfer(job.id); job.state = "stopped"; }
    this.drawAll();
  }

  private clear(): void {
    if (this.view === "log") { this.logList.replaceChildren(); return; }
    this.jobs = withoutFinished(this.jobs);
    this.drawAll();
  }

  private pump(): void {
    const session = this.host.session();
    if (!session) return;
    for (const job of jobsToStart(this.jobs, parallelTransfers())) void this.run(job, session);
    this.drawSummary();
  }

  private async run(job: Job, session: string): Promise<void> {
    job.state = "running";
    const stopped = (): boolean => (job.state as Job["state"]) === "stopped";
    job.error = undefined;
    this.drawJob(job);
    const name = job.remote.split("/").pop();
    this.log(job.direction === "upload" ? langText(`Wysyłanie ${job.local} → ${job.remote}`, `Sending ${job.local} → ${job.remote}`) : langText(`Pobieranie ${job.remote} → ${job.local}`, `Fetching ${job.remote} → ${job.local}`), "command");
    try {
      const done = await transfer(session, job.id, job.direction, job.remote, job.local, job.existing, progress => {
        job.done = progress.done; job.speed = progress.speed;
        if (progress.total) job.size = progress.total;
        this.drawJob(job);
      });
      if (stopped()) return;
      job.done = done; job.size = Math.max(job.size, done); job.state = "done";
      this.log(langText(`Gotowe: ${name} (${formatSize(done, true)})`, `Done: ${name} (${formatSize(done)})`), "ok");
    } catch (error) {
      if (!stopped()) job.state = "failed";
      job.error = (error as Error).message;
      this.log(stopped() ? langText(`Zatrzymano: ${name}`, `Stopped: ${name}`) : langText(`Błąd: ${name}: ${job.error}`, `Failed: ${name}: ${job.error}`), "error");
    } finally {
      this.drawJob(job);
      this.host.ended(job);
      this.pump();
    }
  }

  private stop(job: Job): void {
    if (job.state === "running") void cancelTransfer(job.id);
    job.state = "stopped";
    this.drawJob(job);
    this.drawSummary();
  }

  private retry(job: Job): void {
    job.state = "waiting";
    // What came already stays: the transfer goes on from there.
    job.existing = job.done > 0 ? "resume" : job.existing;
    this.drawJob(job);
    this.pump();
  }

  // ---- Drawing

  private drawSummary(): void {
    const now = queueSummary(this.jobs), comma = langText("pl", "en") === "pl";
    const parts = [
      now.running ? langText(`w toku: ${now.running}`, `running: ${now.running}`) : "",
      now.waiting ? langText(`czeka: ${now.waiting}`, `waiting: ${now.waiting}`) : "",
      now.failed ? langText(`nieudane: ${now.failed}`, `failed: ${now.failed}`) : "",
      now.left ? langText(`zostało ${formatSize(now.left, comma)}`, `${formatSize(now.left)} left`) : "",
    ].filter(Boolean);
    this.summary.textContent = parts.join(" · ");
  }

  private drawAll(): void {
    this.rows.clear();
    if (!this.jobs.length) this.queueList.replaceChildren(el("div", "server-empty", langText("Nic nie czeka. Przeciągnij pliki na drugą stronę albo użyj Wyślij i Pobierz.", "Nothing waits. Drag files to the other side, or use Send and Fetch.")));
    else this.queueList.replaceChildren(...this.jobs.map(job => { const row = this.jobRow(job); this.rows.set(job.id, row); return row; }));
    this.drawSummary();
  }

  private jobRow(job: Job): HTMLElement {
    const row = el("div", "server-job");
    row.setAttribute("role", "listitem");
    row.dataset.job = job.id;
    const icon = el("span", "server-job-icon");
    icon.innerHTML = job.direction === "upload" ? ICONS.arrowUp : ICONS.arrowDown;
    icon.setAttribute("aria-hidden", "true");
    const name = el("span", "server-job-name", job.remote.split("/").pop() ?? job.remote);
    const where = el("span", "server-job-where", job.direction === "upload" ? `${job.local} → ${job.remote}` : `${job.remote} → ${job.local}`);
    const bar = el("div", "server-job-bar");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.append(el("span"));
    row.append(icon, name, where, bar, el("span", "server-job-state"), el("span", "server-job-action"));
    this.fill(row, job);
    return row;
  }

  private drawJob(job: Job): void {
    const row = this.rows.get(job.id);
    if (row) this.fill(row, job);
    this.drawSummary();
  }

  private fill(row: HTMLElement, job: Job): void {
    const comma = langText("pl", "en") === "pl";
    const share = job.size ? Math.min(100, Math.round(job.done / job.size * 100)) : job.state === "done" ? 100 : 0;
    row.dataset.state = job.state;
    const bar = row.querySelector<HTMLElement>(".server-job-bar")!;
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(share));
    bar.setAttribute("aria-label", langText(`Postęp: ${row.querySelector(".server-job-name")!.textContent}`, `Progress: ${row.querySelector(".server-job-name")!.textContent}`));
    bar.querySelector("span")!.style.width = `${share}%`;
    const left = secondsLeft(job.done, job.size, job.speed);
    const state: Record<Job["state"], string> = {
      waiting: langText("czeka", "waiting"),
      running: `${formatSize(job.done, comma)} / ${formatSize(job.size, comma)}${job.speed ? ` · ${formatSize(job.speed, comma)}/s` : ""}${left !== null ? ` · ${formatDuration(left)}` : ""}`,
      done: langText(`gotowe · ${formatSize(job.size, comma)}`, `done · ${formatSize(job.size)}`),
      failed: langText(`błąd: ${job.error ?? ""}`, `failed: ${job.error ?? ""}`),
      stopped: langText("zatrzymane", "stopped"),
      skipped: langText("pominięte (już jest)", "skipped (already there)"),
    };
    const stateText = row.querySelector<HTMLElement>(".server-job-state")!;
    stateText.textContent = state[job.state];
    stateText.title = job.state === "failed" ? job.error ?? "" : "";
    const action = row.querySelector<HTMLElement>(".server-job-action")!;
    const running = job.state === "waiting" || job.state === "running", again = job.state === "failed" || job.state === "stopped";
    const shownAction = action.dataset.kind;
    const wanted = running ? "stop" : again ? "retry" : "";
    if (shownAction === wanted) return;
    action.dataset.kind = wanted;
    action.replaceChildren(...(running ? [iconButton("stop", langText("Zatrzymaj", "Stop"), () => this.stop(job))] : again ? [iconButton("restart", langText("Spróbuj ponownie", "Try again"), () => this.retry(job))] : []));
  }
}
