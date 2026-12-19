import { test } from "node:test";
import assert from "node:assert/strict";
import { isIdle, SnapshotCache } from "../src/core/cache.ts";
import { bar, formatQuantity, formatReport, formatResetShort, formatStatus, hiddenHint, levelFor, limitAlerts, parseReportArgs, visibleEntries } from "../src/core/format.ts";
import { loadAdapters } from "../src/adapters/index.ts";
import { adapterForProvider, enabledAdapters } from "../src/core/registry.ts";
import { HttpError, type AdapterEnv, type PlanLimitsAdapter, type PlanSnapshot } from "../src/core/types.ts";
import { toDate } from "../src/core/util.ts";

const env: AdapterEnv = { getPiApiKey: async () => undefined };
const snap = (pct: number, at = 0): PlanSnapshot => ({ windows: [{ label: "5h", usedPct: pct }], fetchedAt: new Date(at) });

function fakeAdapter(impl: () => Promise<PlanSnapshot>): PlanLimitsAdapter & { calls: number } {
  const a = {
    id: "fake",
    displayName: "Fake",
    piProviders: ["fake"],
    calls: 0,
    hasCredentials: async () => ({ ok: true as const, source: "test" }),
    fetch: async () => {
      a.calls++;
      return impl();
    },
  };
  return a;
}

test("formatStatus matches the footer layout", () => {
  const now = new Date(2026, 11, 5, 10, 0); // Sat Dec 5 2026, local
  const s: PlanSnapshot = {
    windows: [
      { label: "5h", usedPct: 34, resetsAt: new Date(now.getTime() + (2 * 60 + 10) * 60_000) },
      { label: "7d", usedPct: 61, resetsAt: new Date(2026, 11, 10, 9, 0) }, // < 6 days → weekday
      { label: "x", usedPct: 1, detail: true },
    ],
    fetchedAt: now,
  };
  assert.equal(formatStatus(s, { now }), "5h ━━─── 34% ↻2h10m · 7d ━━━── 61% ↻Thu");
  assert.equal(formatStatus(s, { now, bars: false, name: "Claude" }), "Claude 5h 34% ↻2h10m · 7d 61% ↻Thu");
  assert.equal(formatStatus(s, { now, bars: false, stale: true }), "5h 34% ↻2h10m · 7d 61% ↻Thu (stale)");
});

test("counts: /plan-limits shows them, the footer never does, gone after reset", () => {
  const now = new Date(2026, 11, 12, 10, 0);
  const resetsAt = new Date(2027, 0, 1, 0, 0);
  const s: PlanSnapshot = {
    windows: [{ label: "credits", usedPct: 26.05, resetsAt, quantity: { used: 2084, total: 8000, unit: "credits" } }],
    fetchedAt: now,
  };
  assert.equal(formatQuantity(s.windows[0]!, now), "2,084 / 8,000 credits");
  assert.match(formatReport([{ name: "Copilot", snapshot: s }], now), /credits {2}━{5}─{15} {3}26% {2}2,084 \/ 8,000 credits {2}resets in /);
  assert.equal(formatStatus(s, { now, bars: false }), "credits 26% ↻Jan 1");

  const after = new Date(2027, 0, 1, 0, 1);
  assert.equal(formatQuantity(s.windows[0]!, after), "");
  assert.doesNotMatch(formatReport([{ name: "Copilot", snapshot: s }], after), /2,084/);
});

test("counts: fractional amounts, no counts for windows without them", () => {
  const now = new Date(2026, 11, 12, 10, 0);
  assert.equal(formatQuantity({ label: "c", usedPct: 4, quantity: { used: 12.5, total: 300, unit: "credits" } }, now), "12.5 / 300 credits");
  assert.equal(formatQuantity({ label: "5h", usedPct: 34 }, now), "");
  const report = formatReport([{ name: "Claude", snapshot: { windows: [{ label: "5h", usedPct: 34 }], fetchedAt: now } }], now);
  assert.match(report, /5h {2}━{7}─{13} {3}34%$/m);
});

test("bars: rounded fill, at least one cell for non-zero use", () => {
  assert.equal(bar(0, 5), "─────");
  assert.equal(bar(1, 5), "━────");
  assert.equal(bar(50, 4), "━━──");
  assert.equal(bar(100, 5), "━━━━━");
});

