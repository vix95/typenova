/** The part of the window of local models that finds models on Hugging Face: a search in the order chosen (suggested, the most downloaded or the most liked), the GGUF files of a repository, whether each fits this computer, and the file suggested for it. */
import { formatSize } from "../servers/ftp-model";
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { fitOf, isHubSort, parseRepos, quantOf, suggestedFile, HUB_SORTS, type Fit, type Hardware, type HubFile, type HubRepo, type HubSort } from "./engine-model";
import { hubFiles, searchHub } from "./engine";

export interface DiscoverHost {
  hardware: () => Hardware | null;
  /** A download goes on, so no other can begin. */
  busy: () => boolean;
  have: (repo: string, file: string) => boolean;
  get: (repo: string, file: HubFile) => void;
}

const language = (): string => (document.documentElement.lang === "en" ? "en" : "pl");
export const sizeText = (bytes: number): string => formatSize(bytes, language() === "pl");
const compact = (value: number): string => new Intl.NumberFormat(language(), { notation: "compact", maximumFractionDigits: 1 }).format(value);

function fitWords(fit: Fit): string {
  switch (fit) {
    case "gpu": return langText("Zmieści się na karcie graficznej", "Fits on the graphics card");
    case "partial": return langText("Część na karcie, część w pamięci", "Partly on the card, partly in memory");
    case "cpu": return langText("Na procesorze, wolniej", "On the processor, slower");
    case "too-big": return langText("Za duży dla tego komputera", "Too large for this computer");
    default: return "";
  }
}

/** A file of a repository; what it says of the fit is worked out again when the hardware becomes known. */
function fileRow(host: DiscoverHost, repo: string, file: HubFile, all: readonly HubFile[]): { element: HTMLElement; refresh: () => void } {
  const row = el("div", "code-engine-file"), words = el("div", "code-engine-file-words"), facts = el("small");
  const name = file.path.split("/").pop() ?? file.path, quant = quantOf(file.path);
  const tag = el("span", "code-engine-tag", langText("Polecany dla tego komputera", "Suggested for this computer"));
  words.append(el("b", "", name), facts, tag);
  const get = textButton("plain-button", langText("Pobierz", "Download"), () => host.get(repo, file), "arrowDown");
  row.append(words, get);
  const refresh = (): void => {
    const have = host.have(repo, file.path), fit = fitOf(file.size, host.hardware());
    facts.textContent = [sizeText(file.size), quant, fitWords(fit)].filter(Boolean).join(" · ");
    row.classList.toggle("is-too-big", fit === "too-big");
    tag.hidden = suggestedFile(all, host.hardware()) !== file.path;
    get.disabled = have || host.busy();
    get.querySelector("span")!.textContent = have ? langText("Pobrany", "Downloaded") : langText("Pobierz", "Download");
    get.setAttribute("aria-label", have ? langText(`Pobrany: ${name}`, `Downloaded: ${name}`) : langText(`Pobierz ${name} (${sizeText(file.size)})`, `Download ${name} (${sizeText(file.size)})`));
  };
  refresh();
  return { element: row, refresh };
}

/** The orders of the search: their names, what each means, and the heading of the list without words. */
function sortTexts(sort: HubSort): { words: string; tip: string; heading: string } {
  switch (sort) {
    case "trendingScore": return {
      words: langText("Polecane", "Suggested"),
      tip: langText("Polecane przez Hugging Face: modele, które teraz zyskują najwięcej uwagi", "Suggested by Hugging Face: the models that gain the most attention now"),
      heading: langText("Odkryj modele: polecane", "Discover models: suggested"),
    };
    case "likes": return {
      words: langText("Polubienia", "Likes"),
      tip: langText("Najpierw modele z największą liczbą polubień", "The models with the most likes first"),
      heading: langText("Odkryj modele: najczęściej lubiane", "Discover models: the most liked"),
    };
    default: return {
      words: langText("Pobrania", "Downloads"),
      tip: langText("Najpierw modele pobierane najczęściej", "The most downloaded models first"),
      heading: langText("Odkryj modele: najczęściej pobierane", "Discover models: the most downloaded"),
    };
  }
}

const SORT_KEY = "typenova.engine.sort";

function keptSort(): HubSort {
  const kept = localStorage.getItem(SORT_KEY);
  return isHubSort(kept) ? kept : "downloads";
}

