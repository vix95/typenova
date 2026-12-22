/** Two texts side by side: the lines both have stand in one row, a changed stretch pairs its deleted lines with its added ones, and each stretch of changes starts a change one can go to. Pure, no DOM. */
import { ADDED, DELETED, diffKinds } from "../git-ui/line-diff.js";

export interface Side { number: number; text: string }
export interface CompareRow { left: Side | null; right: Side | null; kind: "same" | "changed" }
export interface Comparison { rows: CompareRow[]; /** The rows where a stretch of changes starts. */ changes: number[]; /** The texts were too different to be lined up: every row is a change. */ rough: boolean }

const lines = (text: string): string[] => { const all = text.split(/\r?\n/); if (all.length > 1 && all.at(-1) === "") all.pop(); return all; };

/** The deleted lines of a stretch beside its added ones; the longer side goes on alone. */
function pairs(deleted: Side[], added: Side[]): CompareRow[] {
  return Array.from({ length: Math.max(deleted.length, added.length) }, (_, index) => ({ left: deleted[index] ?? null, right: added[index] ?? null, kind: "changed" as const }));
}

export function compareTexts(leftText: string, rightText: string): Comparison {
  const left = lines(leftText), right = lines(rightText), kinds = diffKinds(left, right);
  if (!kinds) {
    const rows = pairs(left.map((text, index) => ({ number: index + 1, text })), right.map((text, index) => ({ number: index + 1, text })));
    return { rows, changes: rows.length ? [0] : [], rough: true };
  }
  const rows: CompareRow[] = [], changes: number[] = [];
  let a = 0, b = 0, deleted: Side[] = [], added: Side[] = [];
  const flush = (): void => {
    if (!deleted.length && !added.length) return;
    changes.push(rows.length);
    rows.push(...pairs(deleted, added));
    deleted = []; added = [];
  };
  for (const kind of kinds) {
    if (kind === DELETED) { deleted.push({ number: a + 1, text: left[a] }); a++; }
    else if (kind === ADDED) { added.push({ number: b + 1, text: right[b] }); b++; }
    else { flush(); rows.push({ left: { number: a + 1, text: left[a] }, right: { number: b + 1, text: right[b] }, kind: "same" }); a++; b++; }
  }
  flush();
  return { rows, changes, rough: false };
}
