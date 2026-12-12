/** The alias of a project folder: a name of the person's own, shown after the name of the folder and kept in the project config file. The folder itself is never renamed. Pure, no files. */
import type { ProjectConfig } from "../terminal/terminal-model.js";

export const MAX_ALIAS_LENGTH = 80;

/** An alias on one line, without the spaces around it ("" when nothing is left). */
export const cleanAlias = (text: string): string => text.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();

/** The alias a config holds, or "" (a config can be written by hand: anything but a usable text counts as none, and a text that is too long is cut). */
export function aliasOfConfig(config: ProjectConfig): string {
  return typeof config.alias === "string" ? cleanAlias(config.alias).slice(0, MAX_ALIAS_LENGTH).trim() : "";
}

/** A copy of the config with the alias replaced (other parts are kept); an empty alias removes it. */
export function withAlias(config: ProjectConfig, alias: string): ProjectConfig {
  const next: ProjectConfig = { ...config };
  const clean = cleanAlias(alias);
  if (clean) next.alias = clean; else delete next.alias;
  return next;
}
