/** The window "My team": the person's teams of agents, each member with its role, instructions, model, effort, context, parameters and access, and the flow of the work. Every change is kept at once, and "Cancel" puts the teams back as they were when the window opened. */
import { newId } from "../app/data-store";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, iconButton, textButton } from "../ui/element";
import { ICONS } from "../ui/icons";
import { menuButton, type MenuItem } from "../ui/menu-button";
import { agentModel, contextSizes, CONTEXT_SIZES, EFFORTS, type Effort } from "./agent-model";
import { effortName, modelItems, tokens } from "./composer";
import { knownModels } from "./models";
import { openSampling, samplingTaken, samplingWords } from "./sampling-dialog";
import { deleteTeam, onTeamsChanged, restoreTeams, saveTeam, teams } from "./team-store";
import { ACCESSES, MAX_MEMBERS, MAX_ROUNDS, MAX_STEPS, newMember, newTeam, teamFromTemplate, teamProblems, TEMPLATES, templateTitle, type Access, type Member, type Problem, type Team } from "./team-model";

const language = (): "pl" | "en" => (document.documentElement.lang === "en" ? "en" : "pl");

/** The open window draws itself again when the teams change (also from another place), after the focus has moved on from the field that was changed. */
let redraw: (() => void) | null = null;
onTeamsChanged(() => window.setTimeout(() => redraw?.(), 0));

export const accessName = (access: Access): string => ({ read: langText("Tylko czyta i szuka", "Only reads and searches"), change: langText("Czyta i zmienia pliki", "Reads and changes files"), all: langText("Wszystko, także polecenia", "Everything, commands too") })[access];

export const problemText = (problem: Problem): string => ({
  "no-name": langText("Nadaj zespołowi nazwę.", "Give the team a name."),
  "no-members": langText("Dodaj przynajmniej jednego członka.", "Add at least one member."),
  "no-steps": langText("Dodaj przynajmniej jeden krok przepływu.", "Add at least one step of the flow."),
  "unknown-member": langText("Każdy krok potrzebuje członka zespołu.", "Every step needs a member of the team."),
  "back-ahead": langText("Krok sprawdzający może odesłać pracę tylko do wcześniejszego kroku.", "A checking step can send the work back only to an earlier step."),
  "no-lead": langText("Wybierz kierownika zespołu.", "Choose the lead of the team."),
  "lead-alone": langText("Kierownik potrzebuje przynajmniej jednego członka, któremu przekaże pracę.", "The lead needs at least one member to hand work to."),
})[problem];

let fieldCount = 0;
function field(label: string, control: HTMLElement, wide = false): HTMLElement {
  const box = el("div", `team-field${wide ? " is-wide" : ""}`), caption = el("label", "", label);
  control.id ||= `teamField${++fieldCount}`;
  caption.htmlFor = control.id;
  box.append(caption, control);
  return box;
}

function textField(value: string, save: (value: string) => void, many = false): HTMLInputElement | HTMLTextAreaElement {
  const input = many ? el("textarea") : el("input");
  input.value = value;
  input.spellcheck = many;
  if (input instanceof HTMLTextAreaElement) input.rows = 3;
  input.addEventListener("change", () => save(input.value.trim()));
  return input;
}

function selectField<T extends string>(options: readonly { value: T; label: string }[], value: T, save: (value: T) => void): HTMLSelectElement {
  const select = el("select");
  for (const option of options) { const item = el("option", "", option.label); item.value = option.value; select.append(item); }
  select.value = value;
  select.addEventListener("change", () => save(select.value as T));
  return select;
}

/** The model of a member: the default of the session, or one of its own, chosen in the menu of models. */
function modelField(member: Member, save: () => void): HTMLElement {
  const button = el("button", "plain-button team-model"), words = el("span", "", member.model ? agentModel(member.model, knownModels()).label : langText("Domyślny model członków (z sesji)", "The default model of the members (from the session)"));
  button.type = "button";
  button.append(words);
  button.insertAdjacentHTML("beforeend", ICONS.chevronDown);
  const items = (): (MenuItem | null)[] => [
    { label: langText("Domyślny model członków (z sesji)", "The default model of the members (from the session)"), checked: !member.model, run: () => { Object.assign(member, { model: "", effort: "", contextSize: 0, sampling: {} }); save(); } },
    null,
    ...modelItems(member.model, item => { Object.assign(member, { model: item.id, effort: "", contextSize: 0, sampling: {} }); save(); }),
  ];
  return menuButton(button, langText(`Model: ${member.name}`, `Model: ${member.name}`), items);
}

