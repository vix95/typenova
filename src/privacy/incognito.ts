/**
 * The incognito mode: while it is on, the projects and files chosen in the settings are not shown anywhere (the file tree, the tabs, the recent
 * files, the start page, the search, the map of links). Nothing is closed or forgotten: turned off, everything is back as it was. The choice and
 * the list are kept on this computer only.
 */
import { langText } from "../i18n/language";
import { isHidden, readHidden, withHidden } from "./incognito-model";

const ON_KEY = "typenova.incognito.on";
const LIST_KEY = "typenova.incognito.hidden";
export const INCOGNITO_EVENT = "typenova:incognito-changed";

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* not remembered */ } };

export const incognitoOn = (): boolean => read(ON_KEY) === "1";
export function hiddenPaths(): string[] { try { return readHidden(JSON.parse(read(LIST_KEY) ?? "[]")); } catch { return []; } }

/** Whether the incognito mode hides this path now. */
export const hiddenNow = (path: string | null | undefined): boolean => !!path && incognitoOn() && isHidden(path, hiddenPaths());

/** The paths of a list that may be shown now. */
export const shown = <T>(items: readonly T[], pathOf: (item: T) => string | null | undefined = item => item as unknown as string): T[] => (incognitoOn() ? items.filter(item => !isHidden(pathOf(item) ?? "", hiddenPaths())) : [...items]);

function changed(): void {
  document.body.classList.toggle("incognito", incognitoOn());
  document.dispatchEvent(new CustomEvent(INCOGNITO_EVENT));
}

export function setIncognito(on: boolean): void {
  write(ON_KEY, on ? "1" : "0");
  changed();
}

export function addHidden(path: string): void { write(LIST_KEY, JSON.stringify(withHidden(hiddenPaths(), path))); changed(); }
export function removeHidden(path: string): void { write(LIST_KEY, JSON.stringify(hiddenPaths().filter(item => item !== path))); changed(); }

export const incognitoLabel = (): string => (incognitoOn() ? langText("Tryb incognito: włączony", "Incognito mode: on") : langText("Tryb incognito: wyłączony", "Incognito mode: off"));

export function installIncognito(): void {
  document.body.classList.toggle("incognito", incognitoOn());
}
