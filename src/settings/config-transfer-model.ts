/** The whole configuration of TypeNova as one file, without the page: what goes in, what never does (keys and passwords), and how a file is read back. */

export const CONFIG_FORMAT = "typenova-config";
/** Set before the window is opened anew; applied first thing at the next start (`pending-import.ts`). */
export const PENDING_KEY = "typenova.pendingImport";

export interface ConfigFile {
  format: typeof CONFIG_FORMAT;
  version: 1;
  /** The version of TypeNova that wrote it. */
  app: string;
  exported: string;
  /** Every setting of the program (look, language, open files and folders, panels…), by its key. */
  settings: Record<string, string>;
  /** The data the person made (tasks, mottos, sticky notes, saved servers, what is kept about project folders…), by the name of its store. */
  data: Record<string, unknown>;
}

/** Keys that hold a secret are never written into a file (secrets live sealed on this computer anyway). */
const SECRET = /api.?key|password|secret|token|credential/i;
/** What is not a setting: a run of this program, not the person's choice. */
const NOT_SETTINGS = new Set([PENDING_KEY, "typenova.recoveryHandled"]);

export const settingKept = (key: string): boolean => key.startsWith("typenova.") && !SECRET.test(key) && !NOT_SETTINGS.has(key);

/** Data stores that are not configuration (conversations with the agent and the chats are large and private, and their files stay behind). */
export const DATA_LEFT_OUT = new Set(["agent-sessions", "chat-sessions"]);

export function makeConfig(app: string, now: Date, entries: readonly [string, string][], data: Record<string, unknown>): ConfigFile {
  const settings: Record<string, string> = {};
  for (const [key, value] of [...entries].sort(([a], [b]) => a.localeCompare(b))) if (settingKept(key)) settings[key] = value;
  const kept: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(data)) if (!DATA_LEFT_OUT.has(name)) kept[name] = value;
  return { format: CONFIG_FORMAT, version: 1, app, exported: now.toISOString(), settings, data: kept };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A configuration file read back; null when the text is not one. Settings that are not strings or not ours are left out. */
export function readConfig(text: string): ConfigFile | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isRecord(raw) || raw.format !== CONFIG_FORMAT || raw.version !== 1 || !isRecord(raw.settings) || !isRecord(raw.data)) return null;
  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw.settings)) if (typeof value === "string" && settingKept(key)) settings[key] = value;
  return { format: CONFIG_FORMAT, version: 1, app: typeof raw.app === "string" ? raw.app : "", exported: typeof raw.exported === "string" ? raw.exported : "", settings, data: raw.data };
}

/** The settings after an import: ours are replaced as a whole, secrets that were there stay (they are not in the file). */
export function settingsAfterImport(current: readonly [string, string][], imported: Record<string, string>): { remove: string[]; write: Record<string, string> } {
  const remove = current.map(([key]) => key).filter(key => settingKept(key) && !(key in imported));
  return { remove, write: { ...imported } };
}

// ---- Settings kept in a chosen file

export const SETTINGS_FORMAT = "typenova-settings";
/** Where the settings are kept when the person chose a file (this key itself stays on the computer). */
export const SETTINGS_FILE_KEY = "typenova.settingsFile";

/** What belongs to this computer and its run, not to the person's choices: open files and folders, panels and windows, terminals, the last places and addresses. Never in a shared settings file. */
const THIS_COMPUTER = /^typenova\.(incognito\.|openSession|projectRoots?$|groups\.|project\.|recentFiles|dataFile\.|settingsFile|pendingImport|recoveryHandled|brain\.(selected|positions|globeRotation|preview|treeZoom)|terminal\.(open|height|maximized|layout|loose|trust|sideShare)|servers\.quick|whatsNewSeenVersion|imagePaste\.|git\.cloneParent|collapsedByDocument|bookmarks|highlights\.v1|agent\.(last|side)|ai\.(project|open|width)|notebook\.python|tasks\.board|sidebarTab|detach\.|widths|emptyWorkspace|data\.(tab|previewTab)|searchReplaceOpen)/;

/** A setting that goes into the shared settings file. */
export const settingShared = (key: string): boolean => settingKept(key) && !THIS_COMPUTER.test(key);

export interface SettingsFile { format: typeof SETTINGS_FORMAT; version: 1; settings: Record<string, string> }

export function makeSettingsFile(entries: readonly [string, string][]): SettingsFile {
  const settings: Record<string, string> = {};
  for (const [key, value] of [...entries].sort(([a], [b]) => a.localeCompare(b))) if (settingShared(key)) settings[key] = value;
  return { format: SETTINGS_FORMAT, version: 1, settings };
}

/** A settings file read back; null when the text is not one. */
export function readSettingsFile(text: string): SettingsFile | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isRecord(raw) || raw.format !== SETTINGS_FORMAT || !isRecord(raw.settings)) return null;
  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw.settings)) if (typeof value === "string" && settingShared(key)) settings[key] = value;
  return { format: SETTINGS_FORMAT, version: 1, settings };
}

/** What has to change here for the settings to be those of the file: shared keys missing in the file are removed, the others written. */
export function settingsToApply(current: readonly [string, string][], file: SettingsFile): { remove: string[]; write: Record<string, string> } {
  const here = new Map(current);
  const remove = current.map(([key]) => key).filter(key => settingShared(key) && !(key in file.settings));
  const write: Record<string, string> = {};
  for (const [key, value] of Object.entries(file.settings)) if (here.get(key) !== value) write[key] = value;
  return { remove, write };
}
