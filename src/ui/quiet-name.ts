/** Writes the name of a file with the ending of a note set apart, so that it can be left out of sight: "Plan" instead of "Plan.md". The text of the element stays the whole name (searching, renaming and screen readers use it). */
const NOTE_ENDING = /\.(?:md|markdown|mdown|mkd)$/i;

export function writeFileName(element: HTMLElement, name: string): void {
  const ending = NOTE_ENDING.exec(name)?.[0] ?? "";
  if (!ending || ending.length === name.length) { element.textContent = name; return; }
  const quiet = document.createElement("span");
  quiet.className = "name-ending";
  quiet.textContent = ending;
  element.replaceChildren(name.slice(0, -ending.length), quiet);
}
