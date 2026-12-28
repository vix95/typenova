/** The window "Agent files": where the agent files of a project are kept (outside of the repository, in the data of the program, or in the repository), the person's own instructions, skills and commands for every project, and taking all of it to another computer. */
import { open as choose } from "@tauri-apps/plugin-dialog";
import { documentState } from "../documents/document-state";
import { basename } from "../filesystem/path-utils";
import { normalizedFsPath as normalizedPath } from "../filesystem/project-tree-operations";
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { askForName } from "../ui/name-dialog";
import { showActionToast, showToast } from "../ui/toast";
import { addToKit, exportKit, importKit, kitState, newInKit, removeFromKit, setKitDefaults } from "./kit";
import { editKitText } from "./kit-editor";
import { changeWay, projectFilesPart } from "./kit-move-dialog";
import { aboutItem, extraOf, KIT_KINDS, type KitItem, type KitKind, type KitMode, type KitReport, type KitState } from "./kit-model";

const KIND_TEXT: Record<KitKind, { title: () => string; one: () => string; note: () => string; add: () => string; fresh: () => string; ask: () => string }> = {
  rules: {
    title: () => langText("Instrukcje i reguły", "Instructions and rules"), one: () => langText("Instrukcja", "Instruction"),
    note: () => langText("Agent czyta je zawsze, jak CLAUDE.md.", "The agent always reads them, like CLAUDE.md."),
    add: () => langText("Dodaj z pliku…", "Add from a file…"), fresh: () => langText("Nowa…", "New…"), ask: () => langText("Nazwa instrukcji", "Name of the instruction"),
  },
  skills: {
    title: () => langText("Umiejętności", "Skills"), one: () => langText("Umiejętność", "Skill"),
    note: () => langText("Agent sięga po nie, gdy pasują do zadania. Umiejętność to folder z plikiem SKILL.md.", "The agent uses them when they fit the task. A skill is a folder with a SKILL.md file."),
    add: () => langText("Dodaj folder…", "Add a folder…"), fresh: () => langText("Nowa…", "New…"), ask: () => langText("Nazwa umiejętności", "Name of the skill"),
  },
  commands: {
    title: () => langText("Polecenia", "Commands"), one: () => langText("Polecenie", "Command"),
    note: () => langText("Wywołujesz je w wiadomości: /nazwa.", "You call them in a message: /name."),
    add: () => langText("Dodaj z pliku…", "Add from a file…"), fresh: () => langText("Nowe…", "New…"), ask: () => langText("Nazwa polecenia", "Name of the command"),
  },
};

/** The name of one of the person's files from its path: the folder of a skill, the file of an instruction or a command without `.md`. */
function nameOf(kind: KitKind, path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return kind === "skills" ? parts[parts.length - 2] ?? "" : (parts[parts.length - 1] ?? "").replace(/\.md$/i, "");
}

const list = (names: readonly string[]): string => (names.length > 6 ? `${names.slice(0, 6).join(", ")}… (+${names.length - 6})` : names.join(", "));

/** What a move did, in a few sentences. */
export function reportText(report: KitReport): string {
  const parts: string[] = [];
  if (report.moved) parts.push(langText(`Przeniesiono plików: ${report.moved}.`, `Files moved: ${report.moved}.`));
  if (report.kept.length) parts.push(langText(`Zostały na miejscu, bo po drugiej stronie jest inny plik o tej nazwie: ${list(report.kept)}.`, `Left where they were, as the other side has another file of that name: ${list(report.kept)}.`));
  if (report.committed.length) parts.push(langText(`Są już w historii git, więc zostały w repozytorium: ${list(report.committed)}. Jeśli mają z niego zniknąć, usuń je commitem.`, `They are in the history of git already, so they stayed in the repository: ${list(report.committed)}. Remove them with a commit if they are to go.`));
  return parts.join(" ") || langText("Gotowe. Nie było czego przenosić.", "Done. There was nothing to move.");
}

