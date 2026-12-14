/** Beside the conversation: the steps the agent has set itself, and the files it has changed, each with the whole difference since the session began and a way to undo it. */
import { showFileTab } from "../documents/file-navigation";
import { basename } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { showToast } from "../ui/toast";
import { restoreFile, textNow } from "./agent-backend";
import { changed, isRunning } from "./agent-run";
import { diffCount, diffTable } from "./answer-view";
import { countRows, diffRows, shortPath, type DiffRow, type Session } from "./session-model";
import type { Todo } from "./tool-specs";

const MAX_ROWS = 1500;

function todoList(todos: readonly Todo[]): HTMLElement {
  const section = el("section", "code-side-part"), list = el("ol", "code-todos");
  section.append(el("h2", "", `${langText("Kroki", "Steps")} ${todos.filter(todo => todo.state === "done").length}/${todos.length}`));
  for (const todo of todos) {
    const row = el("li", `is-${todo.state}`), state = { open: langText("do zrobienia", "to do"), now: langText("teraz", "now"), done: langText("zrobione", "done") }[todo.state];
    row.innerHTML = todo.state === "done" ? ICONS.check : todo.state === "now" ? ICONS.arrowRight : ICONS.blank;
    row.append(el("span", "", todo.text), el("span", "sr-only", ` (${state})`));
    list.append(row);
  }
  section.append(list);
  return section;
}

export interface ChangesView { element: HTMLElement; show: (session: Session | null) => void; count: () => number }

export function createChanges(onCount: () => void): ChangesView {
  const element = el("aside", "code-side");
  let session: Session | null = null, asked = 0, differing = 0;
  const opened = new Set<string>();

  async function undo(now: Session, path: string): Promise<void> {
    const before = now.changes[path]?.before ?? null, name = shortPath(now.folder, path);
    if (isRunning(now.id)) { showToast(langText("Poczekaj, aż agent skończy, albo go zatrzymaj.", "Wait until the agent has finished, or stop it.")); return; }
    const sure = await appConfirm(before === null
      ? langText(`Usunąć plik „${name}”? Utworzył go agent w tej sesji.`, `Delete the file “${name}”? The agent made it in this session.`)
      : langText(`Przywrócić „${name}” do stanu sprzed tej sesji? Późniejsze zmiany w tym pliku przepadną, także Twoje.`, `Put “${name}” back to what it was before this session? Later changes of this file are lost, yours too.`),
    { confirmLabel: before === null ? langText("Usuń plik", "Delete the file") : langText("Przywróć", "Put back"), primaryAction: "cancel" });
    if (!sure) return;
    try { await restoreFile(now.folder, path, before); } catch (error) { showToast(`${langText("Nie udało się przywrócić pliku", "The file could not be put back")}: ${String(error)}`); return; }
    delete now.changes[path];
    for (const key of Object.keys(now.seen)) if (path.replace(/\\/g, "/").toLowerCase() === key) delete now.seen[key];
    changed(now);
    showToast(langText(`Przywrócono „${name}”.`, `“${name}” was put back.`));
  }

  function fileRow(now: Session, path: string, rows: readonly DiffRow[]): HTMLElement {
    const box = el("div", "code-file"), head = el("div", "code-file-head"), open = el("button", "code-file-name"), name = shortPath(now.folder, path), { added, removed } = countRows(rows), body = el("div", "code-file-body");
    open.type = "button";
    open.dataset.tooltip = name;
    open.append(el("b", "", basename(name)), el("small", "", name.split("/").slice(0, -1).join("/")));
    open.setAttribute("aria-expanded", String(opened.has(path)));
    const draw = (): void => { body.hidden = !opened.has(path); if (opened.has(path) && !body.childElementCount) body.append(diffTable(rows.slice(0, MAX_ROWS), rows.length > MAX_ROWS)); open.setAttribute("aria-expanded", String(opened.has(path))); };
    open.addEventListener("click", () => { if (opened.has(path)) opened.delete(path); else opened.add(path); draw(); });
    draw();
    head.append(open, diffCount(added, removed),
      iconButton("arrowRight", langText(`Otwórz ${name} w edytorze`, `Open ${name} in the editor`), () => { void showFileTab(path).then(result => { if (result !== "shown") showToast(langText("Nie można otworzyć pliku. Dodaj folder sesji do projektu.", "The file could not be opened. Add the folder of the session to the project.")); }); }),
      iconButton("revert", langText(`Cofnij zmiany w ${name}`, `Undo the changes of ${name}`), () => void undo(now, path)));
    box.append(head, body);
    return box;
  }

  async function draw(): Promise<void> {
    const now = session, mine = ++asked;
    element.setAttribute("aria-label", langText("Kroki i zmienione pliki", "Steps and changed files"));
    if (!now) { differing = 0; element.replaceChildren(); onCount(); return; }
    const files = await Promise.all(Object.entries(now.changes).map(async ([path, file]) => ({ path, rows: diffRows(file.before, await textNow(now.folder, path).catch(() => null), 3) })));
    if (mine !== asked || session !== now) return;
    const different = files.filter(file => file.rows.length).sort((a, b) => a.path.localeCompare(b.path)), section = el("section", "code-side-part"), top = element.scrollTop;
    differing = different.length;
    section.append(el("h2", "", langText("Zmienione pliki", "Changed files")));
    if (different.length) section.append(...different.map(file => fileRow(now, file.path, file.rows)));
    else section.append(el("p", "muted", langText("Agent nie zmienił jeszcze żadnego pliku.", "The agent has not changed any file yet.")));
    if (different.length > 1) section.append(textButton("quiet-button", opened.size ? langText("Zwiń wszystkie", "Collapse all") : langText("Rozwiń wszystkie", "Expand all"), () => { if (opened.size) opened.clear(); else for (const file of different) opened.add(file.path); void draw(); }));
    element.replaceChildren(...(now.todos.length ? [todoList(now.todos)] : []), section);
    element.scrollTop = top;
    onCount();
  }

  return { element, count: () => differing, show(next) { if (session !== next) opened.clear(); session = next; void draw(); } };
}