function memberCard(team: Team, member: Member, save: () => void): HTMLElement {
  const card = el("section", "team-member"), head = el("div", "team-member-head"), grid = el("div", "team-member-fields");
  const of = member.model ? agentModel(member.model, knownModels()) : null, same = langText("Jak w sesji", "As in the session");
  const remove = iconButton("trash", langText(`Usuń członka: ${member.name}`, `Remove the member: ${member.name}`), () => {
    team.members = team.members.filter(item => item !== member);
    team.steps = team.steps.filter(step => step.member !== member.id);
    if (team.lead === member.id) team.lead = "";
    save();
  });
  head.append(el("b", "", member.name || langText("Bez nazwy", "Without a name")), el("small", "", accessName(member.access)), remove);
  const efforts = (of?.efforts ?? EFFORTS).map(effort => ({ value: effort as Effort | "", label: effortName(effort) }));
  const sizes = (of ? contextSizes(of) : CONTEXT_SIZES).map(size => ({ value: String(size), label: `${tokens(size)} ${langText("tokenów", "tokens")}` }));
  grid.append(
    field(langText("Nazwa", "Name"), textField(member.name, value => { member.name = value; save(); })),
    field(langText("Rola", "Role"), textField(member.role, value => { member.role = value; save(); })),
    field(langText("Instrukcje", "Instructions"), textField(member.instructions, value => { member.instructions = value; save(); }, true), true),
    field(langText("Model", "Model"), modelField(member, save)),
    field(langText("Uprawnienia", "Permissions"), selectField(ACCESSES.map(access => ({ value: access, label: accessName(access) })), member.access, value => { member.access = value; save(); })),
    field(langText("Wysiłek", "Effort"), selectField([{ value: "" as Effort | "", label: same }, ...efforts], member.effort, value => { member.effort = value; save(); })),
    field(langText("Kontekst", "Context"), selectField([{ value: "0", label: same }, ...sizes], String(member.contextSize), value => { member.contextSize = Number(value); save(); })),
  );
  if (of && samplingTaken(of).length) {
    const button = textButton("plain-button", samplingWords(member.sampling), () => openSampling(of, member.sampling, next => { member.sampling = next; save(); }), "settings");
    button.dataset.tooltip = langText("Temperatura, top P i kary: jak model tego członka dobiera słowa", "Temperature, top P and the penalties: how the model of this member chooses its words");
    grid.append(field(langText("Parametry", "Parameters"), button));
  }
  card.append(head, grid);
  return card;
}

function kindSwitch(team: Team, save: () => void): HTMLElement {
  const box = el("div", "team-kinds");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", langText("Rodzaj przepływu", "Kind of flow"));
  const kinds = [
    { kind: "steps" as const, label: langText("Po kolei", "One after another"), about: langText("Członkowie pracują po kolei, każdy dostaje to, co napisali poprzedni. Krok sprawdzający może odesłać pracę.", "The members work one after another, each gets what the ones before wrote. A checking step may send the work back.") },
    { kind: "lead" as const, label: langText("Kierownik", "A lead"), about: langText("Kierownik dzieli pracę i przekazuje ją pozostałym, także kilku naraz.", "The lead divides the work and hands it to the others, also to several at once.") },
  ];
  for (const item of kinds) {
    const button = textButton("", item.label, () => { if (team.kind === item.kind) return; team.kind = item.kind; if (item.kind === "lead" && !team.lead) team.lead = team.members[0]?.id ?? ""; save(); });
    button.setAttribute("aria-pressed", String(team.kind === item.kind));
    button.dataset.tooltip = item.about;
    box.append(button);
  }
  return box;
}

