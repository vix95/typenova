/** The tasks of this program: kept in its data folder, changed only through the functions of the model. */
import { createStore, newId } from "../app/data-store";
import { addBoard, archiveClosed, emptyData, readBoardData, type Board, type BoardData, type Task } from "./board-model";

const ARCHIVE_EVERY_MS = 5 * 60_000;
const store = createStore<BoardData>("tasks", emptyData, readBoardData);

export const tasksReady = store.ready;
export const boardData = store.get;
export const onTasksChanged = store.onChange;
export const changeTasks = (change: (data: BoardData) => BoardData): void => store.set(change(store.get()));
export const taskById = (id: string): Task | undefined => store.get().tasks.find(task => task.id === id);
export const boardById = (id: string): Board | undefined => store.get().boards.find(board => board.id === id);

/** A new project with the usual four stages; they can be renamed, moved and removed. */
export function createBoard(name: string): Board {
  const stage = (title: string, closes = false) => ({ id: newId(), name: title, closes });
  const board: Board = { id: newId(), name, stages: [stage("Idea"), stage("Todo"), stage("In progress"), stage("Done", true)] };
  changeTasks(data => addBoard(data, board));
  return board;
}

/** Closed tasks go to the archive when their time comes, also while the program stays open. */
export function installTaskArchive(): void {
  const archive = (): void => changeTasks(data => archiveClosed(data, Date.now()));
  void store.ready.then(archive);
  window.setInterval(archive, ARCHIVE_EVERY_MS);
  window.addEventListener("focus", archive);
}
