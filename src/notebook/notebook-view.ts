/**
 * A Jupyter notebook as cells: a bar with the Python it runs with and the commands for all cells, the cells, and a kernel started on the
 * first run. Every change is written back into the text of the document (the `.ipynb`), so saving, unsaved marks and the source view work
 * as for any file; a change of that text from elsewhere draws the notebook again.
 */
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { menuButton, type MenuItem } from "../ui/menu-button";
import { showToast } from "../ui/toast";
import { CellView, type CellActions, type RunHow } from "./notebook-cell";
import { askForPackages, choosePython, createEnvironment, downloadPython, installPackages, listPythons, pythonName, rememberPython } from "./notebook-env";
import { Kernel, type KernelState } from "./notebook-kernel";
import { applyMessage, newCell, parseNotebook, serializeNotebook, type Cell, type Interpreter, type KernelMessage, type Notebook } from "./notebook-model";

export interface NotebookHost {
  /** Puts the text of the notebook into its document. */
  write(text: string): void;
  /** Shows the source of the document (when the notebook cannot be read). */
  showSource(): void;
}

const WRITE_DELAY = 300;

export class NotebookView {
  readonly element = el("div", "notebook-view");
  private notebook: Notebook | null = null;
  private views = new Map<string, CellView>();
  private readonly list = el("div", "nb-cells");
  private readonly status = el("span", "nb-status");
  private readonly pythonButton = el("button", "plain-button nb-python");
  private kernel: Kernel | null = null;
  private pythons: Interpreter[] | null = null;
  private python: Interpreter | undefined;
  private written = "";
  private writeTimer = 0;
  /** The number a run was sent with, and its cell (one cell may run several times). */
  private runs = new Map<number, { cell: Cell; pendingClear: boolean }>();
  private runNumber = 0;

  constructor(private readonly folder: string, private readonly host: NotebookHost) {
    this.element.setAttribute("role", "region");
    this.element.setAttribute("aria-label", langText("Notatnik Jupyter", "Jupyter notebook"));
    const scroll = el("div", "nb-scroll");
    scroll.append(this.list, this.addBar());
    this.element.append(this.toolbar(), scroll);
    this.setStatus("off");
  }

  // ---- The bar

  private toolbar(): HTMLElement {
    const bar = el("div", "nb-toolbar");
    this.pythonButton.type = "button";
    this.pythonButton.dataset.tooltip = langText("Python, którym działa notatnik, środowiska i pakiety", "The Python the notebook runs with, environments and packages");
    bar.append(
      menuButton(this.pythonButton, langText("Python notatnika", "Python of the notebook"), () => this.pythonMenu()),
      textButton("plain-button", langText("Uruchom wszystko", "Run all"), () => void this.runAll(), "play"),
      iconButton("stop", langText("Przerwij działającą komórkę", "Interrupt the running cell"), () => this.interrupt()),
      iconButton("restart", langText("Uruchom jądro od nowa (zmienne znikną)", "Restart the kernel (the variables are lost)"), () => void this.restart()),
      textButton("plain-button", langText("Wyczyść wyniki", "Clear outputs"), () => this.clearOutputs(), "trash"),
      this.status,
    );
    this.status.setAttribute("role", "status");
    void this.refreshPythons();
    return bar;
  }

  private addBar(): HTMLElement {
    const bar = el("div", "nb-add");
    bar.append(
      textButton("plain-button", langText("Kod", "Code"), () => this.addAtEnd("code"), "plus"),
      textButton("plain-button", langText("Tekst", "Text"), () => this.addAtEnd("markdown"), "plus"),
    );
    return bar;
  }

  private drawPythonButton(): void {
    const label = this.python ? pythonName(this.python) : this.pythons ? langText("Brak Pythona", "No Python") : langText("Szukam Pythona…", "Looking for Python…");
    this.pythonButton.innerHTML = ICONS.settings;
    this.pythonButton.append(el("span", "", label));
    this.pythonButton.insertAdjacentHTML("beforeend", ICONS.chevronDown);
  }

  private async refreshPythons(): Promise<void> {
    this.drawPythonButton();
    try { this.pythons = await listPythons(this.folder); } catch { this.pythons = []; }
    if (!this.python || !this.pythons.some(item => item.path === this.python!.path)) this.python = choosePython(this.pythons, this.folder);
    this.drawPythonButton();
  }

