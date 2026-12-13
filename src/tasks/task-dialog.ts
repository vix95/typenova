/** The window of one task: everything about it can be changed here. */
import { langText } from "../i18n/language";
import { releaseCustomSelects, themeSelect } from "../ui/custom-select";
import { el, textButton } from "../ui/element";
import { showActionToast } from "../ui/toast";
import { daysWaiting, moveTask, removeTask, updateTask, type Priority, type Task } from "./board-model";
import { boardById, changeTasks, taskById } from "./board-store";
import { closedText, dayText, waitingText } from "./task-texts";

const PRIORITIES: readonly Priority[] = [1, 2, 3];
const priorityName = (priority: Priority): string => ({ 1: langText("P1, najważniejsze", "P1, most important"), 2: langText("P2, ważne", "P2, important"), 3: langText("P3, może poczekać", "P3, can wait") })[priority];

function field(name: string, control: HTMLElement, id: string): HTMLElement[] {
  const label = el("label", "", name);
  label.htmlFor = id;
  control.id = id;
  return [label, control];
}

/** Three buttons of which one is always chosen; `value` tells which. */
function priorityChoice(start: Priority): { element: HTMLElement; value: () => Priority } {
  let chosen = start;
  const group = el("div", "choice");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", langText("Priorytet", "Priority"));
  const draw = (): void => { for (const button of group.querySelectorAll("button")) { const on = Number(button.dataset.value) === chosen; button.setAttribute("aria-checked", String(on)); button.tabIndex = on ? 0 : -1; } };
  for (const priority of PRIORITIES) {
    const button = el("button");
    button.type = "button";
    button.dataset.value = String(priority);
    button.dataset.tooltip = priorityName(priority);
    button.setAttribute("role", "radio");
    button.setAttribute("aria-label", priorityName(priority));
    button.append(el("span", "choice-text", `P${priority}`));
    button.addEventListener("click", () => { chosen = priority; draw(); });
    group.append(button);
  }
  group.addEventListener("keydown", event => {
    const step = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    chosen = PRIORITIES[(PRIORITIES.indexOf(chosen) + step + 3) % 3];
    draw();
    group.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  });
  draw();
  return { element: group, value: () => chosen };
}

/** Removes a task, with a way back for a moment. */
export function deleteTask(task: Task): void {
  changeTasks(data => removeTask(data, task.id));
  showActionToast(langText(`Usunięto zadanie „${task.title}”.`, `The task “${task.title}” was deleted.`), langText("Cofnij", "Undo"), () => changeTasks(data => (boardById(task.board) && !taskById(task.id) ? { ...data, tasks: [...data.tasks, task] } : data)));
}

export function openTask(id: string): void {
  const task = taskById(id), board = task && boardById(task.board);
  if (!task || !board) return;
  const now = Date.now(), dialog = el("dialog", "task-dialog"), form = el("form", "dialog-content");
  const title = el("input", "task-dialog-title"), note = el("textarea"), stage = el("select"), due = el("input"), tags = el("input"), priority = priorityChoice(task.priority);
  title.value = task.title;
  title.required = true;
  title.maxLength = 300;
  title.setAttribute("aria-label", langText("Nazwa zadania", "Name of the task"));
  note.value = task.note;
  note.rows = 4;
  for (const item of board.stages) { const option = el("option", "", item.name); option.value = item.id; stage.append(option); }
  stage.value = task.stage;
  due.type = "date";
  due.value = task.due ?? "";
  tags.value = task.tags.join(", ");
  tags.placeholder = langText("po przecinku", "separated by commas");
  const fields = el("div", "task-fields"), added = new Date(task.created);
  fields.append(
    ...field(langText("Opis", "Description"), note, "taskNote"), ...field(langText("Etap", "Stage"), stage, "taskStage"),
    el("span", "", langText("Priorytet", "Priority")), priority.element,
    ...field(langText("Termin", "Deadline"), due, "taskDue"), ...field(langText("Tagi", "Tags"), tags, "taskTags"),
    el("span", "", langText("Dodane", "Added")), el("span", "task-when", `${dayText(`${added.getFullYear()}-${String(added.getMonth() + 1).padStart(2, "0")}-${String(added.getDate()).padStart(2, "0")}`, true)}${task.closed ? `, ${closedText(task, now)}` : daysWaiting(task, now) ? `, ${waitingText(task, now)}` : ""}`),
  );
  const save = textButton("primary", langText("Zapisz", "Save"), () => undefined);
  save.type = "submit";
  const actions = el("div", "dialog-actions");
  actions.append(textButton("task-delete", langText("Usuń", "Delete"), () => { dialog.close(); deleteTask(task); }), textButton("", langText("Anuluj", "Cancel"), () => dialog.close()), save);
  form.append(title, fields, actions);
  dialog.append(form);
  dialog.setAttribute("aria-label", langText("Zadanie", "Task"));
  form.addEventListener("submit", event => {
    event.preventDefault();
    changeTasks(data => {
      const changed = updateTask(data, id, { title: title.value, note: note.value, priority: priority.value(), due: due.value || null, tags: tags.value.split(",") });
      return stage.value === task.stage ? changed : moveTask(changed, id, stage.value, null, Date.now());
    });
    dialog.close();
  });
  form.addEventListener("keydown", event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); } });
  dialog.addEventListener("close", () => { releaseCustomSelects(dialog); dialog.remove(); });
  document.body.append(dialog);
  themeSelect(stage);
  dialog.showModal();
  title.focus();
}
