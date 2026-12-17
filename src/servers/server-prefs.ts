/** The settings of the servers page, kept on this computer: how many transfers run at once, what to do with a file already at the target, and whether the last address is offered again. */

const PARALLEL_KEY = "typenova.servers.parallel";
const EXISTING_KEY = "typenova.servers.existing";
const REMEMBER_KEY = "typenova.servers.rememberAddress";
export const QUICK_KEY = "typenova.servers.quick";

export type ExistingRule = "ask" | "overwrite" | "resume" | "skip";

const read = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null): void => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* not remembered */ } };

/** Transfers at once: 1 to 5, two by default. */
export const parallelTransfers = (): number => { const value = Number(read(PARALLEL_KEY)); return Number.isInteger(value) && value >= 1 && value <= 5 ? value : 2; };
export const setParallelTransfers = (value: number): void => write(PARALLEL_KEY, String(Math.max(1, Math.min(5, Math.round(value)))));

export const existingRule = (): ExistingRule => { const value = read(EXISTING_KEY); return value === "overwrite" || value === "resume" || value === "skip" ? value : "ask"; };
export const setExistingRule = (rule: ExistingRule): void => write(EXISTING_KEY, rule === "ask" ? null : rule);

export const rememberAddress = (): boolean => read(REMEMBER_KEY) !== "0";
/** Turned off, the address remembered so far is forgotten too. */
export function setRememberAddress(on: boolean): void {
  write(REMEMBER_KEY, on ? null : "0");
  if (!on) write(QUICK_KEY, null);
}
