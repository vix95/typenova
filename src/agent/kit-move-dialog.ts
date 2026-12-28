/** Moving the agent files of a project from one place to the other only after the person agreed, with the files named first and a bar while they move; and the list of the agent files a project has. */
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { kitPlan, setKitMode, setKitMore } from "./kit";
import { groupProjectFiles, KIT_FILE_GROUPS, mainFileOf, moreOf, type KitFile, type KitFileGroup, type KitMode, type KitProject, type KitReport } from "./kit-model";

const SHOWN = 12;

function modal(className: string, title: string): { dialog: HTMLDialogElement; content: HTMLElement; actions: HTMLElement } {
  const dialog = el("dialog", className), content = el("div", "dialog-content"), heading = el("div", "dialog-title", title), actions = el("div", "dialog-actions");
  heading.id = `${className}${Date.now()}`;
  dialog.setAttribute("aria-labelledby", heading.id);
  content.append(heading);
  dialog.append(content);
  document.body.append(dialog);
  return { dialog, content, actions };
}

function fileList(paths: readonly string[]): HTMLElement {
  const list = el("ul", "code-kit-move-list");
  for (const path of paths.slice(0, SHOWN)) list.append(el("li", "", path));
  if (paths.length > SHOWN) list.append(el("li", "muted", langText(`i jeszcze ${paths.length - SHOWN}`, `and ${paths.length - SHOWN} more`)));
  return list;
}

/** Asks whether to move; names what would move where. Resolves true when the person agreed. */
async function askToMove(folder: string, mode: KitMode): Promise<boolean> {
  const plan = await kitPlan(folder, mode);
  const outside = mode === "outside";
  const { dialog, content, actions } = modal("code-kit-confirm", outside ? langText("Przenieść pliki agenta do TypeNova?", "Move the agent files into TypeNova?") : langText("Przenieść pliki agenta do repozytorium?", "Move the agent files into the repository?"));
  content.append(el("p", "", plan.moving.length
    ? (outside
      ? langText(`Z folderu projektu do danych TypeNova trafi plików: ${plan.moving.length}. Znikną z projektu i z git; agent TypeNova będzie je czytał stamtąd.`, `${plan.moving.length} files go from the folder of the project into the data of TypeNova. They leave the project and git; the agent of TypeNova reads them from there.`)
      : langText(`Do folderu projektu wróci plików: ${plan.moving.length}. Twoje globalne instrukcje, umiejętności i polecenia zostają w TypeNova.`, `${plan.moving.length} files come back into the folder of the project. Your global instructions, skills and commands stay in TypeNova.`))
    : outside
      ? langText("W projekcie nie ma plików agenta do przeniesienia. Nowe pliki agenta tego projektu będą trzymane w TypeNova.", "The project has no agent files to move. New agent files of this project are kept in TypeNova.")
      : langText("Nie ma plików do przeniesienia. Nowe pliki agenta tego projektu będą w repozytorium, a Twoje globalne pliki zostają w TypeNova.", "There are no files to move. New agent files of this project go into the repository, and your global files stay in TypeNova.")));
  if (plan.moving.length) content.append(fileList(plan.moving));
  if (plan.staying.length) content.append(el("p", "muted", langText("Zostaną w repozytorium, bo są już w git (usuń je commitem, jeśli mają zniknąć):", "They stay in the repository, as git keeps them (remove them with a commit if they are to go):")), fileList(plan.staying));
  let agreed = false;
  const go = textButton("primary", langText("Przenieś", "Move"), () => { agreed = true; dialog.close(); });
  actions.append(textButton("plain-button", langText("Anuluj", "Cancel"), () => dialog.close()), go);
  content.append(actions);
  dialog.showModal();
  go.focus();
  await new Promise<void>(resolve => dialog.addEventListener("close", () => { dialog.remove(); resolve(); }, { once: true }));
  return agreed;
}

/** Moves with a bar and the name of the file moving; resolves with the report (or throws). */
async function moveWithProgress(folder: string, mode: KitMode): Promise<KitReport> {
  const { dialog, content } = modal("code-kit-progress", langText("Przenoszenie plików agenta", "Moving the agent files"));
  const bar = el("progress", "code-kit-progress-bar"), now = el("p", "code-kit-progress-file");
  now.setAttribute("role", "status");
  bar.setAttribute("aria-label", langText("Postęp przenoszenia", "Progress of the move"));
  content.append(bar, now);
  // It cannot be closed while files move: the person would not see how it ended.
  dialog.addEventListener("cancel", event => event.preventDefault());
  dialog.showModal();
  try {
    return await setKitMode(folder, mode, (done, total, file) => { bar.max = Math.max(1, total); bar.value = done; now.textContent = `${done + 1}/${total} · ${file}`; });
  } finally {
    bar.max = 1; bar.value = 1;
    // A short move would only flash: the bar stays a moment at its end.
    await new Promise(resolve => setTimeout(resolve, 250));
    dialog.close(); dialog.remove();
  }
}

/** Changes the way a project keeps its agent files after asking; resolves with the report, or null when the person did not agree. */
export async function changeWay(folder: string, mode: KitMode): Promise<KitReport | null> {
  if (!(await askToMove(folder, mode))) return null;
  return moveWithProgress(folder, mode);
}

