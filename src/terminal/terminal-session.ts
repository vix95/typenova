/** One terminal: an xterm.js screen joined to a shell running in a pseudo terminal. */
import { FitAddon } from "@xterm/addon-fit";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Terminal, type IMarker } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { langText } from "../i18n/language";
import { bytesOfBase64, killTerminal, resizeTerminal, spawnTerminal, writeTerminal, type TerminalEvent } from "./terminal-backend";
import { isScreenAnswer, KEPT_LINES, parseMark, typedText } from "./terminal-memory-model";
import { fontSizeFor, windowsBuildOf } from "./terminal-model";
import { terminalTheme } from "./terminal-theme";

export interface SessionHooks {
  /** The shell started or ended. */
  onStatus: (status: "running" | "exited" | "failed", code: number | null) => void;
  /** The user typed something into it. */
  onInput: () => void;
  /** Enter was pressed in a terminal whose shell had ended. */
  onRestartRequest: () => void;
  /** A command was started in it, in this folder (null when the shell does not tell). */
  onCommand: (command: string, folder: string | null, corrects?: string) => void;
  /** What it shows, or the folder it is in, changed. */
  onChange: () => void;
}

export interface StartOptions {
  shell: string; args: string[]; folders: string[]; startup: string;
  /** Ask the shell to tell its folder and its commands. */
  marks: boolean;
  /** The commands of this terminal (see `SpawnOptions`). */
  history: string[] | null;
  /** The picture of the last session, drawn before the shell starts, and the line under it. */
  picture?: { screen: string; note: string };
}

const newKey = (): string => [...crypto.getRandomValues(new Uint8Array(12))].map(byte => byte.toString(16).padStart(2, "0")).join("");
/** How long a command read from the screen waits for the shell to tell it itself (what the shell tells is exact). */
const MARK_WAIT_MS = 600;
/** The number of the marks of the shells (see `terminal_marks.rs`). */
const MARK_CODE = 6973;

const FONT_FAMILY = 'Consolas, "Cascadia Mono", "Cascadia Code", "SF Mono", Menlo, "DejaVu Sans Mono", monospace';

/** The room of the scroll bar at the right of the text (the one the fit addon counts with). */
const SCROLLBAR_WIDTH = 14;
/** While a box is being dragged, the shell is told a new size this often: every one makes it draw its screen again. */
const FIT_EVERY_MS = 80;

/** A shell that has shown nothing for this long is said to be starting (an empty screen looks like a fault). */
const WAIT_NOTE_MS = 500;

let letterRatio = 0;
/** The width of a letter of size 1 (all letters of the font are as wide). */
function letterWidth(): number {
  if (letterRatio) return letterRatio;
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return 0.55;
  probe.font = `100px ${FONT_FAMILY}`;
  return letterRatio = probe.measureText("W").width / 100 || 0.55;
}

interface AgentData { getHighEntropyValues: (hints: string[]) => Promise<{ platformVersion?: string }> }
let build: Promise<number | null> | null = null;
/** The build of Windows (see `windowsBuildOf`), asked for once. */
const windowsBuild = (): Promise<number | null> => build ??= Promise.resolve((navigator as Navigator & { userAgentData?: AgentData }).userAgentData?.getHighEntropyValues(["platformVersion"]))
  .then(told => windowsBuildOf(told?.platformVersion), () => null);

/** Pending paste of text read from the clipboard (xterm turns it into a bracketed paste when the shell asks for that). */
function pasteFromClipboard(term: Terminal): void {
  void navigator.clipboard?.readText().then(text => { if (text) term.paste(text); }).catch(() => undefined);
}

export class TerminalSession {
  readonly element = document.createElement("div");
  private readonly term: Terminal;
  private readonly fit = new FitAddon();
  private readonly picture = new SerializeAddon();
  private opened = false;
  private alive = false;
  private disposed = false;
  private observer: ResizeObserver | null = null;
  private fitTimer = 0;
  /** Says that the shell is starting, until it has shown something. */
  private readonly waiting = document.createElement("p");
  private waitTimer = 0;
  /** The size the shell knows (null while it has none: it is being started, or is over). */
  private told: { cols: number; rows: number } | null = null;
  private telling = false;
  /** Counts starts, so that the output of an earlier shell is never written into a later one. */
  private run = 0;
  lastOutputAt = 0;
  /** The folder the shell is in, as it last told (null until then). */
  folder: string | null = null;
  /** The command running now, and the last one started. */
  running: string | null = null;
  last: string | null = null;
  private key = "";
  /** How many prompts the shell has told of: a new one means that the command has ended. */
  private prompts = 0;
  /** The prompt is waiting for a command (known only of a shell that tells its folder). What is typed at other times is an answer to a program, not a command. */
  private atPrompt = false;
  /** This shell tells its commands itself, so the screen is not read for them. */
  private tellsCommands = false;
  /** The command that was read from the screen and that the shell may still tell itself: a slow shell does so only after the waiting was over. */
  private guess: string | null = null;
  /** Where the line being typed begins: the place of the cursor when its first key was pressed. */
  private lineStart: { row: IMarker; column: number } | null = null;