  private pythonMenu(): (MenuItem | null)[] {
    const items: (MenuItem | null)[] = (this.pythons ?? []).map(item => ({ label: pythonName(item) + (item.ipython ? "" : langText(" · bez Jupytera", " · without Jupyter")), checked: item.path === this.python?.path, run: () => void this.usePython(item) }));
    const own = this.pythons?.some(item => item.kind === "own");
    const venv = this.pythons?.some(item => item.kind === "venv" && item.home && this.folder.toLowerCase().startsWith(item.home.replace(/[\\/][^\\/]+$/, "").toLowerCase()));
    return [
      ...items,
      ...(items.length ? [null] : []),
      { label: langText("Utwórz środowisko .venv w tym folderze…", "Create an environment .venv in this folder…"), disabled: !this.python || !!venv, run: () => void this.makeEnvironment() },
      { label: langText("Zainstaluj pakiety…", "Install packages…"), disabled: !this.python, run: () => void this.addPackages() },
      ...(own ? [] : [{ label: langText("Pobierz Pythona 3.12 (ok. 15 MB)…", "Download Python 3.12 (about 15 MB)…"), run: () => void this.getPython() }]),
      { label: langText("Odśwież listę", "Refresh the list"), run: () => void this.refreshPythons() },
    ];
  }

  private async usePython(item: Interpreter): Promise<void> {
    if (item.path === this.python?.path) return;
    this.python = item;
    rememberPython(this.folder, item.path);
    this.drawPythonButton();
    // The variables live in the kernel of the old Python: the next run starts the new one.
    if (this.kernel && this.kernel.state !== "off") { await this.kernel.stop(); this.setStatus("off"); }
  }

  private async getPython(): Promise<Interpreter | undefined> {
    const path = await downloadPython(() => this.refreshPythons());
    if (!path) return undefined;
    const own = this.pythons?.find(item => item.kind === "own");
    if (own && !this.pythons?.some(item => item.kind === "venv")) await this.usePython(own);
    return this.python;
  }

  private async makeEnvironment(): Promise<void> {
    if (!this.python) return;
    const made = await createEnvironment(this.python.path, this.folder, true, () => this.refreshPythons());
    if (!made) return;
    const environment = this.pythons?.find(item => item.path === made);
    if (environment) await this.usePython(environment);
  }

  private async addPackages(): Promise<void> {
    if (!this.python) return;
    const packages = await askForPackages(this.python.ipython);
    if (!packages.length) return;
    const path = this.python.path;
    if (await installPackages(path, packages, () => this.refreshPythons())) {
      this.python = this.pythons?.find(item => item.path === path) ?? this.python;
      this.drawPythonButton();
      if (this.kernel?.state === "idle") showToast(langText("Pakiety zainstalowane. Uruchom jądro od nowa, jeśli komórki mają ich użyć.", "The packages are installed. Restart the kernel if the cells are to use them."));
    }
  }

  // ---- The kernel

  private setStatus(state: KernelState, detail?: { version?: string; ipython?: boolean; log?: string; exitCode?: number | null }): void {
    const texts: Record<KernelState, string> = {
      off: langText("Jądro wyłączone", "Kernel off"),
      starting: langText("Uruchamianie jądra…", "Starting the kernel…"),
      idle: langText("Gotowe", "Ready"),
      busy: langText("Pracuje…", "Working…"),
    };
    let text = texts[state];
    if (state === "idle" && this.kernel && !this.kernel.ipython) text += langText(" · bez Jupytera: polecenia % i ! nie działają", " · without Jupyter: % and ! commands do not work");
    this.status.textContent = text;
    this.status.dataset.state = state;
    if (state === "off" && detail?.exitCode !== undefined && detail.exitCode !== 0 && detail.log) showToast(`${langText("Jądro zakończyło się", "The kernel ended")}: ${detail.log.split("\n").slice(-3).join(" ")}`);
  }

