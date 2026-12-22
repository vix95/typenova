/** "Find and replace in the project" (Ctrl+Alt+H): what would change is always shown first, by file, and a file can be left out; then the open documents are edited and the others written, with one Undo for all. */
import { $ } from "../app/dom";
import { displayPath } from "../ai/project-reader";
import { documentState } from "../documents/document-state";
import { editFiles, projectTexts, tellEdited, type ProjectText } from "../documents/edit-many";
import { showFileTab } from "../documents/file-navigation";
import { view } from "../editor/editor-view";
import { EditorView } from "@codemirror/view";
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import { showToast } from "../ui/toast";
import type { FilePlaces, Found, Place, ReplaceQuery } from "./replace-model";
import type { FromReplace, ToReplace } from "./replace.worker";

const TYPING_MS = 220, SLOW_MS = 8000, SHOWN_PLACES = 1500, SHOWN_IN_FILE = 60;

/** The worker with the texts; a pattern that takes too long ends it, and the next question starts a new one. */
class Searcher {
  private worker: Worker | null = null;
  private asked = 0;
  private stop: () => void = () => undefined;
  constructor(private readonly files: ProjectText[]) {}

  /** Null when a newer question came meanwhile. */
  find(query: ReplaceQuery): Promise<FromReplace | null> {
    this.stop();
    const id = ++this.asked;
    if (!this.worker) {
      this.worker = new Worker(new URL("./replace.worker.ts", import.meta.url), { type: "module" });
      this.worker.postMessage({ type: "files", files: this.files } satisfies ToReplace);
    }
    const worker = this.worker;
    return new Promise(resolve => {
      const slow = window.setTimeout(() => { this.end(); done({ id, problem: langText("Ten wzór szuka zbyt długo. Uprość go.", "This pattern takes too long. Make it simpler.") }); }, SLOW_MS);
      const done = (answer: FromReplace | null): void => { window.clearTimeout(slow); worker.onmessage = null; this.stop = () => undefined; resolve(answer); };
      // An unfinished search is given up with its worker: it could not hear a new question before it ends.
      this.stop = () => { this.end(); done(null); };
      worker.onmessage = (event: MessageEvent<FromReplace>) => { if (event.data.id === id) done(event.data); };
      worker.postMessage({ type: "find", id, query } satisfies ToReplace);
    });
  }
  end(): void { this.worker?.terminate(); this.worker = null; }
}

const places = (count: number): string => langText(`${count} ${count === 1 ? "miejsce" : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? "miejsca" : "miejsc"}`, `${count} ${count === 1 ? "place" : "places"}`);
const files = (count: number): string => langText(`${count} ${count === 1 ? "pliku" : "plikach"}`, `${count} ${count === 1 ? "file" : "files"}`);

