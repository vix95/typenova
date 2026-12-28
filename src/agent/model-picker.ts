/** The window that chooses the model of a session among the models of every service that is on, with a search, as some services offer hundreds. */
import { langText } from "../i18n/language";
import { el, iconButton, textButton } from "../ui/element";
import type { AgentModel } from "./agent-model";
import { favoritesFirst, readFavorites, toggleFavorite } from "./favorite-model";
import { knownModels } from "./models";
import { CODE_PROVIDERS, providerById, type ProviderId } from "./provider-list";
import { openProviders } from "./providers-dialog";
import { openEngine } from "./engine-dialog";

const FAVORITES_KEY = "typenova.agent.favorite-models";

/** The models marked with a heart, kept on this computer. */
export const favoriteModels = (): string[] => readFavorites(localStorage.getItem(FAVORITES_KEY));
const switchFavorite = (id: string): void => localStorage.setItem(FAVORITES_KEY, JSON.stringify(toggleFavorite(favoriteModels(), id)));

const tokens = (count: number): string => (count >= 1_000_000 ? `${Math.round(count / 100_000) / 10}M` : `${Math.round(count / 1000)}k`);

/** What a row says under the name: the size and the price, where they are known. */
export function modelFacts(model: AgentModel): string {
  const where = providerById(model.provider ?? "anthropic").where === "local" ? langText("lokalny", "local") : "";
  const price = model.price ? langText(`${model.price.input} $ / ${model.price.output} $ za 1 mln`, `$${model.price.input} / $${model.price.output} for 1M`) : "";
  return [langText(`kontekst ${tokens(model.context)}`, `context ${tokens(model.context)}`), price, where].filter(Boolean).join(" · ");
}

export function openModelPicker(current: string, choose: (model: AgentModel) => void): void {
  const dialog = el("dialog", "code-models-dialog"), content = el("div", "dialog-content"), title = el("div", "dialog-title", langText("Model sesji", "Model of the session"));
  const search = el("input"), list = el("div", "code-models"), actions = el("div", "dialog-actions");
  title.id = "codeModelsTitle";
  dialog.setAttribute("aria-labelledby", title.id);
  search.type = "search";
  search.placeholder = langText("Szukaj modelu", "Search for a model");
  search.setAttribute("aria-label", search.placeholder);
  search.spellcheck = false;
  const row = (model: AgentModel, favorite: boolean): HTMLElement => {
    const item = el("div", "code-model-item"), pick = el("button", "code-model-row");
    pick.type = "button";
    pick.setAttribute("aria-pressed", String(model.id === current));
    pick.append(el("b", "", model.label), el("small", "", modelFacts(model)));
    pick.addEventListener("click", () => { dialog.close(); choose(model); });
    const name = favorite ? langText(`Usuń z ulubionych: ${model.label}`, `Remove from favourites: ${model.label}`) : langText(`Dodaj do ulubionych, zawsze na górze: ${model.label}`, `Add to favourites, always on top: ${model.label}`);
    const heart = iconButton(favorite ? "heartFilled" : "heart", name, () => {
      const shown = heart.closest(".code-model-group")?.getAttribute("data-group");
      switchFavorite(model.id);
      draw();
      // The focus stays on the heart of the same model, in the group where it was clicked when it is still there.
      const hearts = [...list.querySelectorAll<HTMLElement>(`.code-model-heart[data-model="${CSS.escape(model.id)}"]`)];
      (hearts.find(other => other.closest(".code-model-group")?.getAttribute("data-group") === shown) ?? hearts[0])?.focus();
    }, "icon-button code-model-heart");
    heart.dataset.model = model.id;
    heart.setAttribute("aria-pressed", String(favorite));
    item.append(pick, heart);
    return item;
  };
  const draw = (): void => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean), all = knownModels(), favorites = favoriteModels();
    const fits = (model: AgentModel): boolean => words.every(word => `${model.label} ${model.id}`.toLowerCase().includes(word));
    const marked = favoritesFirst(all.filter(fits), favorites).filter(model => favorites.includes(model.id));
    const groups = [
      ...(marked.length ? [{ key: "favorites", name: langText("Ulubione", "Favourites"), models: marked }] : []),
      ...CODE_PROVIDERS.map(provider => ({ key: provider.id, name: providerById(provider.id as ProviderId).name, models: all.filter(model => (model.provider ?? "anthropic") === provider.id && fits(model)) })).filter(group => group.models.length),
    ];
    list.replaceChildren(...groups.map(group => {
      const box = el("div", "code-model-group");
      box.dataset.group = group.key;
      box.append(el("h3", "", group.name), ...group.models.map(model => row(model, favorites.includes(model.id))));
      return box;
    }));
    if (!groups.length) list.append(el("p", "muted", all.length ? langText("Żaden model nie pasuje.", "No model fits.") : langText("Żadna usługa nie jest gotowa. Włącz dostawcę i dodaj jego klucz.", "No service is ready. Turn a provider on and add its key.")));
  };
  search.addEventListener("input", draw);
  const providers = textButton("", langText("Dostawcy modeli…", "Model providers…"), () => { dialog.close(); openProviders(); }, "settings");
  const local = textButton("", langText("Modele lokalne…", "Local models…"), () => { dialog.close(); openEngine(); }, "arrowDown");
  const close = textButton("", langText("Zamknij", "Close"), () => dialog.close());
  actions.append(local, providers, close);
  content.append(title, search, list, actions);
  dialog.append(content);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  draw();
  dialog.showModal();
  search.focus();
  list.querySelector<HTMLElement>(".code-model-row[aria-pressed='true']")?.scrollIntoView({ block: "center" });
}
