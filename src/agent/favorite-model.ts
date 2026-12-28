/** The models the person marked with a heart: they stand at the very top of every list of models, in the order they were marked. Pure: no DOM, no storage. */
export const MAX_FAVORITES = 50;

/** Marks or unmarks a model; the newest mark goes to the end. */
export function toggleFavorite(favorites: readonly string[], id: string): string[] {
  return favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id].slice(-MAX_FAVORITES);
}

/** The marked models first, in the order of the marks, then the others in their own order. */
export function favoritesFirst<T extends { id: string }>(models: readonly T[], favorites: readonly string[]): T[] {
  const marked = favorites.flatMap(id => models.filter(model => model.id === id));
  return [...marked, ...models.filter(model => !favorites.includes(model.id))];
}

/** The kept list, or none when what is kept is not a list of names. */
export function readFavorites(text: string | null): string[] {
  try {
    const value: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length > 0))].slice(-MAX_FAVORITES) : [];
  } catch {
    return [];
  }
}