function stepRows(team: Team, save: () => void): HTMLElement {
  const list = el("ol", "team-steps"), none = langText("Nie sprawdza", "Does not check");
  team.steps.forEach((step, index) => {
    const row = el("li", "team-step"), number = el("span", "team-step-number", String(index + 1));
    const members = team.members.map(member => ({ value: member.id, label: member.name || langText("Bez nazwy", "Without a name") }));
    const backs = [{ value: "", label: none }, ...team.steps.slice(0, index).map((earlier, at) => ({ value: earlier.id, label: langText(`Sprawdza, może odesłać do kroku ${at + 1}`, `Checks, may send back to step ${at + 1}`) }))];
    const move = (by: number): void => { const [taken] = team.steps.splice(index, 1); team.steps.splice(index + by, 0, taken); for (const item of team.steps) if (item.back && team.steps.findIndex(other => other.id === item.back) >= team.steps.indexOf(item)) item.back = null; save(); };
    const up = iconButton("arrowUp", langText(`Przesuń krok ${index + 1} wyżej`, `Move step ${index + 1} up`), () => move(-1)), down = iconButton("arrowDown", langText(`Przesuń krok ${index + 1} niżej`, `Move step ${index + 1} down`), () => move(1));
    up.disabled = index === 0;
    down.disabled = index === team.steps.length - 1;
    row.append(number,
      field(langText("Kto", "Who"), selectField(members, step.member, value => { step.member = value; save(); })),
      field(langText("Co robi", "What it does"), textField(step.task, value => { step.task = value; save(); }), true),
      field(langText("Sprawdzanie", "Checking"), selectField(backs, step.back ?? "", value => { step.back = value || null; save(); })),
      up, down, iconButton("trash", langText(`Usuń krok ${index + 1}`, `Remove step ${index + 1}`), () => { team.steps.splice(index, 1); for (const item of team.steps) if (item.back === step.id) item.back = null; save(); }));
    list.append(row);
  });
  return list;
}

function flowPart(team: Team, save: () => void): HTMLElement {
  const part = el("section", "team-part");
  part.append(el("h3", "", langText("Przepływ", "Flow")), kindSwitch(team, save));
  if (team.kind === "lead") {
    const members = team.members.map(member => ({ value: member.id, label: member.name || langText("Bez nazwy", "Without a name") }));
    part.append(field(langText("Kierownik", "Lead"), selectField([{ value: "", label: langText("Wybierz", "Choose") }, ...members], team.lead, value => { team.lead = value; save(); })));
    return part;
  }
  const add = textButton("plain-button", langText("Dodaj krok", "Add a step"), () => { team.steps.push({ id: newId(), member: team.members[0]?.id ?? "", task: "", back: null }); save(); }, "plus");
  add.disabled = team.steps.length >= MAX_STEPS || !team.members.length;
  const rounds = el("input");
  rounds.type = "number";
  rounds.min = "0";
  rounds.max = String(MAX_ROUNDS);
  rounds.value = String(team.rounds);
  rounds.addEventListener("change", () => { team.rounds = Math.max(0, Math.min(MAX_ROUNDS, Math.floor(Number(rounds.value) || 0))); save(); });
  part.append(stepRows(team, save), add, field(langText(`Ile razy można odesłać pracę (0 – ${MAX_ROUNDS})`, `How many times the work may be sent back (0 – ${MAX_ROUNDS})`), rounds));
  return part;
}

function editor(team: Team, save: () => void, remove: () => void): HTMLElement {
  const box = el("div", "team-edit"), members = el("section", "team-part"), problems = teamProblems(team);
  const add = textButton("plain-button", langText("Dodaj członka", "Add a member"), () => { team.members.push(newMember(newId(), langText(`Członek ${team.members.length + 1}`, `Member ${team.members.length + 1}`))); save(); }, "plus");
  add.disabled = team.members.length >= MAX_MEMBERS;
  members.append(el("h3", "", langText("Członkowie", "Members")), ...team.members.map(member => memberCard(team, member, save)), add);
  const state = el("div", problems.length ? "team-problems" : "team-ready");
  state.setAttribute("role", "status");
  if (problems.length) state.append(...problems.map(problem => el("p", "", problemText(problem))));
  else state.append(el("p", "", langText("Zespół jest gotowy do pracy. Wybierz go na stronie Kod w trybie Mój zespół.", "The team is ready to work. Choose it on the Code page in the My team mode.")));
  box.append(field(langText("Nazwa zespołu", "Name of the team"), textField(team.name, value => { team.name = value; save(); })), state, members, flowPart(team, save),
    textButton("plain-button team-delete", langText("Usuń zespół…", "Delete the team…"), remove, "trash"));
  return box;
}