  constructor(readonly id: string, private fontSize: number, private fitsFont: boolean, private readonly hooks: SessionHooks) {
    this.element.className = "terminal-host";
    this.waiting.className = "terminal-waiting";
    this.waiting.hidden = true;
    this.waiting.setAttribute("role", "status");
    this.element.append(this.waiting);
    this.term = new Terminal({
      fontFamily: FONT_FAMILY, fontSize, cursorBlink: true, scrollback: 5000, theme: terminalTheme(),
      allowProposedApi: false, macOptionIsMeta: true, windowsPty: navigator.userAgent.includes("Windows") ? { backend: "conpty" } : undefined,
    });
    this.term.loadAddon(this.fit);
    this.term.loadAddon(this.picture);
    this.term.parser.registerOscHandler(MARK_CODE, data => { this.handleMark(data); return true; });
    this.term.attachCustomKeyEventHandler(event => this.handleKey(event));
    this.term.onData(data => this.handleInput(data));
    this.term.onResize(() => { void this.tellSize(); this.markScroll(); });
    this.term.onWriteParsed(() => this.markScroll());
    this.term.buffer.onBufferChange(() => this.markScroll());
  }

  /**
   * Tells the shell the size of the screen, one message after the other until it knows the last one: messages sent at the same time could arrive in another order,
   * and a size that changed while the shell was starting would be lost. A shell with a wrong size cuts or breaks its lines in the wrong place.
   */
  private async tellSize(): Promise<void> {
    if (this.telling) return;
    this.telling = true;
    while (this.alive && this.told && (this.told.cols !== this.term.cols || this.told.rows !== this.term.rows)) {
      const { cols, rows } = this.term;
      this.told = { cols, rows };
      await resizeTerminal(this.id, cols, rows).catch(() => undefined);
    }
    this.telling = false;
  }

  get isAlive(): boolean { return this.alive; }
  get cols(): number { return this.term.cols; }
  get rows(): number { return this.term.rows; }

