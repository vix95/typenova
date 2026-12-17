/** The kernel of one notebook as the page sees it: started with a Python, it runs cells one after another and tells what each one does. */
import { Channel, invoke } from "@tauri-apps/api/core";
import type { KernelMessage } from "./notebook-model";

export type KernelState = "off" | "starting" | "idle" | "busy";

export interface KernelEvents {
  /** A message about a running cell (`id` is the number the cell was sent with). */
  onCell(message: KernelMessage): void;
  onState(state: KernelState, detail?: { version?: string; ipython?: boolean; log?: string; exitCode?: number | null }): void;
}

let nextKernel = 0;

export class Kernel {
  readonly id = `nb${Date.now().toString(36)}${(nextKernel++).toString(36)}`;
  state: KernelState = "off";
  python = "";
  ipython = false;
  version = "";
  private queue: { cell: number; code: string }[] = [];
  private running: number | null = null;
  private log: string[] = [];
  /** Each start has its own number: what the process of an earlier start still says (its end after a restart) is not heard. */
  private starts = 0;

  constructor(private readonly events: KernelEvents) {}

  private setState(state: KernelState, detail?: Parameters<KernelEvents["onState"]>[1]): void { this.state = state; this.events.onState(state, detail); }

  async start(python: string, folder: string): Promise<void> {
    this.python = python;
    this.queue = []; this.running = null; this.log = [];
    this.setState("starting");
    const mine = ++this.starts;
    const channel = new Channel<KernelMessage>();
    channel.onmessage = message => { if (mine === this.starts) this.receive(message); };
    try { await invoke("notebook_kernel_start", { id: this.id, python, folder, onMessage: channel }); }
    catch (error) { this.setState("off", { log: String(error) }); throw error; }
  }

  private receive(message: KernelMessage): void {
    if (message.t === "ready") { this.version = message.version; this.ipython = message.ipython; this.setState("idle", { version: message.version, ipython: message.ipython }); this.next(); return; }
    if (message.t === "log") { this.log.push(message.text); this.log = this.log.slice(-40); return; }
    if (message.t === "exit") {
      const was = this.running;
      this.running = null; this.queue = [];
      // A cell that was running when the process ended is finished, without a result.
      if (was !== null) this.events.onCell({ t: "done", id: was, count: null, ok: false });
      this.setState("off", { exitCode: message.code, log: this.log.join("\n") });
      return;
    }
    this.events.onCell(message);
    if (message.t === "done" && message.id === this.running) { this.running = null; this.next(); }
  }

  private next(): void {
    if (this.state !== "idle" && this.state !== "busy") return;
    const job = this.queue.shift();
    if (!job) { if (this.state === "busy") this.setState("idle"); return; }
    this.running = job.cell;
    if (this.state !== "busy") this.setState("busy");
    void invoke("notebook_kernel_run", { id: this.id, cell: job.cell, code: job.code }).catch(error => {
      this.events.onCell({ t: "error", id: job.cell, ename: "TypeNova", evalue: String(error), traceback: [] });
      this.events.onCell({ t: "done", id: job.cell, count: null, ok: false });
      this.running = null; this.next();
    });
  }

  /** Puts a cell in the line; it runs when the cells before it are done (and the kernel has started). */
  run(cell: number, code: string): void { this.queue.push({ cell, code }); if (this.running === null) this.next(); }

  /** The cells waiting in the line (not the one running). */
  waiting(): number[] { return this.queue.map(job => job.cell); }

  /** Stops the running cell (KeyboardInterrupt) and drops those waiting; answers the cells that were dropped. */
  interrupt(): number[] {
    const dropped = this.waiting();
    this.queue = [];
    if (this.running !== null) void invoke("notebook_kernel_interrupt", { id: this.id }).catch(() => undefined);
    return dropped;
  }

  async stop(): Promise<void> {
    this.queue = [];
    if (this.state === "off") return;
    const was = this.running;
    this.starts++;
    this.running = null;
    await invoke("notebook_kernel_stop", { id: this.id }).catch(() => undefined);
    if (was !== null) this.events.onCell({ t: "done", id: was, count: null, ok: false });
    this.setState("off");
  }
}
