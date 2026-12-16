/** The panel of what the map says about the notes: the most linked sections, notes without links, links that lead nowhere and the groups of notes. */
import { $ } from "../app/dom";
import { mapInsights, type MapInsights } from "../graph/map-insights";
import { langText } from "../i18n/language";
import { graphUi, type GraphSection } from "./graph-state";
import { selectGraphSection } from "./selection";

const SHOWN = 5;
const panel = (): HTMLElement => $("brainInsightsPanel");
const button = (): HTMLButtonElement => $("brainInsightsButton") as HTMLButtonElement;
const numberText = (value: number): string => value.toLocaleString(document.documentElement.lang === "en" ? "en" : "pl");
/** A number with its noun in the right form: Polish has one form for 1, one for 2–4 (but not 12–14) and one for the rest. */
function counted(value: number, pl: [string, string, string], en: [string, string]): string {
  const tens = value % 100, ones = value % 10;
  const polish = value === 1 ? pl[0] : ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? pl[1] : pl[2];
  return `${numberText(value)} ${langText(polish, value === 1 ? en[0] : en[1])}`;
}
const NOTES: [[string, string, string], [string, string]] = [["notatka", "notatki", "notatek"], ["note", "notes"]];
/** "from 3 notes": in Polish the case after "z" is one form for 1 and another for every other number. */
const fromNotes = (value: number): string => langText(`z ${numberText(value)} ${value === 1 ? "notatki" : "notatek"}`, `from ${counted(value, NOTES[0], NOTES[1])}`);

/** The insights of the sections on the map now, worked out again only when the sections or the chosen files change. */
let cached: { sections: readonly GraphSection[]; files: Set<string> | null; insights: MapInsights } | null = null;
function currentInsights(): MapInsights {
  const { graphSections: sections, graphSelectedFiles: files } = graphUi;
  if (cached?.sections !== sections || cached.files !== files) {
    const shown = files === null ? sections : sections.filter(section => files.has(section.path));
    cached = { sections, files, insights: mapInsights(shown, SHOWN) };
  }
  return cached.insights;
}

function item(section: GraphSection, title: string, meta: string, label: string): HTMLLIElement {
  const entry = document.createElement("li");
  const choose = document.createElement("button");
  choose.type = "button"; choose.className = "brain-insights-item";
  choose.setAttribute("aria-label", label);
  const name = document.createElement("span"); name.className = "brain-insights-item-title"; name.textContent = title;
  const detail = document.createElement("span"); detail.className = "brain-insights-item-meta"; detail.textContent = meta;
  choose.append(name, detail);
  choose.addEventListener("click", () => { const now = graphUi.graphSections.find(candidate => candidate.id === section.id); if (now) selectGraphSection(now); });
  entry.append(choose);
  return entry;
}

function group(title: string, count: string, explanation: string, entries: HTMLLIElement[], empty: string, more = 0): HTMLElement {
  const block = document.createElement("section"); block.className = "brain-insights-group";
  const heading = document.createElement("h3");
  const name = document.createElement("span"); name.textContent = title;
  const total = document.createElement("span"); total.className = "brain-insights-count"; total.textContent = count;
  heading.append(name, total);
  const about = document.createElement("p"); about.className = "brain-insights-about"; about.textContent = explanation;
  block.append(heading, about);
  if (!entries.length) { const none = document.createElement("p"); none.className = "brain-insights-empty"; none.textContent = empty; block.append(none); return block; }
  const list = document.createElement("ul"); list.append(...entries); block.append(list);
  if (more > 0) { const rest = document.createElement("p"); rest.className = "brain-insights-more"; rest.textContent = langText(`i jeszcze ${numberText(more)}`, `and ${numberText(more)} more`); block.append(rest); }
  return block;
}

function groupsText(groups: readonly number[]): string {
  if (!groups.length) return langText("Żadne dwie notatki nie są połączone linkiem.", "No two notes are joined by a link.");
  if (groups.length === 1) return langText(`Połączone notatki tworzą jedną całość: ${counted(groups[0], NOTES[0], NOTES[1])}.`, `The linked notes make one whole: ${counted(groups[0], NOTES[0], NOTES[1])}.`);
  const count = counted(groups.length, ["osobna grupa", "osobne grupy", "osobnych grup"], ["separate group", "separate groups"]);
  const largest = counted(groups[0], NOTES[0], NOTES[1]), smallest = numberText(groups[groups.length - 1]);
  return langText(
    `Notatki tworzą ${count}, które nie linkują do siebie nawzajem. Największa ma ${largest}, najmniejsza ${smallest}.`,
    `The notes make ${count} that do not link to each other. The largest has ${largest}, the smallest ${smallest}.`
  );
}

