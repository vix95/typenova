/** "Tags and properties": the tags of the notes of the open projects and the properties of their front matter on the left, the notes that have all of the chosen ones on the right. A tag can get another name everywhere at once, with one Undo. */
import { $ } from "../app/dom";
import { displayPath } from "../ai/project-reader";
import { documentState } from "../documents/document-state";
import { editFiles, projectTexts, tellEdited, type ProjectText } from "../documents/edit-many";
import { showFileTab } from "../documents/file-navigation";
import { basename } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { askForName } from "../ui/name-dialog";
import { showToast } from "../ui/toast";
import { cleanTag, factKey, factsOf, isTagName, listFacts, notesWith, renameTag, tagKey, type Fact, type NoteFacts } from "./tags-model";

const MAX_NOTES = 500, MAX_FACTS = 1500;

class TagsWindow {
  private readonly dialog = el("dialog", "broken-links-dialog tags-dialog");
  private readonly filter = el("input", "tags-filter");
  private readonly list = el("div", "tags-list");
  private readonly notesBox = el("div", "tags-notes");
  private readonly heading = el("p", "tags-heading");
  private readonly rename = textButton("plain-button", langText("Zmień nazwę tagu…", "Rename the tag…"), () => void this.renameChosen(), "edit");
  private readonly chosen = new Set<string>();
  private texts: ProjectText[] = [];
  private notes: NoteFacts[] = [];
  private facts: Fact[] = [];

  constructor(tag: string) {
    const content = el("div", "dialog-content"), head = el("div", "broken-links-head"), title = el("div", "dialog-title", langText("Tagi i właściwości", "Tags and properties")), columns = el("div", "tags-columns"), left = el("div", "tags-side"), right = el("div", "tags-main"), rightHead = el("div", "tags-main-head");
    title.id = "tagsTitle";
    this.dialog.setAttribute("aria-labelledby", title.id);
    if (tag) this.chosen.add(`#${tagKey(cleanTag(tag))}`);
    this.filter.type = "search"; this.filter.placeholder = langText("Szukaj tagu lub właściwości", "Find a tag or a property"); this.filter.setAttribute("aria-label", this.filter.placeholder);
    this.filter.addEventListener("input", () => this.drawFacts());
    this.heading.setAttribute("role", "status");
    this.list.setAttribute("role", "group"); this.list.setAttribute("aria-label", langText("Tagi i właściwości", "Tags and properties"));
    head.append(title, iconButton("close", langText("Zamknij", "Close"), () => this.dialog.close()));
    rightHead.append(this.heading, this.rename);
    left.append(this.filter, this.list); right.append(rightHead, this.notesBox);
    columns.append(left, right); content.append(head, columns); this.dialog.append(content);
    this.dialog.addEventListener("close", () => this.dialog.remove());
    document.body.append(this.dialog);
    this.dialog.showModal();
    this.filter.focus();
    this.heading.textContent = langText("Czytam notatki…", "Reading the notes…");
    this.rename.hidden = true;
    void this.read();
  }

  private async read(): Promise<void> {
    this.texts = await projectTexts();
    if (!this.dialog.isConnected) return;
    this.notes = this.texts.map(factsOf).filter(note => note.tags.length || note.properties.length);
    this.facts = listFacts(this.notes);
    const known = new Set(this.facts.map(factKey));
    for (const key of this.chosen) if (!known.has(key)) this.chosen.delete(key);
    this.draw();
  }

  private draw(): void { this.drawFacts(); this.drawNotes(); }