const failed = (error: unknown): void => showToast(String(error));

interface Window { folder: string | null; dialog: HTMLDialogElement; body: HTMLElement; status: HTMLElement; draw: () => Promise<void> }

/** Edits a file in its window; when it was saved the list is drawn again and the focus goes back to the button with that name. */
function editIn(view: Window, title: string, path: string, button: string): void {
  void editKitText({ title, path }).then(async saved => {
    if (saved) await view.draw();
    [...view.body.querySelectorAll<HTMLElement>("button[aria-label]")].find(found => found.getAttribute("aria-label") === button)?.focus();
  }, failed);
}

function modeChoice(view: Window, value: KitMode, mode: KitMode, title: string, about: string): HTMLElement {
  const box = el("label", "code-kit-choice"), input = el("input"), words = el("span", "code-extra-words");
  input.type = "radio";
  input.name = "codeKitMode";
  input.value = value;
  input.checked = value === mode;
  words.append(el("b", "", title), el("small", "", about));
  // Nothing moves until the person agreed: the files are named first, then moved with a bar. Without agreement the choice goes back.
  input.addEventListener("change", () => {
    if (!input.checked || !view.folder) return;
    for (const radio of view.body.querySelectorAll<HTMLInputElement>("input[name=codeKitMode]")) radio.disabled = true;
    void changeWay(view.folder, value).then(report => { view.status.textContent = report ? reportText(report) : ""; }, error => { view.status.textContent = String(error); })
      .finally(() => void view.draw().then(() => view.body.querySelector<HTMLInputElement>("input[name=codeKitMode]:checked")?.focus()));
  });
  box.append(input, words);
  return box;
}

/** The choice of the project the upper part is about: the project folders open in TypeNova, and the folder of the session if it is another one. */
function projectChooser(view: Window): HTMLElement {
  const folders = [...documentState.projectRoots];
  if (view.folder && !folders.some(folder => normalizedPath(folder) === normalizedPath(view.folder!))) folders.unshift(view.folder);
  const row = el("label", "code-kit-default code-kit-project"), select = el("select");
  for (const folder of folders) {
    const option = el("option", "", basename(folder));
    option.value = folder;
    option.title = folder;
    option.selected = !!view.folder && normalizedPath(folder) === normalizedPath(view.folder);
    select.append(option);
  }
  if (!folders.length) { select.disabled = true; select.append(el("option", "", langText("Brak otwartych projektów", "No open projects"))); }
  select.addEventListener("change", () => { view.folder = select.value; view.status.textContent = ""; void view.draw().then(() => view.body.querySelector<HTMLSelectElement>(".code-kit-project select")?.focus()); });
  row.append(el("span", "", langText("Projekt:", "Project:")), select);
  return row;
}