  /** The kernel, started when needed; asks for Python first when there is none. */
  private async ensureKernel(): Promise<Kernel | null> {
    if (this.kernel && this.kernel.state !== "off") return this.kernel;
    if (!this.pythons) await this.refreshPythons();
    if (!this.python) {
      const agreed = await appConfirm(langText("Na tym komputerze nie ma Pythona. Pobrać oficjalnego Pythona 3.12 (ok. 15 MB) do danych TypeNova?", "There is no Python on this computer. Download the official Python 3.12 (about 15 MB) into the data of TypeNova?"), { confirmLabel: langText("Pobierz", "Download") });
      if (!agreed || !(await this.getPython())) return null;
    }
    this.kernel ??= new Kernel({ onCell: message => this.receive(message), onState: (state, detail) => { this.setState(state); this.setStatus(state, detail); } });
    try { await this.kernel.start(this.python!.path, this.folder); }
    catch (error) { showToast(`${langText("Nie można uruchomić Pythona", "Could not start Python")}: ${String(error)}`); return null; }
    return this.kernel;
  }

  private setState(state: KernelState): void {
    this.element.classList.toggle("is-busy", state === "busy" || state === "starting");
    if (state === "off") for (const [, run] of this.runs) this.views.get(run.cell.id)?.refresh();
  }

  private receive(message: KernelMessage): void {
    if (!("id" in message) || message.id === null) return;
    const run = this.runs.get(message.id);
    if (!run) return;
    const view = this.views.get(run.cell.id);
    if (message.t === "done") {
      if (message.count !== null) run.cell.execution_count = message.count;
      this.runs.delete(message.id);
      view?.refresh();
      this.markQueued();
      this.changed();
      return;
    }
    const next = applyMessage(run.cell.outputs, message, run.pendingClear);
    run.cell.outputs = next.outputs;
    run.pendingClear = next.pendingClear;
    view?.refresh("running");
    this.changed();
  }

  private markQueued(): void {
    const waiting = new Set(this.kernel?.waiting() ?? []);
    for (const [number, run] of this.runs) this.views.get(run.cell.id)?.refresh(waiting.has(number) ? "queued" : "running");
  }

  private async runCells(cells: readonly Cell[]): Promise<void> {
    const code = cells.filter(cell => cell.cell_type === "code" && cell.source.trim());
    if (!code.length) return;
    for (const cell of code) { cell.outputs = []; const number = ++this.runNumber; this.runs.set(number, { cell, pendingClear: false }); }
    this.markQueued();
    const kernel = await this.ensureKernel();
    if (!kernel) {
      for (const [number, run] of [...this.runs]) if (code.includes(run.cell)) { this.runs.delete(number); this.views.get(run.cell.id)?.refresh(); }
      return;
    }
    for (const [number, run] of this.runs) if (code.includes(run.cell)) kernel.run(number, run.cell.source);
    this.markQueued();
  }

  private runAll(): Promise<void> { return this.runCells(this.notebook?.cells ?? []); }

  private interrupt(): void {
    const dropped = new Set(this.kernel?.interrupt() ?? []);
    for (const number of dropped) { const run = this.runs.get(number); this.runs.delete(number); if (run) this.views.get(run.cell.id)?.refresh(); }
  }

  private async restart(): Promise<void> {
    if (!this.kernel || this.kernel.state === "off") { await this.ensureKernel(); return; }
    await this.kernel.stop();
    this.runs.clear();
    for (const view of this.views.values()) view.refresh();
    await this.ensureKernel();
  }

  private clearOutputs(): void {
    for (const cell of this.notebook?.cells ?? []) { cell.outputs = []; cell.execution_count = null; this.views.get(cell.id)?.refresh(); }
    this.changed();
  }

  // ---- The cells

  private readonly actions: CellActions = {
    changed: () => this.changed(),
    run: (cell, how) => this.runOne(cell, how),
    move: (cell, step) => this.move(cell, step),
    add: (after, kind) => this.insert(after, kind),
    remove: cell => this.remove(cell),
    turn: (cell, kind) => this.turn(cell, kind),
    focusNeighbour: (cell, step) => this.neighbour(cell, step)?.focus(step < 0),
  };

  private neighbour(cell: Cell, step: -1 | 1): CellView | undefined {
    const cells = this.notebook?.cells ?? [];
    const other = cells[cells.indexOf(cell) + step];
    return other ? this.views.get(other.id) : undefined;
  }

