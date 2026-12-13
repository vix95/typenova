/** The branch of the repository in use (of the open document, else of the first open project that has one): on the left of the status bar, and the name of the repository beside "Commit and push" and "Pull", which work on it. */
import { $ } from "../app/dom";
import { basename } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { onProjectRootsChanged } from "../project/project-roots";
import { gitHead, type GitHead } from "./git-api";
import { showGitPanel } from "./git-panel";
import { repositoryInUse } from "./git-sync-dialog";

const REFRESH_DELAY_MS = 200;

let repo: string | null = null;
let head: GitHead | null = null;
let asked = 0;
let timer = 0;

function render(): void {
  const name = head?.branch ?? head?.commit ?? "";
  const button = $("branchStatus"), repository = $("quickBarRepo");
  button.hidden = $("branchSeparator").hidden = !repo || !name;
  repository.hidden = !repo;
  if (!repo) return;
  repository.textContent = basename(repo);
  repository.dataset.tooltip = repo;
  $("branchStatusName").textContent = name;
  const label = head?.branch
    ? langText(`Gałąź „${name}” w „${basename(repo)}”: pokaż zmiany i gałęzie`, `Branch “${name}” in “${basename(repo)}”: show the changes and branches`)
    : langText(`Odłączony HEAD (${name}) w „${basename(repo)}”: pokaż zmiany i gałęzie`, `Detached HEAD (${name}) in “${basename(repo)}”: show the changes and branches`);
  button.dataset.tooltip = label;
  button.setAttribute("aria-label", label);
}

async function refresh(): Promise<void> {
  const mine = ++asked;
  const foundRepo = await repositoryInUse().catch(() => null);
  const foundHead = foundRepo ? await gitHead(foundRepo).catch(() => null) : null;
  // Another document was shown while git answered: its own answer is on the way.
  if (mine !== asked) return;
  repo = foundRepo; head = foundHead;
  render();
}

function later(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void refresh(), REFRESH_DELAY_MS);
}

export function installBranchStatus(): void {
  $("branchStatus").addEventListener("click", showGitPanel);
  for (const event of ["typenova:document-shown", "typenova:git-changed"]) document.addEventListener(event, later);
  document.addEventListener("typenova:language-changed", render);
  // The branch may have been switched in a terminal or another program.
  window.addEventListener("focus", later);
  onProjectRootsChanged(later);
  later();
}
