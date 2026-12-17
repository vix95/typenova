/** Moving the agent files of a project from one place to the other only after the person agreed, with the files named first and a bar while they move; and the list of the agent files a project has. */
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { kitPlan, setKitMode } from "./kit";
import { groupProjectFiles, mainFileOf, type KitFile, type KitFileGroup, type KitMode, type KitProject, type KitReport } from "./kit-model";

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
      : langText(`Do folderu projektu wróci plików: ${plan.moving.length}. Twoje instrukcje, umiejętności i polecenia zostaną skopiowane do jego folderu .claude.`, `${plan.moving.length} files come back into the folder of the project. Your instructions, skills and commands are copied into its .claude folder.`))
    : outside
      ? langText("W projekcie nie ma plików agenta do przeniesienia. Nowe pliki agenta tego projektu będą trzymane w TypeNova.", "The project has no agent files to move. New agent files of this project are kept in TypeNova.")
      : langText("Nie ma plików do przeniesienia. Twoje instrukcje, umiejętności i polecenia zostaną skopiowane do folderu .claude projektu.", "There are no files to move. Your instructions, skills and commands are copied into the .claude folder of the project.")));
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

const GROUP_TEXT: Record<KitFileGroup, () => string> = {
  rules: () => langText("Instrukcje i reguły", "Instructions and rules"),
  skills: () => langText("Umiejętności", "Skills"),
  commands: () => langText("Polecenia", "Commands"),
  other: () => langText("Inne", "Other"),
};

/** The agent files the project has now, grouped, each one opened with a click. */
export function projectFilesPart(project: KitProject, open: (file: KitFile) => void): HTMLElement {
  const box = el("section", "code-kit-project-files");
  box.append(el("h3", "", langText(`Pliki agenta w tym projekcie (${project.files.length})`, `Agent files in this project (${project.files.length})`)));
  if (!project.files.length) { box.append(el("p", "muted", langText("Ten projekt nie ma jeszcze plików agenta (CLAUDE.md, folderu .claude).", "This project has no agent files yet (CLAUDE.md, a .claude folder)."))); return box; }
  const groups = groupProjectFiles(project.files);
  for (const key of ["rules", "skills", "commands", "other"] as const) {
    if (!groups[key].length) continue;
    const list = el("ul", "code-kit-list");
    for (const entry of groups[key]) {
      const file = mainFileOf(entry), row = el("li", "code-kit-item"), words = el("span", "code-kit-words");
      const where = [
        file.place === "data" ? langText("w TypeNova", "in TypeNova") : langText("w projekcie", "in the project"),
        ...(entry.files.some(item => item.committed) ? [langText("w git", "in git")] : []),
        ...(entry.files.length > 1 ? [langText(`${entry.files.length} plików`, `${entry.files.length} files`)] : []),
      ].join(" · ");
      words.append(el("b", "", entry.name), el("small", "", where));
      row.append(words, iconButton("edit", langText(`Otwórz: ${entry.name}`, `Open: ${entry.name}`), () => open(file)));
      list.append(row);
    }
    box.append(el("h4", "", GROUP_TEXT[key]()), list);
  }
  return box;
}
