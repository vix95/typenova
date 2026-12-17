/** The arithmetic of the servers page, without the page: saved servers, addresses, paths on both sides, sizes, and the queue of transfers. */

export type Security = "none" | "explicit" | "try";

/** A saved server. Its password is not here: it is sealed in the store of secrets, under `ftp-password-<id>`. */
export interface Site {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
  security: Security;
  /** Active mode instead of passive. */
  active: boolean;
  /** The folder of the server shown first; empty: where the server puts the user. */
  remoteDir: string;
  /** The local folder shown first; empty: the first open folder. */
  localDir: string;
  /** The person agreed to the server's certificate though this computer does not trust it. */
  trust?: boolean;
}

export interface SitesData { sites: Site[] }

const SECURITY: readonly Security[] = ["none", "explicit", "try"];
const text = (value: unknown, max = 500): string => (typeof value === "string" ? value.slice(0, max) : "");

/** A new id for a saved server: letters and digits only, as the store of secrets wants. */
export const siteId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(10)), byte => (byte % 36).toString(36)).join("");

/** Saved servers read defensively: a broken entry is left out, not the whole list. */
export function readSites(raw: unknown): SitesData | null {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as SitesData).sites)) return null;
  const sites = (raw as { sites: unknown[] }).sites.flatMap(item => {
    if (!item || typeof item !== "object") return [];
    const site = item as Record<string, unknown>;
    const id = text(site.id, 32), host = text(site.host, 255).trim();
    if (!/^[a-z0-9]{1,32}$/.test(id) || !host) return [];
    const port = Number(site.port);
    return [{
      id, host, name: text(site.name, 120) || host, user: text(site.user, 255),
      port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 21,
      security: SECURITY.includes(site.security as Security) ? site.security as Security : "explicit",
      active: site.active === true, remoteDir: text(site.remoteDir, 1000), localDir: text(site.localDir, 1000), ...(site.trust === true ? { trust: true } : {}),
    }];
  });
  return { sites };
}

/** What is typed as an address: "host", "host:port", "user@host", or a whole "ftp://" / "ftps://" address with a folder. */
export function readAddress(typed: string): { host: string; port?: number; user?: string; security?: Security; path?: string } | null {
  let rest = typed.trim();
  if (!rest) return null;
  let security: Security | undefined;
  const scheme = /^(ftps?|ftpes):\/\//i.exec(rest);
  if (scheme) { security = scheme[1].toLowerCase() === "ftp" ? undefined : "explicit"; rest = rest.slice(scheme[0].length); }
  let path: string | undefined;
  const slash = rest.indexOf("/");
  if (slash >= 0) { path = decodeURIComponent(rest.slice(slash)) || "/"; rest = rest.slice(0, slash); }
  let user: string | undefined;
  const at = rest.lastIndexOf("@");
  if (at >= 0) { user = decodeURIComponent(rest.slice(0, at)); rest = rest.slice(at + 1); }
  let port: number | undefined;
  const colon = /^(.*):(\d{1,5})$/.exec(rest);
  if (colon) { port = Number(colon[2]); rest = colon[1]; }
  const host = rest.replace(/^\[(.*)\]$/, "$1");
  if (!host || /\s/.test(host) || (port !== undefined && (port < 1 || port > 65535))) return null;
  return { host, port, user, security, path };
}

// ---- Paths

