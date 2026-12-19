import { readdir } from "node:fs/promises";
import type { PlanLimitsAdapter } from "../core/types.ts";

const isAdapter = (v: unknown): v is PlanLimitsAdapter =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as PlanLimitsAdapter).id === "string" &&
  Array.isArray((v as PlanLimitsAdapter).piProviders) &&
  typeof (v as PlanLimitsAdapter).fetch === "function" &&
  typeof (v as PlanLimitsAdapter).hasCredentials === "function";

/** Preferred order in /plan-limits; unknown adapters follow alphabetically. */
const ORDER = ["claude", "codex", "cursor", "copilot", "zai", "zai-cn"];

/**
 * Every adapter exported from a sibling file. Adding a provider means adding
 * one file here that exports a `PlanLimitsAdapter`; nothing else changes.
 */
export async function loadAdapters(): Promise<PlanLimitsAdapter[]> {
  const dir = new URL("./", import.meta.url);
  const files = (await readdir(dir)).filter((f) => /\.(ts|js)$/.test(f) && !/^index\.|\.d\.ts$|\.test\./.test(f));
  const found = new Map<string, PlanLimitsAdapter>();
  for (const file of files.sort()) {
    const mod: Record<string, unknown> = await import(new URL(file, dir).href);
    for (const value of Object.values(mod)) if (isAdapter(value)) found.set(value.id, value);
  }
  const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
  return [...found.values()].sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}
