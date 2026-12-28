/** The window that shows what takes up the context of a session (the meter in its head, or `/context`), and sums the conversation up on request. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { agentModel, compactAt } from "./agent-model";
import { contextParts, type ContextPartName } from "./context-usage";
import { knownModels } from "./models";
import type { Session } from "./session-model";
import { toolsFor } from "./tool-specs";

const partName = (name: ContextPartName): string => ({
  rules: langText("Zasady programu", "Rules of the program"),
  skills: langText("Lista umiejętności", "List of skills"),
  instructions: langText("Instrukcje (CLAUDE.md)", "Instructions (CLAUDE.md)"),
  tools: langText("Narzędzia", "Tools"),
  conversation: langText("Rozmowa", "Conversation"),
  free: langText("Wolne miejsce", "Free room"),
  reserve: langText("Zapas na podsumowanie", "Kept for summing up"),
})[name];

const number = (count: number): string => new Intl.NumberFormat(document.documentElement.lang || "en").format(count);
const share = (count: number, size: number): string => `${size ? Math.round(count / size * 1000) / 10 : 0}%`.replace(".", langText(",", "."));

export interface ContextViewHost { running: () => boolean; compact: () => void }

export function openContextView(session: Session, host: ContextViewHost): void {
  const of = agentModel(session.model, knownModels()), limit = compactAt(of, session.contextSize);
  const parts = contextParts({ system: session.system, tools: session.system ? toolsFor(session.web, session.extras) : [], used: session.context, size: session.contextSize, compactAt: limit });
  const dialog = el("dialog", "code-context"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText("Kontekst sesji", "Context of the session"));
  const bar = el("div", "code-context-bar"), rows = el("div", "code-context-rows"), actions = el("div", "dialog-actions");
  const used = parts.filter(part => part.name !== "free" && part.name !== "reserve").reduce((sum, part) => sum + part.tokens, 0);
  title.id = "codeContextTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  bar.setAttribute("aria-hidden", "true");
  for (const part of parts) {
    if (part.tokens) { const piece = el("span", `is-${part.name}`); piece.style.flexGrow = String(part.tokens); bar.append(piece); }
    const row = el("div", "code-context-row"), swatch = el("span", `code-context-swatch is-${part.name}`);
    swatch.setAttribute("aria-hidden", "true");
    row.append(swatch, el("span", "", partName(part.name)), el("b", "", number(part.tokens)), el("small", "", share(part.tokens, session.contextSize)));
    rows.append(row);
  }
  const summary = langText(
    `Zajęte około ${number(used)} z ${number(session.contextSize)} tokenów (${share(used, session.contextSize)}). Przy ${number(limit)} agent sam podsumuje rozmowę i będzie pracował dalej.`,
    `About ${number(used)} of ${number(session.contextSize)} tokens are taken (${share(used, session.contextSize)}). At ${number(limit)} the agent sums the conversation up by itself and goes on.`,
  );
  const close = (): void => { dialog.close(); dialog.remove(); };
  const compact = textButton("", langText("Podsumuj teraz", "Sum up now"), () => { close(); host.compact(); });
  compact.disabled = host.running() || !session.messages.length;
  const closeButton = textButton("primary", langText("Zamknij", "Close"), close);
  actions.append(compact, closeButton);
  content.append(title, el("p", "code-context-summary", summary), bar, rows, el("p", "code-context-note", langText(
    "Suma pochodzi z ostatniej odpowiedzi modelu. Części zasad i narzędzi są szacunkiem (około 3,5 znaku na token), rozmowa to reszta.",
    "The total comes from the last answer of the model. The parts of the rules and the tools are estimated (about 3.5 characters a token), the conversation is the rest.",
  )), actions);
  dialog.append(content);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  closeButton.focus();
}
