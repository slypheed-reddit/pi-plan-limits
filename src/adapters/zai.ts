import {
  CredentialUnavailableError,
  type CredentialCheck,
  type PlanLimitsAdapter,
  type PlanSnapshot,
  type PlanWindow,
} from "../core/types.ts";
import { clampPct, fetchJson, isObject, num, str, toDate } from "../core/util.ts";

const GLOBAL_URL = "https://api.z.ai/api/monitor/usage/quota/limit";
const CHINA_URL = "https://open.bigmodel.cn/api/monitor/usage/quota/limit";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// CodexBar and talkcody map unit 5 to minutes; TIME_LIMIT with unit 5 is a
// monthly tool allowance, so its label never comes from the unit.
const UNIT_MS: Record<number, number> = { 1: DAY_MS, 3: HOUR_MS, 5: 60_000, 6: 7 * DAY_MS };

// ---------- parsing (pure, unit-tested) ----------

/** Used % and, when the counts exist, how many were used. */
function used(entry: Record<string, unknown>): { pct?: number; used?: number } {
  const usage = num(entry.usage);
  const remaining = num(entry.remaining);
  const current = num(entry.currentValue);
  if (usage !== undefined && usage > 0) {
    const usedValue = Math.max(remaining !== undefined ? usage - remaining : 0, current ?? 0);
    return { pct: (usedValue / usage) * 100, used: usedValue };
  }
  return { pct: num(entry.percentage), used: current };
}

/**
 * Label from unit and number. Minutes are checked first, so a 30-minute
 * window reads `30m` instead of `1h`; weeks read `7d` like the Claude and
 * Codex adapters.
 */
function windowLabel(unit: number, n: number): string {
  if (unit === 5) return `${n}m`;
  const ms = n * (UNIT_MS[unit] ?? 0);
  if (ms >= DAY_MS) return `${Math.round(ms / DAY_MS)}d`;
  return `${Math.round(ms / HOUR_MS)}h`;
}

/**
 * Parse `GET /api/monitor/usage/quota/limit`. Token and credit windows go to
 * the footer, shortest first; the MCP tool allowance is `/plan-limits` only.
 */
export function parseQuotaResponse(body: unknown, fetchedAt = new Date()): PlanSnapshot {
  if (!isObject(body)) throw new Error("Z.AI usage: unexpected response");
  if (body.success !== true || body.code !== 200) {
    throw new Error(`Z.AI usage: ${str(body.msg) ?? "unexpected response"}`);
  }
  const data = isObject(body.data) ? body.data : undefined;
  if (!data) throw new Error("Z.AI usage: unexpected response");

  const windows: PlanWindow[] = [];
  const footers: Array<{ window: PlanWindow; lengthMs: number }> = [];
  for (const entry of Array.isArray(data.limits) ? data.limits : []) {
    if (!isObject(entry)) continue;
    const { pct, used: usedValue } = used(entry);
    const resetsAt = toDate(entry.nextResetTime);

    if (entry.type === "TIME_LIMIT") {
      if (pct === undefined) continue;
      const total = num(entry.usage);
      windows.push({
        label: "MCP",
        usedPct: clampPct(pct),
        detail: true,
        ...(usedValue !== undefined && total !== undefined ? { quantity: { used: usedValue, total, unit: "calls" } } : {}),
        ...(resetsAt ? { resetsAt } : {}),
      });
      continue;
    }

    if (entry.type !== "TOKENS_LIMIT" && entry.type !== "CREDIT_LIMIT") continue;
    const unit = num(entry.unit);
    const n = num(entry.number);
    if (unit === undefined || n === undefined || UNIT_MS[unit] === undefined) continue;
    if (pct === undefined) continue;

    const lengthMs = n * UNIT_MS[unit];
    // Z.ai sometimes reports a 5h reset far in the future (suspected
    // timezone bug). Keep the %, drop a reset time that cannot be true.
    const raw = num(entry.nextResetTime);
    const implausible = lengthMs === 5 * HOUR_MS && raw !== undefined && raw > fetchedAt.getTime() + 5 * HOUR_MS + 60_000;
    footers.push({ window: { label: windowLabel(unit, n), usedPct: clampPct(pct), ...(!implausible && resetsAt ? { resetsAt } : {}) }, lengthMs });
  }

  footers.sort((a, b) => a.lengthMs - b.lengthMs);
  windows.unshift(...footers.map((f) => f.window));
  if (windows.length === 0) throw new Error("Z.AI usage: no limit windows in response");

  const planRaw = str(data.planName) ?? str(data.plan) ?? str(data.plan_type) ?? str(data.packageName) ?? str(data.level);
  const plan = planRaw ? planRaw[0]!.toUpperCase() + planRaw.slice(1) : undefined;
  return { plan, windows, fetchedAt, source: "endpoint" };
}

// ---------- adapters ----------

function makeAdapter(cfg: { id: string; displayName: string; piProvider: string; url: string; envVar: string }) {
  const noKey = `no Z.AI API key (set ${cfg.envVar})`;
  const key = (env: Parameters<PlanLimitsAdapter["fetch"]>[1]) => env.getPiApiKey(cfg.piProvider).catch(() => undefined);
  return {
    id: cfg.id,
    displayName: cfg.displayName,
    piProviders: [cfg.piProvider],

    async hasCredentials(env): Promise<CredentialCheck> {
      return (await key(env)) ? { ok: true, source: `pi ${cfg.piProvider} API key` } : { ok: false, reason: noKey };
    },

    async account(env) {
      return key(env);
    },

    async fetch(signal, env) {
      const apiKey = await key(env);
      if (!apiKey) throw new CredentialUnavailableError(noKey);
      const body = await fetchJson(cfg.url, {
        signal,
        // The endpoint answers directly; a redirect must not carry the key to another host.
        redirect: "error",
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json", "User-Agent": "pi-plan-limits" },
      });
      return parseQuotaResponse(body);
    },
  } satisfies PlanLimitsAdapter;
}

export const zaiAdapter = makeAdapter({
  id: "zai",
  displayName: "Z.AI",
  piProvider: "zai",
  url: GLOBAL_URL,
  envVar: "ZAI_API_KEY",
});

export const zaiCnAdapter = makeAdapter({
  id: "zai-cn",
  displayName: "Z.AI (China)",
  piProvider: "zai-coding-cn",
  url: CHINA_URL,
  envVar: "ZAI_CODING_CN_API_KEY",
});