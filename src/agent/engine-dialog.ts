/**
 * The window of the local models of the Code page: what this computer has, the engine (llama.cpp, downloaded with the first model in the version
 * that suits the computer), the models on this computer with loading, settings and removal, the download that goes on, the folders of the models,
 * and the models to discover.
 */
import { AiFailure } from "../ai/ai-client";
import { langText } from "../i18n/language";
import { formatDuration, secondsLeft } from "../servers/ftp-model";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import { cancelDownload, downloadModel, engineChanged, engineHardware, engineState, installEngine, loadModel, removeEngine, removeModel, saveModelSettings, unloadModel } from "./engine";
import { discoverSection, sizeText } from "./engine-discover";
import { foldersSection } from "./engine-folders";
import { modelLabel, percentOf, quantOf, VARIANT_NAMES, type EngineState, type Hardware, type HubFile, type LocalModel, type Variant } from "./engine-model";
import { openModelSettings } from "./engine-settings-dialog";
import { failureText } from "./failure-text";
import { refreshModels } from "./models";
import { saveProviderSettings } from "./provider-settings";

interface Job { label: string; total: number; done: number; first: { at: number; done: number } | null }
interface Ctx {
  state: EngineState | null;
  hardware: Hardware | null;
  job: Job | null;
  problem: string | null;
  /** The model the person is loading in this window. */
  loading: string | null;
  variant: Variant | null;
  redraw: () => void;
  reload: () => Promise<void>;
}
type Part = { element: HTMLElement; refresh: () => void };

let shown: HTMLDialogElement | null = null;

function machineText(hardware: Hardware): string {
  const cards = hardware.gpus.map(gpu => (gpu.memory ? `${gpu.name} ${sizeText(gpu.memory)}` : gpu.name));
  const memory = hardware.memory ? langText(`pamięć ${sizeText(hardware.memory)}`, `memory ${sizeText(hardware.memory)}`) : "";
  return [hardware.cpu, langText(`wątki: ${hardware.threads}`, `threads: ${hardware.threads}`), memory, ...cards].filter(Boolean).join(" · ");
}

function downloadProblem(error: unknown): string {
  const text = String(error);
  if (text === "checksum") return langText("Pobrany plik jest uszkodzony, więc go usunięto. Spróbuj jeszcze raz.", "The downloaded file is damaged, so it was removed. Try again.");
  if (/HTTP 40[13]/.test(text)) return langText("Ten model wymaga zalogowania na Hugging Face i akceptacji licencji. Wybierz inny.", "This model needs a sign-in on Hugging Face and an accepted licence. Choose another one.");
  return langText(`Nie udało się pobrać: ${text}`, `The download failed: ${text}`);
}

const failureOf = (error: unknown): AiFailure => {
  const item = (typeof error === "object" && error !== null ? error : {}) as { kind?: unknown; message?: unknown };
  return new AiFailure(typeof item.kind === "string" ? item.kind : "engine_failed", typeof item.message === "string" ? item.message : String(error));
};

/** Runs a download with its progress shown; true when it ended with the file, false when it was paused. */
async function runJob(ctx: Ctx, label: string, total: number, work: (progress: (done: number) => void) => Promise<boolean>): Promise<boolean> {
  const job: Job = { label, total, done: 0, first: null };
  ctx.job = job;
  ctx.problem = null;
  ctx.redraw();
  try {
    return await work(done => { job.done = done; job.first ??= { at: performance.now(), done }; ctx.redraw(); });
  } finally {
    ctx.job = null;
    await ctx.reload();
  }
}