function projectPart(view: Window, state: KitState): HTMLElement[] {
  const project = state.project;
  if (!project) return [projectChooser(view), el("p", "muted", langText("Otwórz folder projektu w TypeNova, aby ustawić, gdzie są jego pliki agenta.", "Open a project folder in TypeNova to set where its agent files are."))];
  const group = el("div", "code-kit-choices");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", langText("Gdzie są pliki agenta tego projektu", "Where the agent files of this project are"));
  group.append(
    modeChoice(view, "outside", project.mode, langText("Poza repozytorium", "Outside of the repository"), langText("CLAUDE.md, folder .claude i inne pliki agenta tego projektu są w TypeNova, nie w git. Agent strony Kod i Claude otwierany z TypeNova czytają je stamtąd, inne programy ich nie widzą.", "CLAUDE.md, the .claude folder and other agent files of this project are in TypeNova, not in git. The agent of the Code page and Claude opened from TypeNova read them from there, other programs do not see them.")),
    modeChoice(view, "repo", project.mode, langText("W repozytorium", "In the repository"), langText("Pliki agenta tego projektu są w projekcie i trafiają do git razem z kodem. Twoje globalne instrukcje, umiejętności i polecenia zostają w TypeNova.", "The agent files of this project are in the project and go into git with the code. Your global instructions, skills and commands stay in TypeNova.")),
  );
  const parts: HTMLElement[] = [projectChooser(view), group];
  if (project.mode === "outside") {
    parts.push(el("p", "muted", langText(`Plików tego projektu w TypeNova: ${project.stored}.`, `Files of this project in TypeNova: ${project.stored}.`)));
    if (project.waiting) {
      const row = el("div", "code-kit-waiting"), folder = project.folder;
      row.append(el("span", "", langText(`W projekcie są pliki agenta spoza git (${project.waiting}), np. zapisane przez inne programy.`, `The project has agent files that git does not keep (${project.waiting}), such as those other programs wrote.`)),
        textButton("plain-button", langText("Przenieś do TypeNova…", "Move them into TypeNova…"), () => { void changeWay(folder, "outside").then(report => { if (report) view.status.textContent = reportText(report); }, failed).finally(() => void view.draw()); }));
      parts.push(row);
    }
  }
  parts.push(projectFilesPart(project, (file, label) => editIn(view, file.path, file.full, label), () => void view.draw().then(() => view.body.querySelector<HTMLElement>(".code-kit-more input")?.focus())));
  return parts;
}

async function addFrom(kind: KitKind): Promise<string[]> {
  const picked = await choose(kind === "skills" ? { directory: true, multiple: true, title: KIND_TEXT.skills.add() } : { multiple: true, title: KIND_TEXT[kind].add(), filters: [{ name: "Markdown", extensions: ["md"] }] });
  const paths = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
  const added: string[] = [];
  for (const path of paths) { try { added.push(await addToKit(kind, path)); } catch (error) { showToast(`${basename(path)}: ${String(error)}`); } }
  return added;
}

function itemRow(view: Window, item: KitItem): HTMLElement {
  const row = el("li", "code-kit-item"), words = el("span", "code-kit-words"), about = aboutItem(item);
  words.append(el("b", "", item.name), ...(about ? [el("small", "", about)] : []));
  const label = langText(`Edytuj: ${item.name}`, `Edit: ${item.name}`);
  const edit = iconButton("edit", label, () => editIn(view, `${KIND_TEXT[item.kind].one()}: ${item.name}`, item.path, label));
  const remove = iconButton("trash", langText(`Usuń: ${item.name}`, `Remove: ${item.name}`), () => {
    void removeFromKit(item.kind, item.name).then(kept => {
      void view.draw();
      showActionToast(langText(`Usunięto: ${item.name}`, `Removed: ${item.name}`), langText("Cofnij", "Undo"), () => void addToKit(item.kind, kept).then(() => view.draw(), failed));
    }, failed);
  });
  row.append(words, edit, remove);
  return row;
}

function kindPart(view: Window, kind: KitKind, items: readonly KitItem[]): HTMLElement {
  const part = el("section", "code-kit-group"), head = el("div", "code-kit-head"), text = KIND_TEXT[kind], title = el("h3", "", text.title());
  title.id = `codeKit-${kind}`;
  part.setAttribute("aria-labelledby", title.id);
  const add = textButton("quiet-button", text.add(), () => void addFrom(kind).then(added => { if (added.length) void view.draw(); }), "plus");
  const fresh = textButton("quiet-button", text.fresh(), () => void askForName({ title: text.ask(), label: text.ask(), validate: name => (name.trim() ? null : langText("Wpisz nazwę.", "Write a name.")), confirmLabel: langText("Utwórz", "Create") }).then(async name => {
    if (!name) return;
    try {
      const path = await newInKit(kind, name), shown = nameOf(kind, path);
      await view.draw();
      // A new file that was never saved is not kept: it goes to the bin of the data like a removed one.
      const saved = await editKitText({ title: `${text.one()}: ${shown}`, path });
      if (!saved) await removeFromKit(kind, shown);
      await view.draw();
      const label = langText(`Edytuj: ${shown}`, `Edit: ${shown}`), head = view.body.querySelector(`#codeKit-${kind}`)?.parentElement;
      (saved ? [...view.body.querySelectorAll<HTMLElement>("button[aria-label]")].find(found => found.getAttribute("aria-label") === label) : head?.querySelector<HTMLElement>("button:last-of-type"))?.focus();
    } catch (error) { failed(error); }
  }), "edit");
  head.append(title, add, fresh);
  const rows = el("ul", "code-kit-list");
  rows.setAttribute("aria-labelledby", title.id);
  rows.append(...items.map(item => itemRow(view, item)));
  part.append(head, el("p", "muted", text.note()), ...(items.length ? [rows] : [el("p", "muted code-kit-empty", langText("Jeszcze nic tu nie ma.", "Nothing here yet."))]));
  return part;
}

