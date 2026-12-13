/** The branch of the repository in use and how many files changed, on the left of the status bar. */
import { $ } from "../app/dom";
import { basename } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { onProjectRootsChanged } from "../project/project-roots";
import { gitOverview, type GitOverview } from "./git-api";
import { showGitPanel } from "./git-panel";
import { repositoryInUse } from "./repository-in-use";

const REFRESH_DELAY_MS = 200;

let repo: string | null = null;
let overview: GitOverview | null = null;
let asked = 0;
let timer = 0;

/** "1 change", "2 changes" in the language of the program. */
export function changesText(count: number): string {
  if (document.documentElement.lang === "en") return `${count} ${count === 1 ? "change" : "changes"}`;
  const few = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return `${count} ${count === 1 ? "zmiana" : few ? "zmiany" : "zmian"}`;
}

function render(): void {
  const button = $("branchStatus");
  button.hidden = !repo || !overview;
  if (!repo || !overview) return;
  const where = overview.detached ? langText("starsza wersja", "older version") : overview.head;
  const text = overview.dirty ? `${where}, ${changesText(overview.dirty)}` : where;
  $("branchStatusName").textContent = text;
  const label = langText(`Zmiany w „${basename(repo)}” (gałąź ${overview.head})`, `Changes in “${basename(repo)}” (branch ${overview.head})`);
  button.dataset.tooltip = label;
  button.setAttribute("aria-label", `${label}: ${text}`);
}

async function refresh(): Promise<void> {
  const mine = ++asked;
  const foundRepo = await repositoryInUse().catch(() => null);
  const found = foundRepo ? await gitOverview(foundRepo).catch(() => null) : null;
  // Another document was shown while git answered: its own answer is on the way.
  if (mine !== asked) return;
  repo = foundRepo; overview = found;
  render();
}

function later(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void refresh(), REFRESH_DELAY_MS);
}

export function installBranchStatus(): void {
  $("branchStatus").addEventListener("click", () => showGitPanel());
  for (const event of ["typenova:document-shown", "typenova:git-changed", "typenova:file-saved"]) document.addEventListener(event, later);
  document.addEventListener("typenova:language-changed", render);
  // The branch may have been switched in a terminal or another program.
  window.addEventListener("focus", later);
  onProjectRootsChanged(later);
  later();
}