/** Gets a model: the engine first when it is not there yet, then the file. */
async function getModel(ctx: Ctx, repo: string, file: HubFile): Promise<void> {
  try {
    if (!ctx.state?.installed) {
      const variant = ctx.variant ?? ctx.hardware?.recommended ?? "cpu", size = ctx.state?.variants.find(item => item.id === variant)?.size ?? 0;
      if (!await runJob(ctx, langText(`Silnik llama.cpp, wersja ${VARIANT_NAMES[variant]}`, `The llama.cpp engine, ${VARIANT_NAMES[variant]} version`), size, progress => installEngine(variant, progress))) return;
    }
    const name = file.path.split("/").pop() ?? file.path;
    if (!await runJob(ctx, name, file.size, progress => downloadModel(repo, file.path, progress))) return;
    saveProviderSettings("engine", { on: true });
    void refreshModels();
    engineChanged();
    showToast(langText(`Model ${modelLabel(name)} jest gotowy. Wybierz go pod polem wiadomości.`, `The model ${modelLabel(name)} is ready. Choose it under the message field.`));
  } catch (error) {
    ctx.problem = downloadProblem(error);
    ctx.redraw();
  }
}

function engineBox(ctx: Ctx): Part {
  const box = el("section", "code-engine-box"), state = el("p", "code-engine-state"), row = el("div", "code-engine-row"), select = el("select");
  select.setAttribute("aria-label", langText("Wersja silnika", "Version of the engine"));
  select.addEventListener("change", () => { ctx.variant = select.value as Variant; ctx.redraw(); });
  const install = textButton("plain-button", "", () => {
    const variant = ctx.variant, size = ctx.state?.variants.find(item => item.id === variant)?.size ?? 0;
    if (!variant) return;
    void runJob(ctx, langText(`Silnik llama.cpp, wersja ${VARIANT_NAMES[variant]}`, `The llama.cpp engine, ${VARIANT_NAMES[variant]} version`), size, progress => installEngine(variant, progress))
      .then(() => engineChanged(), error => { ctx.problem = downloadProblem(error); ctx.redraw(); });
  }, "arrowDown");
  const remove = textButton("plain-button", langText("Usuń silnik", "Remove the engine"), () => void (async () => {
    if (!await appConfirm(langText("Usunąć silnik modeli lokalnych z tego komputera? Pobrane modele zostaną.", "Remove the engine of the local models from this computer? The downloaded models stay."), { confirmLabel: langText("Usuń", "Remove"), primaryAction: "cancel" })) return;
    await removeEngine().catch(error => showToast(String(error)));
    await ctx.reload();
    void refreshModels();
  })(), "trash");
  row.append(select, install, remove);
  box.append(el("h3", "", langText("Silnik", "Engine")), state, row);
  let labels = "";
  const refresh = (): void => {
    const now = ctx.state;
    if (!now) { state.textContent = langText("Sprawdzam…", "Checking…"); row.hidden = true; return; }
    row.hidden = false;
    ctx.variant ??= now.installed ?? ctx.hardware?.recommended ?? null;
    const recommended = ctx.hardware?.recommended;
    const options = now.variants.map(item => ({ value: item.id, words: `${VARIANT_NAMES[item.id]} · ${sizeText(item.size)}${item.id === recommended ? langText(" (zalecana dla tego komputera)", " (suggested for this computer)") : ""}` }));
    if (JSON.stringify(options) !== labels) { labels = JSON.stringify(options); select.replaceChildren(...options.map(item => Object.assign(el("option", "", item.words), { value: item.value }))); }
    if (ctx.variant) select.value = ctx.variant;
    state.textContent = now.installed
      ? langText(`llama.cpp ${now.build}, wersja ${VARIANT_NAMES[now.installed]}: zainstalowany.`, `llama.cpp ${now.build}, ${VARIANT_NAMES[now.installed]} version: installed.`)
      : langText(`Silnik llama.cpp ${now.build} nie jest jeszcze zainstalowany. Pobierze się sam z pierwszym modelem, w wersji wybranej poniżej.`, `The llama.cpp ${now.build} engine is not installed yet. It downloads itself with the first model, in the version chosen below.`);
    const same = ctx.variant === now.installed;
    install.querySelector("span")!.textContent = now.installed ? (same ? langText("Zainstalowany", "Installed") : langText("Zmień wersję", "Change the version")) : langText("Zainstaluj teraz", "Install now");
    install.disabled = !!ctx.job || same || !ctx.variant;
    select.disabled = !!ctx.job;
    remove.hidden = !now.installed;
    remove.disabled = !!ctx.job;
  };
  return { element: box, refresh };
}

