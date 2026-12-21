/**
 * What the Git window shows in place of a change it does not draw: a binary file (with its sizes before and after) or a change too large to draw at
 * once (with "Show anyway" when it may be drawn). A drawn change has at most `MAX_DRAWN` lines, the rest is counted, so no change stops the window.
 */
import { langText } from "../i18n/language";
import { formatSize } from "../servers/ftp-model";
import { el, textButton } from "../ui/element";

/** More lines than this are not drawn: the rest is counted under the change. */
export const MAX_DRAWN = 5000;
/** A diff of a commit with more lines than this is drawn only when asked for. */
export const MAX_SHOWN_LINES = 3000;

const comma = (): boolean => langText("pl", "en") === "pl";
const size = (bytes: number): string => formatSize(bytes, comma());

/** A notice with the sizes of both sides, and a button that shows the change anyway when `force` is given. */
export function changeNotice(kind: "binary" | "large" | "tooLarge", sizes: { before?: number; after?: number } | null, force?: () => void): HTMLElement {
  const box = el("div", "git-change-notice");
  const title = kind === "binary" ? langText("Plik binarny: jego zmian nie da się pokazać jako tekstu.", "A binary file: its change cannot be shown as text.")
    : kind === "large" ? langText("Zmiana jest zbyt duża, by ją pokazać od razu.", "The change is too large to show at once.")
    : langText("Plik jest zbyt duży, by pokazać jego zmianę.", "The file is too large to show its change.");
  box.append(el("div", "git-change-notice-title", title));
  if (sizes) box.append(el("div", "git-hint", langText(`Przed: ${size(sizes.before ?? 0)} · po: ${size(sizes.after ?? 0)}`, `Before: ${size(sizes.before ?? 0)} · after: ${size(sizes.after ?? 0)}`)));
  if (force) box.append(textButton("git-change-force", langText("Pokaż mimo to", "Show anyway"), force));
  return box;
}

/** Draws at most `MAX_DRAWN` of the lines; `line` builds one. */
export function drawLines<T>(target: HTMLElement, lines: readonly T[], line: (item: T) => HTMLElement): void {
  const fragment = document.createDocumentFragment();
  for (const item of lines.slice(0, MAX_DRAWN)) fragment.append(line(item));
  if (lines.length > MAX_DRAWN) fragment.append(el("div", "git-hint git-change-more", langText(`… i jeszcze ${lines.length - MAX_DRAWN} wierszy, których nie pokazano.`, `… and ${lines.length - MAX_DRAWN} more lines not shown.`)));
  target.replaceChildren(fragment);
  target.scrollTop = 0;
}