  private drawFacts(): void {
    const wanted = this.filter.value.trim().replace(/^#/, "").toLocaleLowerCase(), rows: HTMLElement[] = [];
    let group = "";
    for (const fact of this.facts.filter(item => `${item.name}: ${item.value}`.toLocaleLowerCase().includes(wanted)).slice(0, MAX_FACTS)) {
      const name = fact.kind === "tag" ? langText("Tagi", "Tags") : fact.name;
      if (name !== group || !rows.length) { rows.push(el("h3", "broken-link-file", name)); group = name; }
      const key = factKey(fact), row = el("button", "tags-fact");
      row.type = "button";
      row.setAttribute("aria-pressed", String(this.chosen.has(key)));
      row.append(el("span", "tags-fact-name", fact.kind === "tag" ? `#${fact.name}` : fact.value || langText("(puste)", "(empty)")), el("span", "tags-fact-count", String(fact.count)));
      row.addEventListener("click", () => { if (!this.chosen.delete(key)) this.chosen.add(key); row.setAttribute("aria-pressed", String(this.chosen.has(key))); this.drawNotes(); });
      rows.push(row);
    }
    this.list.replaceChildren(...(rows.length ? rows : [el("p", "muted", this.facts.length ? langText("Nic nie pasuje.", "Nothing fits.") : langText("W notatkach nie ma jeszcze tagów. Dodaj na początku notatki blok z wierszem „tags: praca, dom” albo napisz w tekście #praca.", "The notes have no tags yet. Begin a note with a block that has a line “tags: work, home”, or write #work in the text."))]));
  }

  private chosenTag(): string | null {
    const [key] = this.chosen;
    return this.chosen.size === 1 && key.startsWith("#") ? this.facts.find(fact => factKey(fact) === key)?.name ?? null : null;
  }

  private drawNotes(): void {
    this.rename.hidden = this.chosenTag() === null;
    if (!this.chosen.size) { this.heading.textContent = this.facts.length ? langText("Wybierz tag lub właściwość. Kilka naraz zawęża listę.", "Choose a tag or a property. Several at once narrow the list.") : ""; this.notesBox.replaceChildren(); return; }
    const found = notesWith(this.notes, [...this.chosen]).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
    this.heading.textContent = langText(`Notatki: ${found.length}`, `Notes: ${found.length}`);
    this.notesBox.replaceChildren(...found.slice(0, MAX_NOTES).map(note => {
      const row = el("button", "tags-note");
      row.type = "button";
      row.append(el("span", "tags-note-name", basename(note.path).replace(/\.[^.]+$/, "")), el("span", "tags-note-path", displayPath(note.path)));
      row.addEventListener("click", () => { this.dialog.close(); void showFileTab(note.path).then(result => { if (result !== "shown") showToast(langText("Nie można otworzyć tej notatki.", "This note could not be opened.")); }); });
      return row;
    }), ...(found.length > MAX_NOTES ? [el("p", "muted", langText(`Pokazano pierwsze ${MAX_NOTES}.`, `The first ${MAX_NOTES} are shown.`))] : []));
  }

  private async renameChosen(): Promise<void> {
    const old = this.chosenTag();
    if (!old) return;
    const typed = await askForName({
      title: langText("Zmień nazwę tagu", "Rename the tag"), label: langText(`Nowa nazwa dla #${old}`, `New name for #${old}`), initialValue: old, confirmLabel: langText("Dalej", "Next"),
      validate: name => (isTagName(cleanTag(name)) ? null : langText("Tag zaczyna się literą i ma tylko litery, cyfry, _, - i /.", "A tag begins with a letter and has only letters, digits, _, - and /.")),
    });
    const name = typed ? cleanTag(typed) : "";
    if (!name || name === old) return;
    const plan = this.texts.map(file => ({ ...file, edits: renameTag(file.text, old, name) })).filter(file => file.edits.length), places = plan.reduce((sum, file) => sum + file.edits.length, 0);
    const joined = tagKey(name) !== tagKey(old) && this.facts.some(fact => fact.kind === "tag" && tagKey(fact.name) === tagKey(name));
    const question = langText(`Zmienić #${old} na #${name}? Miejsca: ${places}, notatki: ${plan.length}.`, `Change #${old} to #${name}? Places: ${places}, notes: ${plan.length}.`) + (joined ? langText(` Tag #${name} już istnieje, więc oba się połączą.`, ` The tag #${name} is there already, so the two become one.`) : "");
    if (!await appConfirm(question, { confirmLabel: langText("Zmień", "Rename") })) return;
    const round = await editFiles(plan);
    this.chosen.clear();
    this.chosen.add(`#${tagKey(name)}`);
    tellEdited(langText(`Zmieniono #${old} na #${name}. Notatki: ${round.undos.length}.`, `Changed #${old} to #${name}. Notes: ${round.undos.length}.`), round);
    if (this.dialog.isConnected) this.dialog.close();
  }
}

export function openTags(tag = ""): void {
  if (!documentState.projectRoots.length) { showToast(langText("Najpierw dodaj folder projektu.", "Add a project folder first.")); return; }
  if (!document.querySelector("dialog.tags-dialog")) new TagsWindow(tag);
}

export function installTags(): void {
  $("projectTags").addEventListener("click", () => openTags());
  // A tag in the properties of a note leads to the notes that have it too.
  document.addEventListener("click", event => {
    const tag = event.target instanceof Element ? event.target.closest<HTMLElement>(".front-matter button[data-tag]") : null;
    if (tag) openTags(tag.dataset.tag);
  });
}
