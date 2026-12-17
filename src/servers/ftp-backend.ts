/** The calls to the FTP part of the host: connecting, folders of the server, and transfers with their progress. */
import { Channel, invoke } from "@tauri-apps/api/core";
import type { Direction, Entry, Security } from "./ftp-model";

export interface Target {
  host: string;
  port: number;
  user: string;
  /** Typed for this connection; without it the stored one of `site` is used. */
  password?: string;
  site?: string;
  security: Security;
  active: boolean;
  /** Connect though the certificate is not trusted here (the person agreed). */
  trust?: boolean;
}

export interface Connected { session: string; home: string; secure: boolean; welcome: string | null }
export interface Progress { done: number; total: number; speed: number }

/** What the host answers is an error text; an exception of the bridge itself is turned into one. */
const said = (error: unknown): Error => new Error(typeof error === "string" ? error : error instanceof Error ? error.message : String(error));
async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  try { return await invoke<T>(name, args); } catch (error) { throw said(error); }
}

export const connect = (target: Target): Promise<Connected> => call("ftp_connect", { target });
export const disconnect = (session: string): Promise<void> => call("ftp_disconnect", { session });
export const list = (session: string, path: string): Promise<Entry[]> => call("ftp_list", { session, path });
export const makeFolder = (session: string, path: string): Promise<void> => call("ftp_mkdir", { session, path });
export const renameRemote = (session: string, from: string, to: string): Promise<void> => call("ftp_rename", { session, from, to });
export const removeRemote = (session: string, path: string, dir: boolean): Promise<void> => call("ftp_remove", { session, path, dir });
export const cancelTransfer = (id: string): Promise<void> => call("ftp_cancel", { id });
/** Where a copy of a server file opened for editing is kept (granted to the file system scope by the host). */
export const editCopyPath = (session: string, remote: string): Promise<string> => call("ftp_edit_copy", { session, remote });

export function transfer(session: string, id: string, direction: Direction, remote: string, local: string, existing: "overwrite" | "resume", progress: (now: Progress) => void): Promise<number> {
  const channel = new Channel<Progress>();
  channel.onmessage = progress;
  return call("ftp_transfer", { session, id, direction, remote, local, existing, onProgress: channel });
}

const secretName = (site: string): string => `ftp-password-${site}`;
export interface SecretInfo { present: boolean; readable: boolean; lastChars: string }
export const storePassword = (site: string, value: string): Promise<SecretInfo> => call("secret_store", { name: secretName(site), value });
export const passwordInfo = (site: string): Promise<SecretInfo> => call("secret_info", { name: secretName(site) });
export async function forgetPassword(site: string): Promise<void> { try { await call("secret_delete", { name: secretName(site) }); } catch { /* none stored */ } }