test("paint receives semantic tones", () => {
  const now = new Date(0);
  const s: PlanSnapshot = { windows: [{ label: "5h", usedPct: 95 }], fetchedAt: now };
  const tagged = formatStatus(s, { now, bars: false, name: "C", paint: (t, x) => `<${t}>${x}` });
  assert.equal(tagged, "<accent>C <muted>5h <critical>95%");
});

test("a window past its reset shows 0% and no countdown", () => {
  const now = new Date(1_000_000);
  const s: PlanSnapshot = { windows: [{ label: "5h", usedPct: 80, resetsAt: new Date(1000) }], fetchedAt: now };
  assert.equal(formatStatus(s, { now, bars: false }), "5h 0%");
});

test("reset formatting and thresholds", () => {
  const now = new Date(2026, 11, 5, 10, 0);
  assert.equal(formatResetShort(new Date(now.getTime() + 45 * 60_000), now), "45m");
  assert.equal(formatResetShort(new Date(now.getTime() + 3 * 3_600_000), now), "3h");
  assert.equal(formatResetShort(new Date(2026, 11, 25), now), "Dec 25");
  assert.equal(formatResetShort(new Date(2026, 11, 12, 9, 0), now), "Dec 12"); // next Saturday, not "Sat"
  assert.deepEqual([levelFor(10), levelFor(70), levelFor(95)], ["ok", "warning", "critical"]);
});

test("report lists missing credentials with reason", () => {
  const out = formatReport([{ name: "Codex", note: "not logged in" }], new Date(0));
  assert.match(out, /Codex\n {4}not logged in/);
});

test("toDate handles seconds, ms, numeric strings, ISO", () => {
  assert.equal(toDate(1796473800)?.getTime(), 1796473800000);
  assert.equal(toDate("1797054447610")?.getTime(), 1797054447610);
  assert.equal(toDate("2026-12-05T12:30:00Z")?.toISOString(), "2026-12-05T12:30:00.000Z");
  assert.equal(toDate(0), undefined);
  assert.equal(toDate("garbage"), undefined);
});

test("cache: TTL avoids refetch; force bypasses it", async () => {
  let t = 1_000_000;
  const cache = new SnapshotCache({ ttlMs: 1000 }, () => t);
  const a = fakeAdapter(async () => snap(10, t));
  assert.equal(await cache.refresh(a, env), "fetched");
  assert.equal(await cache.refresh(a, env), "fresh");
  assert.equal(a.calls, 1);
  assert.equal(await cache.refresh(a, env, { force: true }), "fetched");
  t += 2000;
  assert.equal(await cache.refresh(a, env), "fetched");
  assert.equal(a.calls, 3);
});

test("cache: failure keeps last good snapshot and marks it stale", async () => {
  let t = 0;
  let fail = false;
  const cache = new SnapshotCache({ ttlMs: 10, errorBackoffMs: 100 }, () => t);
  const a = fakeAdapter(async () => {
    if (fail) throw new Error("api.example.com: network error");
    return snap(42, t);
  });
  await cache.refresh(a, env);
  fail = true;
  t = 50;
  assert.equal(await cache.refresh(a, env), "failed");
  const s = cache.get("fake");
  assert.equal(s.stale, true);
  assert.equal(s.snapshot?.windows[0]?.usedPct, 42);
  assert.equal(s.error, "api.example.com: network error");
  // Backoff: no request until it expires, even when forced.
  assert.equal(await cache.refresh(a, env, { force: true }), "backoff");
  assert.equal(a.calls, 2);
  fail = false;
  t = 200;
  assert.equal(await cache.refresh(a, env), "fetched");
  assert.equal(cache.get("fake").stale, false);
});

test("cache: 429 backs off by Retry-After or exponential, whichever is longer", async () => {
  let t = 0;
  const cache = new SnapshotCache({ rateLimitBackoffMs: 1000 }, () => t);
  const a = fakeAdapter(async () => {
    throw new HttpError(429, "x: HTTP 429", 5000);
  });
  await cache.refresh(a, env);
  assert.equal(cache.get("fake").backoffUntil, 5000);
  assert.equal(cache.get("fake").error, "rate limited by provider");
});

test("cache: concurrent refreshes share one request", async () => {
  const cache = new SnapshotCache();
  const a = fakeAdapter(async () => snap(1, Date.now()));
  await Promise.all([cache.refresh(a, env), cache.refresh(a, env), cache.refresh(a, env)]);
  assert.equal(a.calls, 1);
});

