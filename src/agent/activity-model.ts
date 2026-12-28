/** The log of activity: one row for each request of the agent to a model, with how it went and what it took. Never a word of the conversation and never a key. Pure: no DOM, no storage. */
import type { ProviderId } from "./provider-list.js";

export interface Activity {
  at: number;
  provider: ProviderId;
  /** The method and the address, without the host. */
  endpoint: string;
  model: string;
  /** "ok", "stopped", or the kind of the failure. */
  status: string;
  /** The HTTP status of a failure, when there was one. */
  code: number | null;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Dollars, as the price list counts them; null when the price is not known. */
  cost: number | null;
  /** Milliseconds to the first part of the answer, and of the whole request. */
  firstMs: number | null;
  ms: number;
}

export const MAX_ACTIVITY = 500;

/** Tokens written in a second, from the first part of the answer to its end. */
export function tokensPerSecond(item: Activity): number | null {
  if (!item.output || item.firstMs === null || item.ms <= item.firstMs) return null;
  return Math.round(item.output / ((item.ms - item.firstMs) / 1000) * 10) / 10;
}

export interface ActivitySum { requests: number; failed: number; input: number; output: number; cost: number; unknownCost: boolean }

export function sumActivity(items: readonly Activity[]): ActivitySum {
  return items.reduce<ActivitySum>((sum, item) => ({
    requests: sum.requests + 1,
    failed: sum.failed + (item.status === "ok" || item.status === "stopped" ? 0 : 1),
    input: sum.input + item.input + item.cacheRead + item.cacheWrite,
    output: sum.output + item.output,
    cost: sum.cost + (item.cost ?? 0),
    unknownCost: sum.unknownCost || (item.cost === null && item.status === "ok"),
  }), { requests: 0, failed: 0, input: 0, output: 0, cost: 0, unknownCost: false });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);
const maybe = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");

/** The log as it was stored: rows that are not whole are left out, the newest are kept. */
export function parseActivity(value: unknown): Activity[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).filter(item => typeof item.at === "number" && typeof item.model === "string" && typeof item.provider === "string").map(item => ({
    at: count(item.at), provider: text(item.provider, 20) as ProviderId, endpoint: text(item.endpoint, 400), model: text(item.model, 200), status: text(item.status, 40) || "ok", code: maybe(item.code),
    input: count(item.input), output: count(item.output), cacheRead: count(item.cacheRead), cacheWrite: count(item.cacheWrite), cost: maybe(item.cost), firstMs: maybe(item.firstMs), ms: count(item.ms),
  })).slice(-MAX_ACTIVITY);
}
