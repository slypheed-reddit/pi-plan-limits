import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { CredentialUnavailableError, HttpError, type AdapterEnv } from "../src/core/types.ts";
import { parseQuotaResponse, zaiAdapter, zaiCnAdapter } from "../src/adapters/zai.ts";
import { fixture } from "./helpers.ts";

// 30 minutes before the fixture's 5h reset, so the reset is in the future and plausible.
const NOW = new Date(1767324600000);

const envelope = (limits: unknown[]): unknown => ({ code: 200, msg: "Operation successful", success: true, data: { limits } });

// ---------- parsing ----------

test("legacy Lite fixture: 5h footer window plus MCP tool detail", () => {
  const snap = parseQuotaResponse(fixture("zai-quota-limit-lite.json"), NOW);
  assert.equal(snap.plan, "Lite");
  assert.deepEqual(
    snap.windows.map((w) => [w.label, w.usedPct, !!w.detail]),
    [["5h", 42, false], ["MCP", 0, true]],
  );
  assert.equal(snap.windows[0]!.resetsAt?.getTime(), 1767326400000);
  const mcp = snap.windows[1]!;
  assert.deepEqual(mcp.quantity, { used: 0, total: 100, unit: "calls" });
  assert.equal(mcp.resetsAt?.getTime(), 1769904000000);
});

test("5h and weekly windows sort shortest first, weekly reads 7d", () => {
  for (const type of ["TOKENS_LIMIT", "CREDIT_LIMIT"]) {
    const snap = parseQuotaResponse(
      envelope([
        { type, unit: 6, number: 1, percentage: 9, nextResetTime: 1767583800000 },
        { type, unit: 3, number: 5, percentage: 25, nextResetTime: 1767331800000 },
      ]),
      NOW,
    );
    assert.deepEqual(snap.windows.map((w) => [w.label, w.usedPct, !!w.detail]), [["5h", 25, false], ["7d", 9, false]]);
    assert.equal(snap.windows[0]!.resetsAt?.getTime(), 1767331800000);
    assert.equal(snap.windows[1]!.resetsAt?.getTime(), 1767583800000);
  }
});

test("unknown limit types are skipped, others kept", () => {
  const snap = parseQuotaResponse(
    envelope([
      { type: "FUTURE_POINTS_POOL", unit: 1, number: 30, percentage: 3 },
      { type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 25 },
    ]),
    NOW,
  );
  assert.deepEqual(snap.windows.map((w) => [w.label, w.usedPct]), [["5h", 25]]);
});

const fiveHours = (nextResetTime: number): unknown =>
  envelope([{ type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 42, nextResetTime }]);

test("impossible 5h resets are dropped, the % kept", () => {
  for (const offsetMs of [10 * 3_600_000, 5 * 3_600_000 + 60_000 + 1]) {
    const snap = parseQuotaResponse(fiveHours(NOW.getTime() + offsetMs), NOW);
    assert.equal(snap.windows[0]!.label, "5h");
    assert.equal(snap.windows[0]!.resetsAt, undefined);
    assert.equal(snap.windows[0]!.usedPct, 42);
  }
});

test("plausible 5h resets are kept", () => {
  for (const offsetMs of [-60_000, 0, 3_600_000, 5 * 3_600_000, 5 * 3_600_000 + 60_000]) {
    const snap = parseQuotaResponse(fiveHours(NOW.getTime() + offsetMs), NOW);
    assert.equal(snap.windows[0]!.resetsAt?.getTime(), NOW.getTime() + offsetMs);
  }
});

test("window labels from unit and number", () => {
  const label = (unit: number, number: number): string => {
    const snap = parseQuotaResponse(envelope([{ type: "TOKENS_LIMIT", unit, number, percentage: 10 }]), NOW);
    return snap.windows[0]!.label;
  };
  assert.equal(label(1, 30), "30d");
  assert.equal(label(5, 30), "30m");
  assert.equal(label(3, 5), "5h");
});

test("explicit percentage 0 is a real 0%, counts override it", () => {
  const zero = parseQuotaResponse(envelope([{ type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 0 }]), NOW);
  assert.equal(zero.windows[0]!.usedPct, 0);
  const counts = parseQuotaResponse(
    envelope([{ type: "TOKENS_LIMIT", unit: 3, number: 5, usage: 100, currentValue: 37, remaining: 63 }]),
    NOW,
  );
  assert.equal(counts.windows[0]!.usedPct, 37);
});