test("cache: put ignores older data and keeps known plan", () => {
  const cache = new SnapshotCache();
  cache.put("x", { ...snap(10, 2000), plan: "Max 20x" });
  cache.put("x", snap(99, 1000));
  assert.equal(cache.get("x").snapshot?.windows[0]?.usedPct, 10);
  cache.put("x", snap(20, 3000));
  assert.equal(cache.get("x").snapshot?.plan, "Max 20x");
});

test("adapters are auto-discovered and gated by registered providers", async () => {
  const all = await loadAdapters();
  assert.deepEqual(all.map((a) => a.id), ["claude", "codex", "cursor", "copilot", "zai", "zai-cn"]);
  // pi-cursor-sdk not installed
  const enabled = enabledAdapters(all, ["anthropic", "openai-codex", "github-copilot"]);
  assert.deepEqual(enabled.map((a) => a.id), ["claude", "codex", "copilot"]);
  assert.equal(adapterForProvider(all, "pi-claude-cli")?.id, "claude");
  assert.equal(adapterForProvider(all, "cursor")?.id, "cursor");
  assert.equal(adapterForProvider(all, "openrouter"), undefined);
});

test("cache: idle polls use the longer TTL", async () => {
  let t = 0;
  const cache = new SnapshotCache({ ttlMs: 1000, idleTtlMs: 5000 }, () => t);
  const a = fakeAdapter(async () => snap(10, t));
  await cache.refresh(a, env);
  t = 2000; // past the active TTL, inside the idle TTL
  assert.equal(await cache.refresh(a, env, { idle: true }), "fresh");
  assert.equal(await cache.refresh(a, env), "fetched");
  t = 8000;
  assert.equal(await cache.refresh(a, env, { idle: true }), "fetched");
  assert.equal(a.calls, 3);
});

test("isIdle after 10 minutes without activity", () => {
  assert.equal(isIdle(0, 9 * 60_000), false);
  assert.equal(isIdle(0, 10 * 60_000), true);
});

test("report args: refresh and all in any order", () => {
  assert.deepEqual(parseReportArgs(""), { refresh: false, all: false });
  assert.deepEqual(parseReportArgs("all refresh"), { refresh: true, all: true });
  assert.deepEqual(parseReportArgs(" Refresh "), { refresh: true, all: false });
});

test("report hides providers without login unless all or active", () => {
  const entries = [
    { name: "Claude", active: true },
    { name: "Codex", missing: true },
    { name: "Cursor", missing: true, active: false },
  ];
  assert.deepEqual(visibleEntries(entries, false).shown.map((e) => e.name), ["Claude"]);
  assert.equal(visibleEntries(entries, false).hidden, 2);
  assert.equal(visibleEntries(entries, true).shown.length, 3);
  const activeMissing = [{ name: "Codex", missing: true, active: true }];
  assert.equal(visibleEntries(activeMissing, false).shown.length, 1);
  assert.equal(hiddenHint(0), undefined);
  assert.equal(hiddenHint(1), "1 provider not logged in · /plan-limits all to show");
  assert.equal(hiddenHint(2), "2 providers not logged in · /plan-limits all to show");
});

test("limit alerts: once at 90%, once more at 100%, per reset period", () => {
  const now = new Date(0);
  const reset = new Date(3_600_000);
  const at = (pct: number, resetsAt = reset): PlanSnapshot => ({
    windows: [{ label: "5h", usedPct: pct, resetsAt }, { label: "x", usedPct: 99, detail: true }],
    fetchedAt: now,
  });
  const seen = new Set<string>();
  const take = (pct: number, resetsAt?: Date) => {
    const a = limitAlerts("Claude", at(pct, resetsAt), seen, now);
    for (const x of a) seen.add(x.key);
    return a;
  };
  assert.deepEqual(take(50), []);
  const high = take(92);
  assert.equal(high.length, 1);
  assert.equal(high[0]!.level, "warning");
  assert.equal(high[0]!.message, "Claude 5h: 92% used · resets in 1h");
  assert.deepEqual(take(95), []); // same period, already warned
  const full = take(100);
  assert.equal(full[0]!.level, "critical");
  assert.equal(full[0]!.message, "Claude 5h: limit reached · resets in 1h");
  assert.deepEqual(take(100), []);
  assert.equal(take(91, new Date(7_200_000)).length, 1); // new reset period warns again
});