/** The switch of the order of the search; the order chosen stays for the next time. */
function sortSwitch(chosen: () => HubSort, choose: (sort: HubSort) => void): { element: HTMLElement; refresh: () => void } {
  const group = el("div", "mode-switch code-engine-sorts");
  group.setAttribute("role", "group");
  const buttons = HUB_SORTS.map(sort => {
    const button = textButton("", "", () => choose(sort));
    button.dataset.sort = sort;
    return button;
  });
  group.append(...buttons);
  const refresh = (): void => {
    group.setAttribute("aria-label", langText("Kolejność wyników", "Order of the results"));
    for (const button of buttons) {
      const sort = button.dataset.sort as HubSort, texts = sortTexts(sort);
      button.querySelector("span")!.textContent = texts.words;
      button.dataset.tooltip = texts.tip;
      button.setAttribute("aria-pressed", String(sort === chosen()));
    }
  };
  refresh();
  return { element: group, refresh };
}

export function discoverSection(host: DiscoverHost): { element: HTMLElement; refresh: () => void } {
  const box = el("section", "code-engine-discover"), heading = el("h3", "", langText("Odkryj modele", "Discover models"));
  const bar = el("form", "code-engine-search"), input = el("input"), list = el("div", "code-engine-repos"), refreshers = new Set<() => void>();
  input.type = "search";
  input.placeholder = langText("Szukaj na Hugging Face, np. qwen coder", "Search Hugging Face, e.g. qwen coder");
  input.setAttribute("aria-label", langText("Szukaj modeli na Hugging Face", "Search for models on Hugging Face"));
  input.spellcheck = false;
  const go = el("button", "plain-button", langText("Szukaj", "Search"));
  go.type = "submit";
  bar.append(input, go);
  let asked = 0, sort = keptSort();
  const sorts = sortSwitch(() => sort, next => {
    sort = next;
    localStorage.setItem(SORT_KEY, next);
    sorts.refresh();
    void search();
  });

  const openRepo = async (repo: HubRepo, toggle: HTMLButtonElement, files: HTMLElement): Promise<void> => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    files.hidden = !open;
    if (!open || files.dataset.read) return;
    files.replaceChildren(el("p", "muted", langText("Czytam pliki…", "Reading the files…")));
    try {
      const all = (await hubFiles(repo.id)).sort((a, b) => a.size - b.size);
      files.dataset.read = "1";
      const rows = all.map(file => fileRow(host, repo.id, file, all));
      for (const row of rows) refreshers.add(row.refresh);
      files.replaceChildren(...(rows.length ? rows.map(row => row.element) : [el("p", "muted", langText("To repozytorium nie ma pojedynczych plików GGUF.", "This repository has no single GGUF files."))]));
    } catch (error) {
      files.replaceChildren(el("p", "code-engine-problem", langText(`Nie udało się odczytać plików: ${String(error)}`, `The files could not be read: ${String(error)}`)));
    }
  };

  const repoRow = (repo: HubRepo): HTMLElement => {
    const item = el("div", "code-engine-repo"), toggle = el("button", "code-engine-repo-head"), files = el("div", "code-engine-files");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    files.hidden = true;
    files.id = `codeEngineFiles${repo.id.replace(/[^A-Za-z0-9]/g, "-")}`;
    toggle.setAttribute("aria-controls", files.id);
    toggle.append(el("b", "", repo.id), el("small", "", langText(`pobrania: ${compact(repo.downloads)} · polubienia: ${compact(repo.likes)}`, `downloads: ${compact(repo.downloads)} · likes: ${compact(repo.likes)}`)));
    toggle.addEventListener("click", () => void openRepo(repo, toggle, files));
    item.append(toggle, files);
    return item;
  };

  const search = async (): Promise<void> => {
    const mine = ++asked, words = input.value.trim();
    list.setAttribute("aria-busy", "true");
    list.replaceChildren(el("p", "muted", langText("Szukam…", "Searching…")));
    refreshers.clear();
    try {
      const repos = parseRepos(await searchHub(words, sort));
      if (mine !== asked) return;
      heading.textContent = words ? langText("Odkryj modele", "Discover models") : sortTexts(sort).heading;
      list.replaceChildren(...(repos.length ? repos.map(repoRow) : [el("p", "muted", langText("Nic nie znaleziono. Spróbuj innych słów.", "Nothing was found. Try other words."))]));
    } catch (error) {
      if (mine === asked) list.replaceChildren(el("p", "code-engine-problem", langText(`Nie udało się połączyć z Hugging Face: ${String(error)}`, `Hugging Face could not be reached: ${String(error)}`)));
    } finally { if (mine === asked) list.removeAttribute("aria-busy"); }
  };
  bar.addEventListener("submit", event => { event.preventDefault(); void search(); });
  box.append(heading, el("p", "muted", langText("Modele w formacie GGUF z serwisu huggingface.co. Mniejsza kwantyzacja (Q4) to mniejszy plik i trochę słabsze odpowiedzi.", "Models in the GGUF format from huggingface.co. A smaller quantization (Q4) is a smaller file and slightly weaker answers.")), bar, sorts.element, list);
  void search();
  return { element: box, refresh: () => { for (const refresh of refreshers) refresh(); } };
}