function defaultsPart(state: KitState): HTMLElement[] {
  const select = el("select"), extra = el("input"), row = el("div", "code-kit-default"), extraRow = el("label", "code-kit-extra");
  select.setAttribute("aria-label", langText("Pliki agenta nowych projektów", "Agent files of new projects"));
  for (const [value, text] of [["outside", langText("Poza repozytorium", "Outside of the repository")], ["repo", langText("W repozytorium", "In the repository")]] as const) {
    const option = el("option", "", text);
    option.value = value;
    option.selected = state.newProjects === value;
    select.append(option);
  }
  extra.type = "text";
  extra.spellcheck = false;
  extra.autocomplete = "off";
  extra.value = state.extra.join(", ");
  extra.placeholder = langText(".folder-agenta, NOTATKI-AGENTA.md", ".agent-folder, AGENT-NOTES.md");
  const save = (): void => { void setKitDefaults(select.value as KitMode, extraOf(extra.value)).catch(failed); };
  select.addEventListener("change", save);
  extra.addEventListener("change", save);
  row.append(el("span", "", langText("Pliki agenta nowych projektów:", "Agent files of new projects:")), select);
  extraRow.append(el("span", "", langText("Inne pliki agentów (ścieżki w projekcie, po przecinku):", "Other agent files (paths in the project, separated by commas):")), extra);
  const where = el("p", "muted", langText("Tu agent zakłada CLAUDE.md, reguły, umiejętności i polecenia nowego projektu. Twoje globalne pliki zawsze zostają w TypeNova.", "This is where the agent creates CLAUDE.md, rules, skills and commands of a new project. Your global files always stay in TypeNova."));
  return [el("h2", "", langText("Nowe projekty", "New projects")), row, where, extraRow, el("p", "muted", langText("CLAUDE.md, CLAUDE.local.md, AGENTS.md, .claude i .mcp.json są plikami agenta zawsze.", "CLAUDE.md, CLAUDE.local.md, AGENTS.md, .claude and .mcp.json are always agent files."))];
}

async function carryOut(view: Window): Promise<void> {
  const target = await choose({ directory: true, title: langText("Gdzie zapisać pliki agenta", "Where to save the agent files") });
  if (typeof target !== "string") return;
  const date = new Date().toISOString().slice(0, 10);
  try { const folder = await exportKit(`${target.replace(/[\\/]+$/, "")}/${langText("TypeNova - pliki agenta", "TypeNova - agent files")} ${date}`); view.status.textContent = langText(`Zapisano w: ${folder}`, `Saved in: ${folder}`); } catch (error) { failed(error); }
}

async function bringIn(view: Window): Promise<void> {
  const from = await choose({ directory: true, title: langText("Folder wyeksportowany z TypeNova", "A folder exported from TypeNova") });
  if (typeof from !== "string") return;
  try { const report = await importKit(from); view.status.textContent = langText(`Zaimportowano plików: ${report.copied}. Projekty z innego komputera zostaną rozpoznane po nazwie albo adresie repozytorium.`, `Files imported: ${report.copied}. Projects from the other computer are recognised by their name or the address of their repository.`); await view.draw(); } catch (error) { failed(error); }
}

