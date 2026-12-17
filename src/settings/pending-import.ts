/**
 * An imported configuration is put in place first thing at the start, before any part of the program reads its settings: the window that imported
 * it is opened anew, and what that window wrote while closing (its open files, its panels) must not win over the file.
 */
// A start that never finished is guarded against first of all.
import "../app/boot-guard";
import { PENDING_KEY, settingsAfterImport } from "./config-transfer-model";

try {
  const pending = localStorage.getItem(PENDING_KEY);
  if (pending) {
    localStorage.removeItem(PENDING_KEY);
    const imported = JSON.parse(pending) as Record<string, string>;
    const current: [string, string][] = [];
    for (let index = 0; index < localStorage.length; index++) { const key = localStorage.key(index); if (key) current.push([key, localStorage.getItem(key) ?? ""]); }
    const { remove, write } = settingsAfterImport(current, imported);
    for (const key of remove) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(write)) localStorage.setItem(key, value);
  }
} catch (error) { console.warn("The imported configuration could not be put in place", error); }