async function showPlace(path: string, place: Place): Promise<void> {
  if (await showFileTab(path) !== "shown") { showToast(langText("Nie można otworzyć tego pliku.", "This file could not be opened.")); return; }
  const size = view.state.doc.length, from = Math.min(place.from, size);
  view.dispatch({ selection: { anchor: from, head: Math.min(place.to, size) }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
  view.focus();
}

function placeRow(path: string, place: Place, close: () => void): HTMLElement {
  const row = el("button", "replace-place"), text = el("span", "replace-text");
  row.type = "button";
  const visible = (value: string): string => value.replace(/\n/g, "↵");
  text.append(document.createTextNode(place.before), el("del", "", visible(place.found)), ...(place.insert ? [el("ins", "", visible(place.insert))] : []), document.createTextNode(place.after));
  row.append(el("span", "broken-link-line", String(place.line)), text);
  row.setAttribute("aria-label", langText(`Wiersz ${place.line}: ${place.found} na ${place.insert || "nic"}. Pokaż w edytorze`, `Line ${place.line}: ${place.found} to ${place.insert || "nothing"}. Show in the editor`));
  row.addEventListener("click", () => { close(); void showPlace(path, place); });
  return row;
}

interface Fields { find: HTMLInputElement; replace: HTMLInputElement; matchCase: HTMLInputElement; wholeWord: HTMLInputElement; regex: HTMLInputElement; others: HTMLInputElement }

function field(label: string, name: string): { row: HTMLElement; input: HTMLInputElement } {
  const row = el("label", "replace-field"), input = el("input");
  input.type = "text"; input.name = name; input.spellcheck = false; input.autocomplete = "off";
  row.append(el("span", "", label), input);
  return { row, input };
}

function choice(label: string, name: string): { row: HTMLElement; input: HTMLInputElement } {
  const row = el("label", "replace-choice"), input = el("input");
  input.type = "checkbox"; input.name = name;
  row.append(input, el("span", "", label));
  return { row, input };
}

class ReplaceWindow {
  private readonly dialog = el("dialog", "broken-links-dialog replace-dialog");
  private readonly list = el("div", "broken-links-body replace-list");
  private readonly summary = el("p", "replace-summary");
  private readonly fields: Fields;
  private readonly run: HTMLButtonElement;
  private readonly left = new Set<string>();
  private texts: ProjectText[] = [];
  private searcher: Searcher | null = null;
  private found: Found = { files: [], total: 0, cut: false };
  private timer = 0;
  private busy = false;

  constructor(selected: string) {
    const content = el("form", "dialog-content"), head = el("div", "broken-links-head"), title = el("div", "dialog-title", langText("Znajdź i zamień w projekcie", "Find and replace in the project"));
    title.id = "replaceTitle";
    this.dialog.setAttribute("aria-labelledby", title.id);
    head.append(title, iconButton("close", langText("Zamknij", "Close"), () => this.dialog.close()));
    const find = field(langText("Znajdź", "Find"), "find"), replace = field(langText("Zamień na", "Replace with"), "replace");
    const matchCase = choice(langText("Wielkość liter", "Match case"), "matchCase"), wholeWord = choice(langText("Całe słowa", "Whole words"), "wholeWord"), regex = choice(langText("Wyrażenie regularne", "Regular expression"), "regex"), others = choice(langText("Także inne pliki tekstowe", "Other text files too"), "others");
    this.fields = { find: find.input, replace: replace.input, matchCase: matchCase.input, wholeWord: wholeWord.input, regex: regex.input, others: others.input };
    find.input.value = selected;
    const fields = el("div", "replace-fields"), choices = el("div", "replace-choices"), actions = el("div", "dialog-actions replace-actions");
    fields.append(find.row, replace.row);
    choices.append(matchCase.row, wholeWord.row, regex.row, others.row);
    this.run = el("button", "primary"); this.run.type = "submit";
    this.summary.setAttribute("role", "status");
    actions.append(this.summary, textButton("", langText("Anuluj", "Cancel"), () => this.dialog.close()), this.run);
    content.append(head, fields, choices, this.list, actions);
    this.dialog.append(content);
    content.addEventListener("submit", event => { event.preventDefault(); void this.apply(); });
    for (const input of [find.input, replace.input]) input.addEventListener("input", () => this.searchSoon());
    for (const input of [matchCase.input, wholeWord.input, regex.input]) input.addEventListener("change", () => this.searchSoon(0));
    others.input.addEventListener("change", () => void this.read());
    this.dialog.addEventListener("cancel", event => { if (this.busy) event.preventDefault(); });
    this.dialog.addEventListener("close", () => { window.clearTimeout(this.timer); this.searcher?.end(); this.dialog.remove(); });
    document.body.append(this.dialog);
    this.dialog.showModal();
    find.input.focus(); find.input.select();
    this.draw();
    void this.read();
  }

  private async read(): Promise<void> {
    const others = this.fields.others.checked;
    this.list.setAttribute("aria-busy", "true");
    this.summary.textContent = langText("Czytam pliki…", "Reading the files…");
    const texts = await projectTexts(!others);
    if (!this.dialog.isConnected || others !== this.fields.others.checked) return;
    this.texts = texts;
    this.searcher?.end();
    this.searcher = new Searcher(texts);
    this.list.removeAttribute("aria-busy");
    await this.search();
  }

  private query(): ReplaceQuery {
    const { find, replace, matchCase, wholeWord, regex } = this.fields;
    return { find: find.value, replace: replace.value, matchCase: matchCase.checked, wholeWord: wholeWord.checked, regex: regex.checked };
  }

  private searchSoon(delay = TYPING_MS): void {
    window.clearTimeout(this.timer);
    // What is shown no longer fits what is typed: it cannot be replaced before the new list is there.
    this.run.disabled = true;
    this.timer = window.setTimeout(() => void this.search(), delay);
  }

  private async search(): Promise<void> {
    if (!this.searcher) return;
    const answer = await this.searcher.find(this.query());
    if (!answer || !this.dialog.isConnected) return;
    this.found = answer.found ?? { files: [], total: 0, cut: false };
    this.fields.find.toggleAttribute("aria-invalid", !!answer.problem);
    this.draw(answer.problem);
  }

  private chosen(): FilePlaces[] { return this.found.files.filter(file => !this.left.has(file.path)); }

  private count(problem?: string): void {
    const chosen = this.chosen(), total = chosen.reduce((sum, file) => sum + file.places.length, 0);
    this.run.disabled = !total || this.busy;
    this.run.textContent = total ? langText(`Zamień (${total})`, `Replace (${total})`) : langText("Zamień", "Replace");
    this.summary.classList.toggle("is-problem", !!problem);
    if (problem) this.summary.textContent = problem;
    else if (!this.fields.find.value) this.summary.textContent = "";
    else if (!this.found.total) this.summary.textContent = this.searcher ? langText("Nie znaleziono.", "Nothing found.") : "";
    else this.summary.textContent = `${places(total)} ${langText("w", "in")} ${files(chosen.length)}${this.found.cut ? langText(" (to pierwsza część; resztę zamień następnym razem)", " (the first part; replace the rest next time)") : ""}`;
  }

  private draw(problem?: string): void {
    this.count(problem);
    if (!this.found.total) {
      this.list.replaceChildren(el("p", "muted", this.fields.find.value ? "" : langText("Wpisz szukany tekst. Zanim cokolwiek się zmieni, zobaczysz listę wszystkich miejsc.", "Type the text to look for. You will see every place before anything changes.")));
      return;
    }
    let room = SHOWN_PLACES;
    const parts: HTMLElement[] = [];
    for (const file of this.found.files) {
      if (room <= 0) break;
      const shownPlaces = file.places.slice(0, Math.min(room, SHOWN_IN_FILE));
      room -= shownPlaces.length;
      parts.push(this.fileGroup(file, shownPlaces));
    }
    const hidden = this.found.files.length - parts.length;
    if (hidden) parts.push(el("p", "muted", langText(`Nie pokazano jeszcze ${hidden} plików; one też zostaną zmienione.`, `${hidden} more files are not shown; they will be changed too.`)));
    this.list.replaceChildren(...parts);
  }

  private fileGroup(file: FilePlaces, shownPlaces: Place[]): HTMLElement {
    const group = el("section", "replace-file"), label = el("label", "replace-file-head"), box = el("input"), name = el("span", "replace-file-name", displayPath(file.path));
    box.type = "checkbox"; box.checked = !this.left.has(file.path);
    name.dataset.tooltip = file.path;
    label.append(box, name, el("span", "replace-file-count", String(file.places.length)));
    group.classList.toggle("is-left", !box.checked);
    box.addEventListener("change", () => { if (box.checked) this.left.delete(file.path); else this.left.add(file.path); group.classList.toggle("is-left", !box.checked); this.count(); });
    group.append(label, ...shownPlaces.map(place => placeRow(file.path, place, () => this.dialog.close())));
    const more = file.places.length - shownPlaces.length;
    if (more > 0) group.append(el("p", "muted replace-more", langText(`i jeszcze ${places(more)} w tym pliku`, `and ${places(more)} more in this file`)));
    return group;
  }

  private async apply(): Promise<void> {
    if (this.busy || this.run.disabled) return;
    const chosen = this.chosen(), texts = new Map(this.texts.map(file => [file.path, file.text]));
    const plan = chosen.map(file => ({ path: file.path, text: texts.get(file.path) ?? "", edits: file.places.map(({ from, to, insert }) => ({ from, to, insert })) }));
    this.busy = true;
    this.run.disabled = true;
    const round = await editFiles(plan, done => { this.summary.textContent = langText(`Zmieniam plik ${done} z ${plan.length}…`, `Changing file ${done} of ${plan.length}…`); });
    this.busy = false;
    this.dialog.close();
    tellEdited(langText(`Zamieniono ${places(round.edits)} w ${files(round.undos.length)}.`, `Replaced ${places(round.edits)} in ${files(round.undos.length)}.`), round);
  }
}

export function openReplace(): void {
  if (!documentState.projectRoots.length) { showToast(langText("Najpierw dodaj folder projektu.", "Add a project folder first.")); return; }
  if (document.querySelector("dialog.replace-dialog")) return;
  const { from, to } = view.state.selection.main, selected = to - from <= 200 ? view.state.sliceDoc(from, to) : "";
  new ReplaceWindow(selected.includes("\n") ? "" : selected);
}

export function installReplace(): void {
  $("replaceInProject").addEventListener("click", openReplace);
  window.addEventListener("keydown", event => {
    if (!event.ctrlKey || !event.altKey || event.shiftKey || event.metaKey || event.code !== "KeyH") return;
    event.preventDefault(); event.stopPropagation();
    openReplace();
  }, true);
}