/** A name in a folder of the server. */
export const remoteJoin = (folder: string, name: string): string => `${folder.replace(/\/+$/, "")}/${name.replace(/^\/+/, "")}`;
/** The folder of the server a path is in. */
export function remoteParent(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  const at = trimmed.lastIndexOf("/");
  return at <= 0 ? "/" : trimmed.slice(0, at);
}
/** A path typed for the server: from its root, with single slashes, without "." and with ".." climbed. */
export function remoteNormal(path: string, from = "/"): string {
  const parts: string[] = [];
  for (const part of (path.startsWith("/") ? path : `${from}/${path}`).split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop(); else parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/** A name in a local folder, with the separator the folder already uses. */
export function localJoin(folder: string, name: string): string {
  const separator = folder.includes("\\") ? "\\" : "/";
  return folder.endsWith("\\") || folder.endsWith("/") ? `${folder}${name}` : `${folder}${separator}${name}`;
}
/** The local folder a path is in. */
export function localParent(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const at = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  return at < 0 ? trimmed : trimmed.slice(0, at === 2 && trimmed[1] === ":" ? 3 : at);
}
/** Whether a local path is the folder or lies in it (without case, with either separator). */
export function localInside(path: string, folder: string): boolean {
  const norm = (value: string) => value.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  const inner = norm(path), outer = norm(folder);
  return inner === outer || inner.startsWith(`${outer}\\`);
}

/** A field for a port: text with digits only (a port is a number, not an amount to step up and down), at most five of them. */
export function portField(box: HTMLInputElement): HTMLInputElement {
  box.type = "text";
  box.inputMode = "numeric";
  box.maxLength = 5;
  box.pattern = "[0-9]*";
  box.spellcheck = false;
  box.autocomplete = "off";
  box.addEventListener("input", () => { const digits = box.value.replace(/\D/g, "").slice(0, 5); if (digits !== box.value) box.value = digits; });
  return box;
}

/** A name that may be given to a file or folder: no separators, not "." or "..". */
export const nameAllowed = (name: string): boolean => !!name.trim() && !/[\\/]/.test(name) && name !== "." && name !== "..";

// ---- Listing

export interface Entry { name: string; dir: boolean; link?: boolean; size: number; modified: number }
export type SortKey = "name" | "size" | "modified";

/** Folders first, then by the key; names compared as people read them ("file 2" before "file 10"). */
export function sortEntries(entries: readonly Entry[], key: SortKey, ascending: boolean): Entry[] {
  const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const sign = ascending ? 1 : -1;
  return [...entries].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    const by = key === "name" ? names.compare(a.name, b.name) : key === "size" ? a.size - b.size : a.modified - b.modified;
    return (by || names.compare(a.name, b.name)) * sign;
  });
}

const UNITS = ["B", "KB", "MB", "GB", "TB"];
/** A size in bytes as people read it: 0 B, 980 B, 1.2 KB, 34 MB. */
export function formatSize(bytes: number, decimalComma = false): string {
  let value = Math.max(0, bytes), unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) { value /= 1024; unit++; }
  const shown = unit === 0 || value >= 100 ? String(Math.round(value)) : value.toFixed(1).replace(/\.0$/, "");
  return `${decimalComma ? shown.replace(".", ",") : shown} ${UNITS[unit]}`;
}

/** The time left of a transfer, in seconds, or null while it is not known. */
export const secondsLeft = (done: number, total: number, speed: number): number | null => (speed > 0 && total > done ? Math.ceil((total - done) / speed) : null);

/** Seconds as "45 s", "3 min", "1 h 5 min". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// ---- The queue

export type Direction = "download" | "upload";
export type JobState = "waiting" | "running" | "done" | "failed" | "stopped" | "skipped";
export interface Job {
  id: string;
  direction: Direction;
  remote: string;
  local: string;
  size: number;
  done: number;
  speed: number;
  state: JobState;
  error?: string;
  /** Write the file anew, or go on from where an earlier transfer stopped. */
  existing: "overwrite" | "resume";
}

/** The waiting jobs that may start now, so that at most `limit` run at once, in the order they were added. */
export function jobsToStart(jobs: readonly Job[], limit: number): Job[] {
  const free = Math.max(0, limit - jobs.filter(job => job.state === "running").length);
  return jobs.filter(job => job.state === "waiting").slice(0, free);
}

/** How the queue stands: counts, and what is left to move. */
export function queueSummary(jobs: readonly Job[]): { waiting: number; running: number; done: number; failed: number; left: number } {
  const count = (state: JobState) => jobs.filter(job => job.state === state).length;
  const left = jobs.filter(job => job.state === "waiting" || job.state === "running").reduce((sum, job) => sum + Math.max(0, job.size - job.done), 0);
  return { waiting: count("waiting"), running: count("running"), done: count("done"), failed: count("failed") + count("stopped"), left };
}

/** The queue without what has ended well (finished or skipped); failed jobs stay so they can be tried again. */
export const withoutFinished = (jobs: readonly Job[]): Job[] => jobs.filter(job => job.state !== "done" && job.state !== "skipped");