function modelRow(ctx: Ctx, model: LocalModel): HTMLElement {
  const row = el("div", "code-engine-model"), words = el("div", "code-engine-file-words"), label = modelLabel(model.id), now = ctx.state;
  const loaded = now?.loaded?.id === model.id ? now.loaded : null, loading = ctx.loading === model.id || (loaded && !loaded.ready);
  const facts = [sizeText(model.size), quantOf(model.file), langText(`kontekst ${Math.round(model.settings.context / 1024)}k`, `context ${Math.round(model.settings.context / 1024)}k`), model.repo.startsWith("local/") ? "" : model.repo, model.own ? "" : model.folder];
  words.append(el("b", "", label), el("small", "", facts.filter(Boolean).join(" · ")));
  const chip = el("span", "code-engine-chip", loading ? langText("Ładowanie…", "Loading…") : loaded ? langText("Załadowany", "Loaded") : "");
  chip.hidden = !loading && !loaded;
  chip.classList.toggle("is-ready", !!loaded && !loading);
  const busy = !!ctx.job || !now?.installed;
  const toggle = loaded || loading
    ? textButton("plain-button", langText("Zwolnij", "Unload"), () => void unloadModel().finally(() => void ctx.reload()), "stop")
    : textButton("plain-button", langText("Załaduj", "Load"), () => void (async () => {
      ctx.loading = model.id;
      ctx.redraw();
      try { await loadModel(model.id); } catch (error) { if (ctx.loading === model.id) showToast(failureText(failureOf(error))); }
      finally { if (ctx.loading === model.id) ctx.loading = null; await ctx.reload(); }
    })(), "play");
  toggle.disabled = busy && !loaded && !loading;
  toggle.dataset.tooltip = loaded || loading ? langText("Zwalnia pamięć zajętą przez model", "Frees the memory the model takes") : langText("Wczytuje model do pamięci, żeby pierwsza odpowiedź przyszła od razu", "Loads the model into memory, so that the first answer comes at once");
  const settings = iconButton("settings", langText(`Ustawienia: ${label}`, `Settings: ${label}`), () => openModelSettings(model, ctx.hardware, async next => { await saveModelSettings(model.id, next); await ctx.reload(); void refreshModels(); }));
  const remove = iconButton("trash", langText(`Usuń: ${label}`, `Remove: ${label}`), () => void (async () => {
    if (!await appConfirm(langText(`Usunąć model ${label} (${sizeText(model.size)}) z tego komputera?`, `Remove the model ${label} (${sizeText(model.size)}) from this computer?`), { confirmLabel: langText("Usuń", "Remove"), primaryAction: "cancel" })) return;
    await removeModel(model.id).catch(error => showToast(String(error)));
    await ctx.reload();
    void refreshModels();
  })());
  remove.disabled = !!ctx.job;
  // A model of a folder of the person's own is only read: TypeNova does not remove it.
  remove.hidden = !model.own;
  row.append(words, chip, toggle, settings, remove);
  return row;
}

function modelsBox(ctx: Ctx): Part {
  const box = el("section", "code-engine-box"), list = el("div", "code-engine-models");
  box.append(el("h3", "", langText("Na tym komputerze", "On this computer")), list);
  let drawn = "";
  const refresh = (): void => {
    const now = ctx.state, signature = JSON.stringify([now?.models, now?.loaded, now?.installed, !!ctx.job, ctx.loading, document.documentElement.lang]);
    if (signature === drawn) return;
    drawn = signature;
    const models = now?.models ?? [];
    list.replaceChildren(...(models.length ? models.map(model => modelRow(ctx, model)) : [el("p", "muted", now ? langText("Nie ma jeszcze modeli. Znajdź któryś poniżej i pobierz go.", "There are no models yet. Find one below and download it.") : langText("Sprawdzam…", "Checking…"))]));
  };
  return { element: box, refresh };
}

