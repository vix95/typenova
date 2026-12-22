/** A task of a note that comes back (`- [ ] Water the plants @2026-12-24 +1w`): when its box is ticked in an editor, the next turn is written above it, in the same step of the undo. */
import { EditorState, type Extension } from "@codemirror/state";
import { dayOf } from "./board-model";
import { nextTurn } from "./note-tasks-model";

export const repeatedTasks: Extension = EditorState.transactionFilter.of(transaction => {
  if (!transaction.docChanged || !transaction.isUserEvent("input")) return transaction;
  const before = transaction.startState.doc;
  let small = true, at = -1, changes = 0;
  transaction.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => { changes++; at = from; if (to - from > 3 || inserted.length > 3 || !/x/i.test(inserted.toString())) small = false; });
  if (!small || changes !== 1) return transaction;
  const old = before.lineAt(at);
  // The line as it will be; the document itself is made only when it matters.
  if (!old.text.includes("+") || !old.text.includes("@")) return transaction;
  const line = transaction.newDoc.lineAt(transaction.changes.mapPos(old.from, -1)), next = nextTurn(old.text, line.text, dayOf(Date.now()));
  return next === null ? transaction : [transaction, { changes: { from: line.from, insert: `${next}\n` }, sequential: true }];
});