const GROUP_TEXT: Record<KitFileGroup, { title: () => string; about: () => string }> = {
  instructions: { title: () => langText("Instrukcje", "Instructions"), about: () => langText("CLAUDE.md, AGENTS.md i reguły: agent je zawsze stosuje (te z folderów, gdy w nich pracuje).", "CLAUDE.md, AGENTS.md and rules: the agent always follows them (those of folders when it works there).") },
  skills: { title: () => langText("Skille", "Skills"), about: () => langText("Foldery z plikiem SKILL.md: agent sięga po nie, gdy pasują do zadania.", "Folders with a SKILL.md file: the agent uses them when they fit the task.") },
  commands: { title: () => langText("Polecenia", "Commands"), about: () => langText("Wywołujesz je w wiadomości: /nazwa.", "You call them in a message: /name.") },
  agents: { title: () => langText("Subagenci", "Subagents"), about: () => langText("Opisy pomocników, którym agent może zlecić część pracy.", "Descriptions of helpers the agent can give part of the work to.") },
  settings: { title: () => langText("Ustawienia", "Settings"), about: () => langText("Hooki, uprawnienia i serwery MCP.", "Hooks, permissions and MCP servers.") },
  other: { title: () => langText("Dodane przez Ciebie", "Added by you"), about: () => langText("Ścieżki z „Inne pliki agentów”.", "The paths from “Other agent files”.") },
};

/** The switch of a project: the agent also gets the skills in `skills/` and the instructions of folders. Shown when the project has some. */
function moreSwitch(project: KitProject, groups: ReturnType<typeof groupProjectFiles>, changed: () => void): HTMLElement | null {
  const { skills, folders } = moreOf(groups);
  if (!skills && !folders) return null;
  const row = el("label", "code-kit-more"), box = el("input"), words = el("span", "code-extra-words");
  box.type = "checkbox";
  box.setAttribute("role", "switch");
  box.checked = project.more;
  box.setAttribute("aria-checked", String(project.more));
  const found = [skills ? langText(`skille z folderu skills/: ${skills}`, `skills in the skills/ folder: ${skills}`) : "", folders ? langText(`instrukcje podfolderów: ${folders}`, `instructions of folders: ${folders}`) : ""].filter(Boolean).join(", ");
  words.append(el("b", "", langText("Daj agentowi też skille z folderu skills/ i instrukcje podfolderów", "Give the agent also the skills in skills/ and the instructions of folders")), el("small", "", langText(`W tym projekcie: ${found}. Bez tego agent zna tylko CLAUDE.md projektu i .claude.`, `In this project: ${found}. Without it the agent knows only the project's CLAUDE.md and .claude.`)));
  box.addEventListener("change", () => {
    box.disabled = true;
    box.setAttribute("aria-checked", String(box.checked));
    void setKitMore(project.folder, box.checked).finally(changed);
  });
  row.append(box, words);
  return row;
}

/** The agent files the project has now, by what they are for, each one edited with a click. Only files an agent follows or uses: not the rest of .claude. */
export function projectFilesPart(project: KitProject, open: (file: KitFile, label: string) => void, changed: () => void = () => undefined): HTMLElement {
  const box = el("section", "code-kit-project-files");
  const groups = groupProjectFiles(project.files);
  const count = KIT_FILE_GROUPS.reduce((sum, key) => sum + groups[key].length, 0);
  box.append(el("h3", "", langText(`Pliki agenta w tym projekcie (${count})`, `Agent files in this project (${count})`)));
  const more = moreSwitch(project, groups, changed);
  if (more) box.append(more);
  if (!count) { box.append(el("p", "muted", langText("Ten projekt nie ma jeszcze instrukcji ani skilli dla agenta (CLAUDE.md, AGENTS.md, .claude/skills, skills/).", "This project has no instructions or skills for an agent yet (CLAUDE.md, AGENTS.md, .claude/skills, skills/)."))); return box; }
  for (const key of KIT_FILE_GROUPS) {
    if (!groups[key].length) continue;
    const list = el("ul", "code-kit-list");
    for (const entry of groups[key]) {
      const file = mainFileOf(entry), row = el("li", "code-kit-item"), words = el("span", "code-kit-words");
      const where = [
        entry.where || langText("cały projekt", "the whole project"),
        file.place === "data" ? langText("w TypeNova", "in TypeNova") : "",
        entry.files.some(item => item.committed) ? langText("w git", "in git") : "",
        entry.files.length > 1 ? langText(`${entry.files.length} plików`, `${entry.files.length} files`) : "",
      ].filter(Boolean).join(" · ");
      words.append(el("b", "", entry.name), el("small", "", where));
      const label = langText(`Edytuj: ${entry.name}`, `Edit: ${entry.name}`);
      row.append(words, iconButton("edit", label, () => open(file, label)));
      list.append(row);
    }
    box.append(el("h4", "", `${GROUP_TEXT[key].title()} (${groups[key].length})`), el("p", "muted code-kit-group-about", GROUP_TEXT[key].about()), list);
  }
  return box;
}
