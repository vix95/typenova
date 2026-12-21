/** The change of a file as a reviewer reads it, without the page: the lines taken out and put in, three lines around them, the rest folded. */
import { ADDED, DELETED, diffKinds } from "./line-diff.js";

const CONTEXT = 3;

/** The lines of a change as a reviewer reads them: what was taken out and put in, with three lines around, and the long unchanged stretches folded. */
/** A line of the change; a "hunk" stands for `folded` unchanged lines left out (none when the texts were too different to compare). */
export type ChangeLine = { kind: "add" | "del" | "context" | "hunk"; text: string; folded?: number };

export function changeLines(before: readonly string[], after: readonly string[]): ChangeLine[] {
  const kinds = diffKinds(before, after);
  if (!kinds) return [{ kind: "hunk", text: "" }, ...after.map(text => ({ kind: "add" as const, text }))];
  const lines: Array<{ kind: "add" | "del" | "context"; text: string; near: boolean }> = [];
  let a = 0, b = 0;
  for (const kind of kinds) {
    if (kind === DELETED) lines.push({ kind: "del", text: before[a++], near: true });
    else if (kind === ADDED) lines.push({ kind: "add", text: after[b++], near: true });
    else { lines.push({ kind: "context", text: after[b], near: false }); a++; b++; }
  }
  // A line of context is kept when a change is at most three lines away.
  const changed = lines.map(line => line.kind !== "context");
  for (let index = 0; index < lines.length; index++) {
    if (!changed[index]) continue;
    for (let near = Math.max(0, index - CONTEXT); near <= Math.min(lines.length - 1, index + CONTEXT); near++) lines[near].near = true;
  }
  const out: ChangeLine[] = [];
  let folded = 0;
  for (const line of lines) {
    if (line.near) { if (folded) out.push({ kind: "hunk", text: "", folded }); folded = 0; out.push({ kind: line.kind, text: line.text }); }
    else folded++;
  }
  if (folded && out.length) out.push({ kind: "hunk", text: "", folded });
  return out;
}