export type KitPart = "project" | "global";

/** The two parts of the window side by side as a switch: what belongs to this repository, and what holds in every project. */
function partSwitch(shown: KitPart, choose: (part: KitPart) => void): HTMLElement {
  const group = el("div", "mode-switch code-kit-parts");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", langText("Ustawienia", "Settings"));
  for (const [part, words, tip] of [
    ["project", langText("To repozytorium", "This repository"), langText("Gdzie są pliki agenta tego projektu i co agent z nich czyta", "Where the agent files of this project are and what the agent reads of them")],
    ["global", langText("Globalne", "Global"), langText("Twoje instrukcje, umiejętności i polecenia dla każdego projektu oraz ustawienia nowych projektów", "Your instructions, skills and commands for every project, and the settings of new projects")],
  ] as const) {
    const button = textButton("", words, () => choose(part));
    button.dataset.part = part;
    button.dataset.tooltip = tip;
    button.setAttribute("aria-pressed", String(part === shown));
    group.append(button);
  }
  return group;
}

/** Resolves when the window is closed. `folder` is the folder of the session, if one is chosen; `part` is the part shown first. */
export async function openKit(folder: string | null, part: KitPart = "project"): Promise<void> {
  const dialog = el("dialog", "code-kit-dialog"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText("Pliki agenta", "Agent files")), body = el("div", "code-extras code-kit"), actions = el("div", "dialog-actions");
  const status = el("p", "code-kit-status");
  status.setAttribute("role", "status");
  title.id = "codeKitTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  const view: Window = { folder: folder ?? documentState.projectRoots[0] ?? null, dialog, body, status, draw: async () => undefined };
  view.draw = async () => {
    let state: KitState;
    try { state = await kitState(view.folder); } catch (error) { body.replaceChildren(el("p", "muted", String(error))); return; }
    const switcher = partSwitch(part, next => { part = next; void view.draw(); });
    const mine = el("section", "code-kit-mine");
    mine.append(el("h2", "", langText("Twoje instrukcje, umiejętności i polecenia", "Your instructions, skills and commands")), el("p", "muted", langText("Działają w każdym projekcie otwieranym w TypeNova. Są zapisane w TypeNova, nie w repozytoriach.", "They work in every project opened in TypeNova. They are kept in TypeNova, not in repositories.")), ...KIT_KINDS.map(kind => kindPart(view, kind, state.items.filter(item => item.kind === kind))));
    body.replaceChildren(switcher, ...(part === "project" ? [...projectPart(view, state), status] : [mine, ...defaultsPart(state), status]));
    carry.hidden = bring.hidden = part !== "global";
  };
  const carry = textButton("plain-button", langText("Eksportuj…", "Export…"), () => void carryOut(view), "save"), bring = textButton("plain-button", langText("Importuj…", "Import…"), () => void bringIn(view), "folder");
  carry.dataset.tooltip = langText("Zapisuje wszystkie pliki agenta w wybranym folderze, np. na pendrive.", "Saves all agent files in a folder you choose, such as on a pen drive.");
  bring.dataset.tooltip = langText("Wczytuje pliki agenta wyeksportowane z TypeNova na innym komputerze.", "Reads agent files exported from TypeNova on another computer.");
  actions.append(carry, bring, textButton("primary", langText("Gotowe", "Done"), () => dialog.close()));
  content.append(title, body, actions);
  dialog.append(content);
  document.body.append(dialog);
  await view.draw();
  dialog.showModal();
  // The scrolled part could take the focus first; the way the project is kept is what the window is opened for.
  (body.querySelector<HTMLElement>("input[name=codeKitMode]:checked") ?? actions.querySelector<HTMLElement>(".primary"))?.focus();
  await new Promise<void>(resolve => dialog.addEventListener("close", () => { dialog.remove(); resolve(); }, { once: true }));
}