function draw(): void {
  const insights = currentInsights();
  $("brainInsightsSummary").textContent = [
    counted(insights.files, NOTES[0], NOTES[1]),
    counted(insights.sections, ["sekcja", "sekcje", "sekcji"], ["section", "sections"]),
    counted(insights.links, ["link", "linki", "linków"], ["link", "links"]),
  ].join(" · ");
  const hubs = insights.hubs.map(({ section, incoming }) => item(section, section.title,
    `${section.file} · ${fromNotes(incoming)}`,
    langText(`Pokaż na mapie: ${section.title}, linki ${fromNotes(incoming)}`, `Show on the map: ${section.title}, links ${fromNotes(incoming)}`)));
  const lonely = insights.lonely.slice(0, SHOWN).map(section => item(section, section.file, section.title,
    langText(`Pokaż na mapie notatkę ${section.file}`, `Show the note ${section.file} on the map`)));
  const broken = insights.broken.slice(0, SHOWN).map(({ section, link }) => item(section, link, `${section.title} · ${section.file}`,
    langText(`Pokaż na mapie sekcję ${section.title} z linkiem ${link}`, `Show on the map the section ${section.title} with the link ${link}`)));
  const body = $("brainInsightsBody");
  body.replaceChildren(
    group(langText("Najczęściej linkowane", "Linked most"), numberText(insights.hubs.length),
      langText("Sekcje, do których linkuje najwięcej innych notatek.", "The sections most other notes link to."), hubs,
      langText("Żadna notatka nie linkuje do innej.", "No note links to another one.")),
    group(langText("Bez powiązań", "Without links"), numberText(insights.lonely.length),
      langText("Notatki, które nigdzie nie linkują i do których nic nie linkuje.", "Notes that link nowhere and that nothing links to."), lonely,
      langText("Każda notatka ma jakieś powiązanie.", "Every note has a link."), insights.lonely.length - lonely.length),
    group(langText("Zerwane linki", "Broken links"), numberText(insights.broken.length),
      langText("Linki do nagłówków i notatek, których nie ma.", "Links to headings and notes that are not there."), broken,
      langText("Każdy link prowadzi do istniejącego miejsca.", "Every link leads to a place that exists."), insights.broken.length - broken.length),
  );
  const groups = document.createElement("section"); groups.className = "brain-insights-group";
  const heading = document.createElement("h3"); heading.textContent = langText("Grupy notatek", "Groups of notes");
  const about = document.createElement("p"); about.className = "brain-insights-about"; about.textContent = groupsText(insights.groups);
  groups.append(heading, about); body.append(groups);
}

function syncButton(): void {
  const open = !panel().hidden;
  const toggle = button();
  toggle.setAttribute("aria-expanded", String(open));
  toggle.classList.toggle("is-active", open);
  const label = langText("Wnioski z mapy: najczęściej linkowane, bez powiązań, zerwane linki", "Insights from the map: linked most, without links, broken links");
  toggle.dataset.tooltip = label; toggle.setAttribute("aria-label", label);
  $("brainCloseInsightsButton").setAttribute("aria-label", langText("Zamknij wnioski", "Close the insights"));
  $("brainCloseInsightsButton").dataset.tooltip = langText("Zamknij wnioski", "Close the insights");
  panel().setAttribute("aria-label", langText("Wnioski z mapy", "Insights from the map"));
}

/** Draws the panel again when it is open (after indexing, a change of the chosen files or of the language). */
export function refreshMapInsights(): void {
  if (!panel().hidden) draw();
}

function setOpen(open: boolean, focus = true): void {
  panel().hidden = !open;
  try { localStorage.setItem("typenova.brain.insights.open", open ? "on" : "off"); } catch { /* the choice is only not remembered */ }
  syncButton();
  if (open) { draw(); if (focus) panel().focus({ preventScroll: true }); }
}

/** Wired by `initGraphInteractions`, with the rest of the bar of the map. */
export function setupInsightsPanel(): void {
  let remembered = false;
  try { remembered = localStorage.getItem("typenova.brain.insights.open") === "on"; } catch { /* closed */ }
  panel().hidden = !remembered;
  syncButton();
  button().addEventListener("click", () => setOpen(panel().hidden));
  $("brainCloseInsightsButton").addEventListener("click", () => { setOpen(false); button().focus({ preventScroll: true }); });
  panel().addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    setOpen(false); button().focus({ preventScroll: true });
    event.preventDefault(); event.stopPropagation();
  });
  document.addEventListener("typenova:language-changed", () => { syncButton(); refreshMapInsights(); });
}
