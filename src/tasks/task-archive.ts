/** The window with the archived tasks: everything that was closed stays here, can be found, brought back or deleted for good. */
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { archivedTasks, removeTask, restoreTask, type Task } from "./board-model";
import { boardById, boardData, changeTasks } from "./board-store";

const SHOWN = 200;

export function openTaskArchive(board: string | null): void {
  const dialog = el("dialog", "task-archive"), content = el("div", "dialog-content"), head = el("div", "task-archive-head"), filter = el("input"), list = el("div", "task-archive-list");
  let every = !board;
  filter.type = "search";
  filter.placeholder = langText("Szukaj w archiwum", "Find in the archive");
  filter.setAttribute("aria-label", filter.placeholder);

  const row = (task: Task): HTMLElement => {
    const line = el("div", "task-archive-row"), text = el("div"), name = boardById(task.board)?.name ?? "";
    const closed = new Date(task.closed ?? task.archived!).toLocaleDateString(document.documentElement.lang || "en", { day: "numeric", month: "long", year: "numeric" });
    text.append(el("b", "", task.title), el("small", "", [every ? name : "", `P${task.priority}`, langText(`zamknięte ${closed}`, `closed ${closed}`), ...task.tags.map(tag => `#${tag}`)].filter(Boolean).join(", ")));
    if (task.note.trim()) text.append(el("p", "", task.note.trim()));
    line.append(text,
      textButton("plain-button", langText("Przywróć", "Bring back"), () => { changeTasks(data => restoreTask(data, task.id)); draw(); }),
      iconButton("trash", langText(`Usuń na zawsze: ${task.title}`, `Delete for good: ${task.title}`), () => void remove(task)));
    return line;
  };
  const remove = async (task: Task): Promise<void> => {
    if (!await appConfirm(langText(`Usunąć na zawsze zadanie „${task.title}”?`, `Delete the task “${task.title}” for good?`), { confirmLabel: langText("Usuń", "Delete") })) return;
    changeTasks(data => removeTask(data, task.id));
    draw();
  };
  const draw = (): void => {
    const wanted = filter.value.trim().toLocaleLowerCase();
    const tasks = archivedTasks(boardData(), every ? null : board).filter(task => `${task.title} ${task.note} ${task.tags.join(" ")}`.toLocaleLowerCase().includes(wanted));
    list.replaceChildren(...tasks.slice(0, SHOWN).map(row));
    if (!tasks.length) list.append(el("p", "muted", wanted ? langText("Nic nie pasuje.", "Nothing fits.") : langText("Archiwum jest puste. Zamknięte zadania trafiają tu po trzech dniach.", "The archive is empty. Closed tasks come here after three days.")));
    else if (tasks.length > SHOWN) list.append(el("p", "muted", langText(`… i ${tasks.length - SHOWN} więcej. Zawęź wyszukiwanie.`, `… and ${tasks.length - SHOWN} more. Narrow the search.`)));
  };

  const title = el("div", "dialog-title", langText("Archiwum zadań", "Archived tasks"));
  title.id = "taskArchiveTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  head.append(filter);
  if (board && boardData().boards.length > 1) {
    const label = el("label", "check-row"), box = el("input");
    box.type = "checkbox";
    box.addEventListener("change", () => { every = box.checked; draw(); });
    label.append(box, el("span", "", langText("Wszystkie projekty", "All projects")));
    head.append(label);
  }
  const actions = el("div", "dialog-actions");
  actions.append(textButton("", langText("Zamknij", "Close"), () => dialog.close()));
  filter.addEventListener("input", draw);
  dialog.addEventListener("close", () => dialog.remove());
  content.append(title, head, list, actions);
  dialog.append(content);
  document.body.append(dialog);
  draw();
  dialog.showModal();
}