  /** Keys the terminal must not turn into input: copy and paste, and the shortcuts of the program for its panel. */
  private handleKey(event: KeyboardEvent): boolean {
    if (event.type !== "keydown") return true;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && (event.key === "`" || event.code === "Backquote")) return false;
    const key = event.key.toLowerCase();
    if (mod && key === "c" && (event.shiftKey || this.term.hasSelection())) {
      event.preventDefault();
      void navigator.clipboard?.writeText(this.term.getSelection()).catch(() => undefined);
      if (!event.shiftKey) this.term.clearSelection();
      return false;
    }
    if (mod && key === "v") { event.preventDefault(); pasteFromClipboard(this.term); return false; }
    return true;
  }

  private handleInput(data: string): void {
    const typed = !isScreenAnswer(data);
    if (typed) { this.hooks.onInput(); if (this.alive) this.followLine(data); }
    if (!this.alive) { if (data === "\r") this.hooks.onRestartRequest(); return; }
    void writeTerminal(this.id, data).catch(error => this.warnUnresponsive(error));
  }

  private handleMark(data: string): void {
    const mark = parseMark(data, this.key);
    if (!mark) return;
    if (mark.kind === "command") {
      this.tellsCommands = true;
      const guess = this.guess;
      this.guess = null;
      this.startCommand(mark.command, this.folder, guess !== null && mark.command.startsWith(guess) ? guess : undefined);
      return;
    }
    this.guess = null;
    this.prompts++;
    this.atPrompt = true;
    this.folder = mark.folder;
    this.running = null;
    this.hooks.onChange();
  }

  private startCommand(command: string, folder: string | null, corrects?: string): void {
    this.running = command;
    this.last = command;
    this.hooks.onCommand(command, folder, corrects);
    this.hooks.onChange();
  }

  /** For shells that do not tell their commands: remembers where a line begins, and on Enter reads it from the screen. */
  private followLine(data: string): void {
    if (this.tellsCommands) return;
    const buffer = this.term.buffer.active;
    if (buffer.type === "alternate") { this.lineStart = null; return; }
    if (data !== "\r") { if (!this.lineStart) { const row = this.term.registerMarker(0); if (row) this.lineStart = { row, column: buffer.cursorX }; } return; }
    const start = this.lineStart, isCommand = this.prompts === 0 || this.atPrompt;
    this.lineStart = null;
    this.atPrompt = false;
    if (!start || !isCommand) return;
    const rows: string[] = [];
    if (start.row.line >= 0) for (let row = start.row.line; row <= buffer.baseY + buffer.cursorY; row++) rows.push(buffer.getLine(row)?.translateToString(false) ?? "");
    const now = typedText(rows, start.column);
    // Text that was pasted, or typed fast, may not be on the screen yet: the line is read once more when the shell has drawn it (the first reading stands when the line is gone by then).
    this.tellLater(() => { const later = this.lineAt(start); start.row.dispose(); return later.startsWith(now) ? later : now; });
  }

  /** The line that begins at a place of the screen, with the rows it was wrapped over. */
  private lineAt(start: { row: IMarker; column: number }): string {
    if (start.row.line < 0) return "";
    const buffer = this.term.buffer.normal;
    const rows = [buffer.getLine(start.row.line)?.translateToString(false) ?? ""];
    for (let row = start.row.line + 1; buffer.getLine(row)?.isWrapped; row++) rows.push(buffer.getLine(row)!.translateToString(false));
    return typedText(rows, start.column);
  }

  /** A command the shell does not tell (read from the screen, or typed for the user): told after a moment, unless the shell tells one itself in the meantime. */
  private tellLater(read: () => string): void {
    if (this.tellsCommands) return;
    const run = this.run, prompts = this.prompts, folder = this.folder;
    window.setTimeout(() => {
      if (run !== this.run || this.tellsCommands) return;
      const command = read();
      if (!command) return;
      this.startCommand(command, folder);
      this.guess = command;
      // The prompt is back already: it has ended.
      if (prompts !== this.prompts) this.running = null;
    }, MARK_WAIT_MS);
  }

  /** Types a command and runs it, as the user would. */
  async runCommand(command: string): Promise<void> {
    this.hooks.onInput();
    await writeTerminal(this.id, `${command.replace(/\n/g, "\r")}\r`);
    this.tellLater(() => command);
  }

  /** Types text without running it. */
  async typeText(text: string): Promise<void> {
    this.hooks.onInput();
    await writeTerminal(this.id, text.replace(/\n/g, " "));
  }

  /** The picture of the screen with the lines above it, as text the screen can draw again. A full-screen program is left out: what was there before it is kept. */
  takePicture(): string { return this.picture.serialize({ scrollback: KEPT_LINES, excludeAltBuffer: true, excludeModes: true }); }

  private lastWarning = 0;

  /** A shell that stopped reading (as after the computer slept) does not take input: say so on the screen, once in a while, and how to get out of it. */
  private warnUnresponsive(error: unknown): void {
    if (!/not responding/.test(String(error)) || Date.now() - this.lastWarning < 10_000) return;
    this.lastWarning = Date.now();
    this.term.write(`\r\n\x1b[33m${langText("[TypeNova] Terminal nie odpowiada. Uruchom go ponownie z menu karty (prawy przycisk) albo zamknij.", "[TypeNova] The terminal is not responding. Restart it from the tab menu (right-click) or close it.")}\x1b[0m\r\n`);
  }

  /** Puts the screen into the page (once it is visible, so that it can measure itself). */
  mount(parent: HTMLElement): void {
    if (this.element.parentElement !== parent) parent.append(this.element);
    if (!this.opened) {
      this.term.open(this.element);
      this.opened = true;
      this.observer = new ResizeObserver(() => this.scheduleFit());
      this.observer.observe(this.element);
    }
    this.scheduleFit();
  }

  private scheduleFit(): void {
    if (this.fitTimer) return;
    this.fitTimer = window.setTimeout(() => { this.fitTimer = 0; this.fitNow(); }, FIT_EVERY_MS);
  }

  /** Fits the screen to its box (nothing happens while the box is hidden). */
  fitNow(): void {
    if (!this.opened || this.element.offsetWidth < 20 || this.element.offsetHeight < 20) return;
    const size = this.fitsFont ? fontSizeFor(this.element.clientWidth - SCROLLBAR_WIDTH, this.fontSize, letterWidth()) : this.fontSize;
    if (this.term.options.fontSize !== size) this.term.options.fontSize = size;
    try { this.fit.fit(); } catch { /* not measurable yet */ }
  }

  focus(): void { this.term.focus(); }
  get hasSelection(): boolean { return this.term.hasSelection(); }
  copySelection(): void { void navigator.clipboard?.writeText(this.term.getSelection()).catch(() => undefined); }
  pasteClipboard(): void { pasteFromClipboard(this.term); }
  selectAll(): void { this.term.selectAll(); }
  show(visible: boolean): void { this.element.hidden = !visible; if (visible) { this.scheduleFit(); } }
  setFontSize(size: number, fits: boolean): void { this.fontSize = size; this.fitsFont = fits; this.scheduleFit(); }
  refreshTheme(): void { this.term.options.theme = terminalTheme(); }
  /** The scroll bar is shown while there is something to scroll to, as in the rest of the program. */
  private markScroll(): void { this.element.classList.toggle("can-scroll", this.term.buffer.active.length > this.term.rows); }
  clear(): void { this.term.clear(); this.markScroll(); this.hooks.onChange(); }

  private get isBlank(): boolean {
    const buffer = this.term.buffer.active;
    for (let row = 0; row < buffer.length; row++) if (buffer.getLine(row)?.translateToString(true)) return false;
    return true;
  }

  private showWaiting(): void {
    this.waitTimer = window.setTimeout(() => {
      if (!this.alive || !this.isBlank) { this.waitTimer = 0; return; }
      this.waiting.textContent = langText("Uruchamianie powłoki…", "Starting the shell…");
      this.waiting.hidden = false;
    }, WAIT_NOTE_MS);
  }

  private hideWaiting(): void {
    window.clearTimeout(this.waitTimer);
    this.waitTimer = 0;
    this.waiting.hidden = true;
  }

  private readonly drawn = (): void => {
    if (this.waitTimer && !this.isBlank) this.hideWaiting();
    this.hooks.onChange();
  };

  private note(text: string): void { this.term.write(`\r\n\x1b[2m${text}\x1b[0m\r\n`); }

  /** Starts the shell. The screen must be mounted (it tells the shell its size). */
  async start(options: StartOptions): Promise<void> {
    if (this.alive) return;
    const run = ++this.run;
    this.alive = true;
    const buildNumber = navigator.userAgent.includes("Windows") ? await windowsBuild() : null;
    if (run !== this.run) return;
    if (buildNumber) this.term.options.windowsPty = { backend: "conpty", buildNumber };
    this.fitNow();
    this.told = null;
    this.key = options.marks ? newKey() : "";
    this.tellsCommands = false;
    this.prompts = 0;
    this.atPrompt = false;
    this.running = null;
    this.lineStart = null;
    if (options.picture?.screen) { this.term.write(options.picture.screen); this.note(options.picture.note); }
    this.hideWaiting();
    this.showWaiting();
    const { cols, rows } = this.term;
    try {
      await spawnTerminal({ id: this.id, shell: options.shell, args: options.args, folders: options.folders, marks: this.key || null, history: options.history, cols, rows }, event => { if (run === this.run) this.handleEvent(event); });
    } catch (error) {
      this.alive = false;
      this.hideWaiting();
      this.note(`${langText("Nie można uruchomić powłoki", "Could not start the shell")}: ${String(error)}`);
      this.hooks.onStatus("failed", null);
      return;
    }
    if (run === this.run) { this.told = { cols, rows }; void this.tellSize(); }
    this.hooks.onStatus("running", null);
    // Typed in at once: the shell reads it when it is ready.
    if (options.startup.trim()) window.setTimeout(() => { if (run === this.run && this.alive) void this.runCommand(options.startup.trim()).catch(() => undefined); }, 200);
  }

  private handleEvent(event: TerminalEvent): void {
    if (event.kind === "data") { this.lastOutputAt = Date.now(); this.term.write(bytesOfBase64(event.data), this.drawn); return; }
    this.alive = false;
    this.hideWaiting();
    this.running = null;
    this.note(event.code === null || event.code === 0
      ? langText("Proces zakończony. Naciśnij Enter, aby uruchomić powłokę ponownie.", "The process ended. Press Enter to start the shell again.")
      : langText(`Proces zakończony z kodem ${event.code}. Naciśnij Enter, aby uruchomić powłokę ponownie.`, `The process ended with code ${event.code}. Press Enter to start the shell again.`));
    this.hooks.onStatus("exited", event.code);
  }

  /** Ends the shell (the screen stays, with what it shows). */
  async stop(): Promise<void> {
    this.run++;
    if (!this.alive) return;
    this.alive = false;
    this.hideWaiting();
    await killTerminal(this.id).catch(() => undefined);
    // The end of the shell is not reported after this (its exit belongs to the run that was just left), so it is told here.
    if (!this.disposed) { this.note(langText("Proces zatrzymany. Naciśnij Enter, aby uruchomić powłokę ponownie.", "The process was stopped. Press Enter to start the shell again.")); this.hooks.onStatus("exited", null); }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.stop();
    window.clearTimeout(this.fitTimer);
    this.observer?.disconnect();
    this.term.dispose();
    this.element.remove();
  }
}