/** Opens the window, with `chosen` (or the first team) in view. `closed` gets the team that was in view when it closed. */
export function openTeams(chosen: string | null = null, closed?: (current: string | null) => void): void {
  const dialog = el("dialog", "team-dialog"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText("Mój zespół", "My team"));
  const layout = el("div", "team-layout"), list = el("nav", "team-list"), place = el("div", "team-place"), actions = el("div", "dialog-actions");
  title.id = "teamDialogTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  let current: string | null = chosen ?? teams()[0]?.id ?? null;
  const keep = (team: Team): void => { current = team.id; saveTeam(team); };
  const remove = async (team: Team): Promise<void> => {
    if (!await appConfirm(langText(`Usunąć zespół „${team.name}”? Sesje, które już z nim pracują, zostają.`, `Delete the team “${team.name}”? Sessions that work with it already stay.`), { confirmLabel: langText("Usuń", "Delete"), primaryAction: "cancel" })) return;
    deleteTeam(team.id);
    current = teams()[0]?.id ?? null;
  };
  const newItems = (): MenuItem[] => [
    { label: langText("Pusty zespół", "An empty team"), run: () => keep(newTeam(newId(), langText(`Zespół ${teams().length + 1}`, `Team ${teams().length + 1}`), Date.now())) },
    ...TEMPLATES.map(name => ({ label: langText(`Z szablonu: ${templateTitle(name, "pl")}`, `From a template: ${templateTitle(name, "en")}`), run: () => keep(teamFromTemplate(name, language(), newId, Date.now())) })),
  ];
  const draw = (): void => {
    const all = teams(), team = all.find(item => item.id === current) ?? all[0] ?? null, scroll = place.scrollTop;
    current = team?.id ?? null;
    const adding = el("button", "plain-button team-new");
    adding.type = "button";
    adding.innerHTML = ICONS.plus;
    adding.append(el("span", "", langText("Nowy zespół", "New team")));
    list.setAttribute("aria-label", langText("Zespoły", "Teams"));
    list.replaceChildren(menuButton(adding, langText("Nowy zespół", "New team"), newItems), ...all.map(item => {
      const row = textButton("side-row", item.name || langText("Bez nazwy", "Without a name"), () => { current = item.id; draw(); });
      if (item.id === current) row.setAttribute("aria-current", "true");
      row.append(el("small", "side-count", String(item.members.length)));
      return row;
    }));
    if (!team) { place.replaceChildren(el("p", "muted team-empty", langText("Nie masz jeszcze zespołu. Utwórz pusty albo zacznij od szablonu.", "You have no team yet. Make an empty one or begin with a template."))); return; }
    const copy: Team = structuredClone(team);
    // The editor is drawn anew after every change: the control that had the focus gets it back.
    const controls = (): HTMLElement[] => [...place.querySelectorAll<HTMLElement>("input, select, textarea, button")];
    const focused = controls().indexOf(document.activeElement as HTMLElement);
    place.replaceChildren(editor(copy, () => keep(copy), () => void remove(team)));
    place.scrollTop = scroll;
    if (focused >= 0) controls()[focused]?.focus({ preventScroll: true });
  };
  const done = textButton("primary", langText("Gotowe", "Done"), () => dialog.close());
  // "Cancel" and Esc put back the teams of the opening, after asking when something was changed.
  const before = structuredClone(teams());
  let asking = false;
  const cancel = async (): Promise<void> => {
    if (asking) return;
    if (JSON.stringify(teams()) !== JSON.stringify(before)) {
      asking = true;
      const discard = await appConfirm(langText("Odrzucić zmiany w zespołach?", "Discard the changes of the teams?"), { confirmLabel: langText("Odrzuć", "Discard"), primaryAction: "cancel" });
      asking = false;
      if (!discard) return;
      restoreTeams(before);
      current = before.find(team => team.id === current)?.id ?? before.find(team => team.id === chosen)?.id ?? null;
    }
    dialog.close();
  };
  dialog.addEventListener("cancel", event => { event.preventDefault(); void cancel(); });
  actions.append(textButton("", langText("Anuluj", "Cancel"), () => void cancel()), done);
  layout.append(list, place);
  content.append(title, el("p", "muted", langText(
    "Zespół to kilku agentów z własnymi rolami, instrukcjami i modelami, także lokalnymi. Każdy członek pyta o zgodę tak samo jak agent główny. Zespoły są Twoje, nie projektu.",
    "A team is a few agents with their own roles, instructions and models, local ones too. Every member asks for permission like the main agent. Teams are yours, not the project's.",
  )), layout, actions);
  dialog.append(content);
  redraw = draw;
  dialog.addEventListener("close", () => { redraw = null; dialog.remove(); closed?.(current); });
  document.body.append(dialog);
  draw();
  dialog.showModal();
  done.focus();
}
