/** The window of the log of activity: every request of the agent to a model, newest first, with its status, tokens, cost and speed. */
import { langText } from "../i18n/language";
import { el, textButton } from "../ui/element";
import { activity, clearActivity, onActivity } from "./activity";
import { sumActivity, tokensPerSecond, type Activity } from "./activity-model";
import { providerById } from "./provider-list";

const SHOWN = 200;
const number = (count: number): string => new Intl.NumberFormat(document.documentElement.lang || "en").format(count);
const dollars = (amount: number | null): string => (amount === null ? "–" : langText(`${amount.toFixed(4).replace(".", ",")} $`, `$${amount.toFixed(4)}`));
const seconds = (ms: number | null): string => (ms === null ? "–" : `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`.replace(".", langText(",", ".")));

function statusWords(item: Activity): string {
  if (item.status === "ok") return "OK";
  if (item.status === "stopped") return langText("przerwane", "stopped");
  return item.code ? `${item.code} ${item.status}` : item.status;
}

function row(item: Activity): HTMLTableRowElement {
  const tr = el("tr"), when = new Date(item.at).toLocaleTimeString(document.documentElement.lang || "en", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const speed = tokensPerSecond(item), cells = [
    when, `${providerById(item.provider).name}\n${item.endpoint}`, item.model.replace(/^[a-z]+:/, ""), statusWords(item),
    number(item.input), number(item.output), number(item.cacheRead + item.cacheWrite), dollars(item.cost), seconds(item.firstMs), speed === null ? "–" : String(speed).replace(".", langText(",", ".")), seconds(item.ms),
  ];
  tr.classList.toggle("is-failed", item.status !== "ok" && item.status !== "stopped");
  for (const cell of cells) tr.append(el("td", "", cell));
  return tr;
}

export function openActivity(): void {
  const dialog = el("dialog", "code-activity-dialog"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText("Dziennik aktywności", "Activity log"));
  const summary = el("p", "code-activity-sum"), scroller = el("div", "code-activity-scroll"), table = el("table", "code-activity"), body = el("tbody"), actions = el("div", "dialog-actions");
  title.id = "codeActivityTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  scroller.tabIndex = 0;
  scroller.setAttribute("aria-labelledby", title.id);
  const head = el("tr"), thead = el("thead");
  for (const name of [langText("Czas", "Time"), langText("Dostawca i adres", "Provider and endpoint"), "Model", "Status", langText("Wejście", "In"), langText("Wyjście", "Out"), "Cache", langText("Koszt", "Cost"), langText("Pierwszy token", "First token"), langText("Tokeny/s", "Tokens/s"), langText("Razem", "Total")]) head.append(Object.assign(el("th", "", name), { scope: "col" }));
  thead.append(head);
  table.append(thead, body);
  scroller.append(table);
  const draw = (): void => {
    const rows = activity(), sum = sumActivity(rows);
    body.replaceChildren(...rows.slice(-SHOWN).reverse().map(row));
    summary.textContent = rows.length ? langText(
      `Zapytania: ${sum.requests} (nieudane: ${sum.failed}). Tokeny: ${number(sum.input)} na wejściu, ${number(sum.output)} na wyjściu. Koszt: ${dollars(sum.cost)}${sum.unknownCost ? ", bez modeli o nieznanej cenie" : ""}.`,
      `Requests: ${sum.requests} (failed: ${sum.failed}). Tokens: ${number(sum.input)} in, ${number(sum.output)} out. Cost: ${dollars(sum.cost)}${sum.unknownCost ? ", without models of an unknown price" : ""}.`,
    ) : langText("Nie było jeszcze zapytań. Każde zapytanie agenta do modelu pojawi się tutaj.", "There were no requests yet. Every request of the agent to a model appears here.");
    clear.disabled = !rows.length;
  };
  const clear = textButton("", langText("Wyczyść", "Clear"), clearActivity, "trash");
  const close = textButton("primary", langText("Zamknij", "Close"), () => dialog.close());
  actions.append(clear, close);
  content.append(title, summary, scroller, el("p", "muted code-activity-note", langText(
    "Zapisywane są tylko liczby i nazwy modeli, nigdy treść rozmowy. Koszt to szacunek według cennika, prędkość liczona od pierwszego tokenu.",
    "Only numbers and the names of models are kept, never the conversation. The cost is estimated from the price list, the speed is counted from the first token.",
  )), actions);
  dialog.append(content);
  const stop = onActivity(draw);
  dialog.addEventListener("close", () => { stop(); dialog.remove(); });
  document.body.append(dialog);
  draw();
  dialog.showModal();
  close.focus();
}