test("envelope failures throw with the server message", () => {
  assert.throws(
    () => parseQuotaResponse({ success: false, code: 500, msg: "当前用户不存在coding plan" }),
    /当前用户不存在coding plan/,
  );
  for (const body of [null, "x", []]) assert.throws(() => parseQuotaResponse(body));
});

test("a success with no limit windows throws", () => {
  assert.throws(() => parseQuotaResponse(envelope([])), /no limit windows/);
});

// ---------- requests ----------

const KEY = "test-key";
const envWith = (key: string | undefined): AdapterEnv => ({ getPiApiKey: async () => key });
const okBody = () => fixture("zai-quota-limit-lite.json");

function stub(t: TestContext, respond: () => Response | Promise<Response>) {
  return t.mock.method(globalThis, "fetch", async () => respond());
}

test("global adapter asks api.z.ai, China adapter asks open.bigmodel.cn, with Bearer and no redirect", async (t) => {
  const fetch = stub(t, () => Response.json(okBody()));
  for (const [adapter, url] of [
    [zaiAdapter, "https://api.z.ai/api/monitor/usage/quota/limit"],
    [zaiCnAdapter, "https://open.bigmodel.cn/api/monitor/usage/quota/limit"],
  ] as const) {
    fetch.mock.resetCalls();
    const snap = await adapter.fetch(new AbortController().signal, envWith(KEY));
    assert.equal(snap.windows.length, 2);
    assert.equal(fetch.mock.callCount(), 1);
    const [requestedUrl, init] = fetch.mock.calls[0]!.arguments as [string, RequestInit];
    assert.equal(requestedUrl, url);
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${KEY}`);
  }
});

test("no key: the request is never made and /plan-limits names the env var", async (t) => {
  const fetch = stub(t, () => Response.json(okBody()));
  assert.deepEqual(await zaiAdapter.hasCredentials(envWith(undefined)), { ok: false, reason: "no Z.AI API key (set ZAI_API_KEY)" });
  assert.deepEqual(await zaiCnAdapter.hasCredentials(envWith(undefined)), {
    ok: false,
    reason: "no Z.AI API key (set ZAI_CODING_CN_API_KEY)",
  });
  for (const adapter of [zaiAdapter, zaiCnAdapter]) {
    await assert.rejects(adapter.fetch(new AbortController().signal, envWith(undefined)), CredentialUnavailableError);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("HTTP 401 and 429 surface as HttpError", async (t) => {
  const fetch = stub(t, async () => new Response("nope", { status: 401 }));
  await assert.rejects(zaiAdapter.fetch(new AbortController().signal, envWith(KEY)), (e: unknown) => e instanceof HttpError && e.status === 401);
  fetch.mock.mockImplementation(async () => new Response("rate limited", { status: 429 }));
  await assert.rejects(zaiAdapter.fetch(new AbortController().signal, envWith(KEY)), (e: unknown) => e instanceof HttpError && e.status === 429);
});

test("the key never appears in an error message", async (t) => {
  const fetch = stub(t, () => new Response("nope", { status: 401 }));
  const messages: string[] = [];
  const grab = async (run: () => Promise<unknown> | unknown): Promise<unknown> => {
    try {
      return await Promise.resolve(run());
    } catch (e) {
      return e;
    }
  };
  for (const err of [
    await grab(() => zaiAdapter.fetch(new AbortController().signal, envWith(KEY))),
    await grab(() => parseQuotaResponse({ success: false, code: 500 })),
    await grab(() => zaiCnAdapter.fetch(new AbortController().signal, envWith(undefined))),
  ]) {
    messages.push(String((err as Error)?.message));
  }
  for (const m of messages) assert.ok(!m.includes(KEY), m);
});

test("with a key, hasCredentials reports the pi source", async () => {
  assert.deepEqual(await zaiAdapter.hasCredentials(envWith(KEY)), { ok: true, source: "pi zai API key" });
  assert.deepEqual(await zaiCnAdapter.hasCredentials(envWith(KEY)), { ok: true, source: "pi zai-coding-cn API key" });
});