function progressBox(ctx: Ctx): Part {
  const box = el("section", "code-engine-progress"), words = el("p", "code-engine-progress-words"), bar = el("progress", "code-kit-progress-bar"), problem = el("p", "code-engine-problem");
  const note = el("p", "muted code-provider-note", langText("Wstrzymane pobieranie, także przez zamknięcie okna, zacznie się następnym razem od miejsca przerwania.", "A paused download, also by closing the window, goes on from where it stopped the next time."));
  const pause = textButton("plain-button", langText("Wstrzymaj", "Pause"), () => void cancelDownload(), "pause");
  const row = el("div", "code-engine-row");
  bar.max = 100;
  bar.setAttribute("aria-label", langText("Postęp pobierania", "Progress of the download"));
  problem.setAttribute("role", "alert");
  row.append(bar, pause);
  box.append(words, row, note, problem);
  const refresh = (): void => {
    const job = ctx.job;
    box.hidden = !job && !ctx.problem;
    words.hidden = row.hidden = note.hidden = !job;
    problem.hidden = !ctx.problem;
    problem.textContent = ctx.problem ?? "";
    if (!job) return;
    const percent = percentOf(job.done, job.total), elapsed = job.first ? (performance.now() - job.first.at) / 1000 : 0;
    const speed = job.first && elapsed > 1 ? (job.done - job.first.done) / elapsed : 0, left = secondsLeft(job.done, job.total, speed);
    bar.value = percent;
    const leftWords = left === null ? "" : langText(` · zostało ${formatDuration(left)}`, ` · ${formatDuration(left)} left`);
    words.textContent = langText(`${job.label}: ${sizeText(job.done)} z ${sizeText(job.total)} (${percent}%)${leftWords}`, `${job.label}: ${sizeText(job.done)} of ${sizeText(job.total)} (${percent}%)${leftWords}`);
  };
  return { element: box, refresh };
}

export function openEngine(): void {
  if (shown) return;
  const dialog = el("dialog", "code-engine-dialog"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText("Modele lokalne", "Local models"));
  const machine = el("p", "code-engine-machine", langText("Sprawdzam sprzęt…", "Checking the hardware…")), actions = el("div", "dialog-actions");
  title.id = "codeEngineTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  const ctx: Ctx = { state: null, hardware: null, job: null, problem: null, loading: null, variant: null, redraw: () => undefined, reload: async () => undefined };
  const engine = engineBox(ctx), models = modelsBox(ctx), progress = progressBox(ctx);
  const discover = discoverSection({ hardware: () => ctx.hardware, busy: () => !!ctx.job, have: (repo, file) => !!ctx.state?.models.some(model => model.id === `${repo}/${file}`), get: (repo, file) => void getModel(ctx, repo, file) });
  const folders = foldersSection({ busy: () => !!ctx.job, changed: async () => { await ctx.reload(); void refreshModels(); } });
  ctx.redraw = () => { engine.refresh(); models.refresh(); progress.refresh(); folders.refresh(); discover.refresh(); };
  ctx.reload = async () => {
    try { ctx.state = await engineState(); } catch (error) { ctx.problem = String(error); }
    ctx.redraw();
  };
  engineHardware().then(hardware => { ctx.hardware = hardware; machine.textContent = machineText(hardware); ctx.redraw(); }, () => { machine.textContent = langText("Nie udało się odczytać sprzętu tego komputera.", "The hardware of this computer could not be read."); });
  const close = textButton("primary", langText("Gotowe", "Done"), () => dialog.close());
  actions.append(close);
  content.append(title,
    el("p", "muted", langText("Modele działają na tym komputerze, bez internetu i bez kosztów. Rozmowa nie jest nigdzie wysyłana.", "The models run on this computer, without the internet and without costs. The conversation is not sent anywhere.")),
    machine, engine.element, progress.element, models.element, folders.element, discover.element, actions);
  dialog.append(content);
  // A model the agent loads, or one that is let go, shows here too.
  const timer = window.setInterval(() => void ctx.reload(), 1500);
  dialog.addEventListener("close", () => { window.clearInterval(timer); if (ctx.job) void cancelDownload(); dialog.remove(); shown = null; });
  document.body.append(dialog);
  shown = dialog;
  ctx.redraw();
  void ctx.reload();
  dialog.showModal();
  close.focus();
}