  private runOne(cell: Cell, how: RunHow): void {
    if (cell.cell_type === "markdown") this.views.get(cell.id)?.edit(false);
    else void this.runCells([cell]);
    if (how === "insert") { this.insert(cell, "code"); return; }
    if (how !== "next") return;
    const next = this.neighbour(cell, 1);
    if (next) next.focus(); else this.insert(cell, "code");
  }

  private insert(after: Cell | null, kind: "code" | "markdown"): void {
    if (!this.notebook) return;
    const cell = newCell(kind);
    const at = after ? this.notebook.cells.indexOf(after) + 1 : this.notebook.cells.length;
    this.notebook.cells.splice(at, 0, cell);
    this.drawCells();
    this.views.get(cell.id)?.edit(true);
    this.views.get(cell.id)?.focus();
    this.changed();
  }

  private addAtEnd(kind: "code" | "markdown"): void { this.insert(this.notebook?.cells.at(-1) ?? null, kind); }

  private move(cell: Cell, step: -1 | 1): void {
    const cells = this.notebook?.cells;
    const at = cells?.indexOf(cell) ?? -1;
    if (!cells || at < 0 || !cells[at + step]) return;
    [cells[at], cells[at + step]] = [cells[at + step], cells[at]];
    this.drawCells();
    this.views.get(cell.id)?.element.querySelector<HTMLElement>(".nb-cell-tools button")?.focus();
    this.changed();
  }

  private remove(cell: Cell): void {
    const cells = this.notebook?.cells;
    if (!cells) return;
    const at = cells.indexOf(cell);
    cells.splice(at, 1);
    if (!cells.length) cells.push(newCell("code"));
    this.drawCells();
    this.views.get((cells[at] ?? cells[at - 1]).id)?.focus();
    this.changed();
  }

  private turn(cell: Cell, kind: "code" | "markdown"): void {
    cell.cell_type = kind;
    if (kind === "markdown") { cell.outputs = []; cell.execution_count = null; }
    this.views.get(cell.id)?.destroy();
    this.views.delete(cell.id);
    this.drawCells();
    this.views.get(cell.id)?.edit(true);
    this.changed();
  }

  /** Puts the views of the cells in the order of the notebook, making those that are new and dropping those that are gone. */
  private drawCells(): void {
    const cells = this.notebook?.cells ?? [];
    const present = new Set(cells.map(cell => cell.id));
    for (const [id, view] of this.views) if (!present.has(id)) { view.destroy(); this.views.delete(id); }
    const elements = cells.map(cell => {
      let view = this.views.get(cell.id);
      if (!view || view.cell !== cell) { view?.destroy(); view = new CellView(cell, this.actions); this.views.set(cell.id, view); }
      return view.element;
    });
    this.list.replaceChildren(...elements);
  }

  // ---- The text of the document

  /** The text of the document changed (it was opened, read again from disk, or edited as source): the notebook is drawn from it. */
  load(text: string): void {
    if (text === this.written && this.notebook) return;
    window.clearTimeout(this.writeTimer);
    this.writeTimer = 0;
    this.written = text;
    try { this.notebook = parseNotebook(text); }
    catch (error) { this.notebook = null; this.drawBroken(String(error)); return; }
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
    this.runs.clear();
    this.drawCells();
  }

  private drawBroken(reason: string): void {
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
    const box = el("div", "nb-broken");
    box.append(el("strong", "", langText("Tego notatnika nie da się odczytać.", "This notebook cannot be read.")), el("p", "", reason), textButton("plain-button", langText("Pokaż źródło", "Show the source"), () => this.host.showSource(), "code"));
    this.list.replaceChildren(box);
  }

  private changed(): void {
    window.clearTimeout(this.writeTimer);
    this.writeTimer = window.setTimeout(() => this.flush(), WRITE_DELAY);
  }

  /** Writes what changed into the document now (before a save, or when the notebook is left). */
  flush(): void {
    if (!this.writeTimer) return;
    window.clearTimeout(this.writeTimer);
    this.writeTimer = 0;
    if (!this.notebook) return;
    const text = serializeNotebook(this.notebook);
    if (text === this.written) return;
    this.written = text;
    this.host.write(text);
  }

  focus(): void { (this.views.values().next().value as CellView | undefined)?.focus(); }

  async dispose(): Promise<void> {
    this.flush();
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
    await this.kernel?.stop();
    this.element.remove();
  }
}
