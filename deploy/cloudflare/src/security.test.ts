import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { PDFDocument } from "pdf-lib";

import { checkoutRoute } from "./billing.ts";
import {
  isCrossOriginFormPost,
  readBytesCapped,
  readTextCapped,
} from "./body.ts";
import { extractLease } from "./ingest.ts";
import { generateKey, hashKey, writeKey } from "./keys.ts";
import {
  RateLimiterObject,
  objectLimiter,
  objectMeter,
  type DurableObjectNamespaceLike,
} from "./limiter.ts";
import { type ListableKV, registrationPolicy } from "./oauth.ts";
import { page } from "./pages.ts";
import { propertyPagesRoute } from "./property-pages.ts";
import { reportsRest } from "./reports.ts";
import { handle } from "./router.ts";
import { stopUrl } from "./lifecycle.ts";
import { timingSafeEqualBytes, timingSafeEqualStrings } from "./timing.ts";
import type { Env, Fetcher, RateLimit } from "./types.ts";
import {
  MAX_WEB_KEYS,
  countEvent,
  resetUsageForTests,
  runWithUsageWaitUntil,
  snapshot,
} from "./usage.ts";
import { confirmToken, objectWatch, stopToken } from "./watch-check.ts";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as {
  DatabaseSync: new (p: string) => {
    prepare(sql: string): { all(...p: unknown[]): Record<string, unknown>[] };
  };
};

function sqliteStorage() {
  let db = new DatabaseSync(":memory:");
  return {
    sql: {
      exec(q: string, ...b: (string | number | null)[]) {
        const r = db.prepare(q).all(...b);
        return { toArray: () => r.map((x) => ({ ...x })) };
      },
    },
    getAlarm: async () => null,
    setAlarm: async () => {},
    deleteAll: async () => {
      db = new DatabaseSync(":memory:");
    },
  };
}

function fakeNamespace(clock: { t: number }): DurableObjectNamespaceLike {
  const objects = new Map<string, RateLimiterObject>();
  const getObj = (name: string) => {
    let o = objects.get(name);
    if (!o) {
      o = new RateLimiterObject(
        { storage: sqliteStorage() },
        {},
        { now: () => clock.t },
      );
      objects.set(name, o);
    }
    return o;
  };
  return {
    idFromName: (n) => n,
    get: (id) => ({
      fetch: (input: string, init?: RequestInit) =>
        getObj(String(id)).fetch(new Request(input, init)),
    }),
  };
}

class MemoryKV implements ListableKV {
  readonly data = new Map<string, { value: string; metadata?: unknown }>();
  async get(k: string, o?: { type: "json" }): Promise<never> {
    const v = this.data.get(k)?.value;
    if (v === undefined) return null as never;
    return (o?.type === "json" ? JSON.parse(v) : v) as never;
  }
  async put(
    k: string,
    value: string,
    o?: { expirationTtl?: number; metadata?: unknown },
  ) {
    this.data.set(k, { value, metadata: o?.metadata });
  }
  async delete(k: string) {
    this.data.delete(k);
  }
  async list(o: { prefix?: string; cursor?: string; limit?: number } = {}) {
    const all = [...this.data.keys()]
      .filter((k) => k.startsWith(o.prefix ?? ""))
      .sort();
    return {
      keys: all.map((name) => ({
        name,
        metadata: this.data.get(name)?.metadata,
      })),
      list_complete: true,
    };
  }
}

class CountingLimit implements RateLimit {
  readonly seen: string[] = [];
  private readonly max: number;
  constructor(max: number) {
    this.max = max;
  }
  async limit({ key }: { key: string }) {
    this.seen.push(key);
    return { success: this.seen.filter((k) => k === key).length <= this.max };
  }
  async peek({ key }: { key: string }) {
    return { success: this.seen.filter((k) => k === key).length < this.max };
  }
}

function makeEnv(over: Partial<Env> = {}, rlLimit = 60) {
  const clock = { t: Date.UTC(2026, 11, 19, 12, 0, 0) };
  const ns = fakeNamespace(clock);
  const kv = new MemoryKV();
  const rl = new CountingLimit(rlLimit);
  const env: Env = {
    KEYS: kv,
    RL_ANON: rl,
    RL_CLAIM: objectLimiter(ns, "claim", 1, 2000),
    METER: objectMeter(ns),
    WATCH: objectWatch(ns),
    API_URL: "https://api.factlot.com",
    SITE_URL: "https://factlot.com",
    IP_HASH_SALT: "test-ip-salt-0123456789",
    RECOVERY_SIGNING_SECRET: "r".repeat(64),
    FREE_KEY_ENABLED: "true",
    WATCH_LISTS_ENABLED: "true",
    LIFECYCLE_EMAILS_ENABLED: "true",
    REPORTS_ENABLED: "true",
    GATING_ENABLED: "true",
    EMAIL: { send: async () => ({ messageId: "m1" }) },
    ...over,
  };
  const inner: Fetcher = {
    fetch: async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  };
  return { env, kv, rl, inner, clock };
}

function chunkedStream(chunkBytes: number, totalChunks: number) {
  const state = { pulled: 0, cancelled: false };
  const chunk = new Uint8Array(chunkBytes).fill(0x78);
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (state.pulled >= totalChunks) {
          controller.close();
          return;
        }
        state.pulled += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        state.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, state };
}

describe("[H-4] Streaming byte-capped body reads, pre-body auth checks, and telemetry isolation", () => {
  it("aborts chunked streams without Content-Length immediately upon exceeding maxBytes", async () => {
    const { stream, state } = chunkedStream(1024, 50); // 50 KiB stream, no Content-Length
    const req = new Request("https://api.factlot.com/v1/test", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    const out = await readBytesCapped(req, 4096);
    assert.equal(out, null);
    assert.equal(state.cancelled, true);
    assert.ok(
      state.pulled <= 6,
      `expected stream abort around chunk 5, pulled ${state.pulled}`,
    );

    const smallReq = new Request("https://api.factlot.com/v1/test", {
      method: "POST",
      body: "hello",
    });
    assert.equal(await readTextCapped(smallReq, 16), "hello");
  });

  it("rate-limits POST /v1/telemetry with RL_ANON and isolates web_* counters under MAX_WEB_KEYS", async () => {
    const { env, inner, clock } = makeEnv({}, 2);
    const ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0";
    const send = () =>
      handle(
        new Request("https://factlot.com/v1/telemetry", {
          method: "POST",
          headers: {
            "cf-connecting-ip": "203.0.113.10",
            "user-agent": ua,
            "content-type": "application/json",
          },
          body: JSON.stringify({ t: "view", p: "/pricing/" }),
        }),
        env,
        inner,
        { now: () => clock.t },
      );

    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 429);

    // Verify web_* telemetry keys cannot push API/billing counters into overflow.
    resetUsageForTests({ now: () => clock.t, sleep: async () => {} });
    const usageEnv = { ...env, USAGE_COUNTERS_ENABLED: "true" };
    for (let i = 0; i < MAX_WEB_KEYS + 50; i++) {
      countEvent(usageEnv, "web_click", ["/pricing", `btn_${i}`, "desktop"]);
    }
    countEvent(usageEnv, "checkout_start", ["pro", "month"]);
    const snap = snapshot();
    assert.equal(snap.counters.web_overflow, 50);
    assert.equal(snap.counters["checkout_start|pro|month"], 1);
    assert.equal(snap.counters.overflow, undefined);
  });

  it("rejects unauthenticated watchRestRoute before reading body and caps authenticated bodies", async () => {
    const { env, kv, inner, clock } = makeEnv();
    const unauthStream = chunkedStream(8192, 20);
    const denied = await handle(
      new Request("https://api.factlot.com/v1/watch/add", {
        method: "POST",
        headers: {
          "cf-connecting-ip": "203.0.113.20",
          "content-type": "application/json",
        },
        body: unauthStream.stream,
        duplex: "half",
      } as RequestInit),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(denied.status, 403);
    assert.equal(
      unauthStream.state.pulled,
      0,
      "unauthenticated request body must not be read",
    );

    const paidKey = generateKey();
    await writeKey(
      kv,
      await hashKey(paidKey),
      {
        plan: "pro",
        status: "active",
        customer: "cus_1",
        subscription: "sub_1",
        stripe_status: "active",
        created: new Date(clock.t).toISOString(),
        checked_at: clock.t,
      },
      clock.t,
    );
    const bigWatch = chunkedStream(16 * 1024, 10); // 160 KiB > 64 KiB cap
    const tooBig = await handle(
      new Request("https://api.factlot.com/v1/watch/add", {
        method: "POST",
        headers: {
          authorization: `Bearer ${paidKey}`,
          "cf-connecting-ip": "203.0.113.20",
          "content-type": "application/json",
        },
        body: bigWatch.stream,
        duplex: "half",
      } as RequestInit),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(tooBig.status, 413);
    assert.equal(bigWatch.state.cancelled, true);
    assert.ok(bigWatch.state.pulled <= 6);
  });

  it("enforces checkout methods/body caps, OAuth /register & /token caps, reportsRest stream cap, and free-doc clone cap", async () => {
    const { env, kv, inner, clock } = makeEnv();

    // /billing/checkout allows GET only (POST must use /v1/billing/checkout).
    const postPageCheckout = await handle(
      new Request("https://factlot.com/billing/checkout", {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.30" },
        body: JSON.stringify({ plan: "pro" }),
      }),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(postPageCheckout.status, 405);

    // Direct checkoutRoute rejects PUT/DELETE with 405 and >16 KiB POST streams with 413.
    const putCheckout = await checkoutRoute(
      env,
      new Request("https://api.factlot.com/v1/billing/checkout", {
        method: "PUT",
      }),
      new URL("https://api.factlot.com/v1/billing/checkout"),
    );
    assert.equal(putCheckout.status, 405);

    const bigCheckout = chunkedStream(8 * 1024, 5); // 40 KiB > 16 KiB
    const resBigCheckout = await handle(
      new Request("https://api.factlot.com/v1/billing/checkout", {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.30" },
        body: bigCheckout.stream,
        duplex: "half",
      } as RequestInit),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(resBigCheckout.status, 413);
    assert.equal(bigCheckout.state.cancelled, true);

    // OAuth registrationPolicy caps redirect_uri length <= 512, and /register & /token cap body size.
    assert.ok(
      registrationPolicy({
        clientMetadata: {
          redirect_uris: [`https://app.example.com/${"a".repeat(520)}`],
        },
        request: new Request("https://api.factlot.com/register"),
      } as unknown as Parameters<
        typeof registrationPolicy
      >[0])?.description.includes("512"),
    );

    const bigRegister = chunkedStream(16 * 1024, 5); // 80 KiB > 32 KiB
    const reg413 = await handle(
      new Request("https://api.factlot.com/register", {
        method: "POST",
        headers: {
          "cf-connecting-ip": "203.0.113.30",
          "content-type": "application/json",
        },
        body: bigRegister.stream,
        duplex: "half",
      } as RequestInit),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(reg413.status, 413);
    assert.equal(bigRegister.state.cancelled, true);

    const bigToken = chunkedStream(8 * 1024, 5); // 40 KiB > 16 KiB
    const tok413 = await handle(
      new Request("https://api.factlot.com/token", {
        method: "POST",
        headers: {
          "cf-connecting-ip": "203.0.113.30",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: bigToken.stream,
        duplex: "half",
      } as RequestInit),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(tok413.status, 413);
    assert.equal(bigToken.state.cancelled, true);

    // reportsRest streaming body cap without Content-Length.
    const bigReport = chunkedStream(4096, 10);
    const rep413 = await reportsRest(
      new Request("https://api.factlot.com/v1/reports", {
        method: "POST",
        body: bigReport.stream,
        duplex: "half",
      } as RequestInit),
      env,
      { tier: "anonymous", subject: async () => "ipm:test" },
      {
        maxBodyBytes: 8192,
        apiBase: "https://api.factlot.com",
        now: () => clock.t,
      },
    );
    assert.equal(rep413.status, 413);
    assert.equal(bigReport.state.cancelled, true);

    // Free-key document call caps body at 1 MiB before startFreeDocument.
    const freeKey = `fl_free_${"F".repeat(43)}`;
    await kv.put(
      `freekey:${await hashKey(freeKey)}`,
      JSON.stringify({
        tier: "free",
        email_hash: "e".repeat(64),
        created: new Date(clock.t).toISOString(),
      }),
    );
    const bigDoc = chunkedStream(256 * 1024, 8); // 2 MiB > 1 MiB
    const doc413 = await handle(
      new Request("https://api.factlot.com/v1/audit/expense-statement", {
        method: "POST",
        headers: {
          authorization: `Bearer ${freeKey}`,
          "cf-connecting-ip": "203.0.113.31",
          "content-type": "application/json",
        },
        body: bigDoc.stream,
        duplex: "half",
      } as RequestInit),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(doc413.status, 413);
    assert.equal(bigDoc.state.cancelled, true);
  });
});

describe("[M-1] Request-scoped usage waitUntil and fresh KV flushing", () => {
  it("binds waitUntil per request via AsyncLocalStorage and flushes to the latest env.KEYS", async () => {
    const t0 = Date.UTC(2026, 11, 19, 13, 0, 0);
    let resolveTimer: (() => void) | undefined;
    resetUsageForTests({
      now: () => t0,
      sleep: () =>
        new Promise<void>((r) => {
          resolveTimer = r;
        }),
    });

    const { env: env1 } = makeEnv({ USAGE_COUNTERS_ENABLED: "true" });
    const { env: env2, kv: kv2 } = makeEnv({ USAGE_COUNTERS_ENABLED: "true" });
    const tracked1: Promise<unknown>[] = [];
    const tracked2: Promise<unknown>[] = [];

    // First flush happens immediately (wait <= 0) under request 1's waitUntil.
    runWithUsageWaitUntil(
      (p) => tracked1.push(p),
      () => countEvent(env1, "report", ["dcf_summary", "pdf", "pro"]),
    );
    await Promise.all(tracked1);

    // Second event within FLUSH_MS schedules timer under request 2's waitUntil & updates s.kv to env2.KEYS.
    runWithUsageWaitUntil(
      (p) => tracked2.push(p),
      () => countEvent(env2, "report", ["debt_sizing", "xlsx", "team"]),
    );
    assert.equal(tracked2.length, 1);
    resolveTimer?.();
    await Promise.all(tracked2);
    assert.ok([...kv2.data.keys()].some((k) => k.startsWith("usage:v1:")));
  });
});

describe("[M-3] CSRF Origin: null and cross-site Sec-Fetch-Site rejection across form POST endpoints", () => {
  it("rejects Origin: null and cross-site Sec-Fetch-Site while keeping RFC 8058 one-click unsubscribe working", async () => {
    assert.equal(
      isCrossOriginFormPost(
        new Request("https://factlot.com/account", {
          method: "POST",
          headers: { origin: "null" },
        }),
        new URL("https://factlot.com/account"),
      ),
      true,
    );
    assert.equal(
      isCrossOriginFormPost(
        new Request("https://factlot.com/account", {
          method: "POST",
          headers: { "sec-fetch-site": "cross-site" },
        }),
        new URL("https://factlot.com/account"),
      ),
      true,
    );
    assert.equal(
      isCrossOriginFormPost(
        new Request("https://factlot.com/account", { method: "POST" }),
        new URL("https://factlot.com/account"),
      ),
      false,
    );

    const { env, kv, inner, clock } = makeEnv();
    const secret = env.RECOVERY_SIGNING_SECRET!;

    // Seed a valid watch-alert confirmation link so POST reaches the CSRF check in watchConfirmRoute.
    const pendingId = "p".repeat(43);
    const cTok = await confirmToken(secret, pendingId);
    await kv.put(
      `watchconfirm:${pendingId}`,
      JSON.stringify({ subscription: "sub_1", email: "watch@example.com" }),
    );

    const formRoutes: [string, string][] = [
      ["https://factlot.com/account", "key=fl_live_test"],
      ["https://factlot.com/account/recover", "email=buyer%40example.com"],
      ["https://factlot.com/account/recover/fake-token", "action=issue"],
      ["https://factlot.com/account/free-key", "email=dev%40example.com"],
      ["https://factlot.com/account/free-key/fake-token", ""],
      ["https://factlot.com/account/stop", "email=dev%40example.com"],
      ["https://factlot.com/account/lifecycle", "session_id=cs_1"],
      [`https://factlot.com/account/watch-alerts/confirm/${cTok}`, ""],
      ["https://api.factlot.com/authorize", "decision=free"],
    ];

    for (const [target, body] of formRoutes) {
      for (const hdrs of [
        { origin: "null" },
        { "sec-fetch-site": "cross-site" },
      ] as Record<string, string>[]) {
        const res = await handle(
          new Request(target, {
            method: "POST",
            headers: {
              ...hdrs,
              "cf-connecting-ip": "203.0.113.40",
              "content-type": "application/x-www-form-urlencoded",
            },
            body,
          }),
          env,
          inner,
          { now: () => clock.t },
        );
        assert.equal(
          res.status,
          403,
          `expected 403 for ${target} with ${JSON.stringify(hdrs)}`,
        );
      }
    }

    // RFC 8058 mail-client one-click unsubscribe endpoints must remain usable from email clients.
    const lcStop = await stopUrl(env, "a".repeat(64));
    const lcRes = await handle(
      new Request(lcStop, {
        method: "POST",
        headers: {
          origin: "null",
          "cf-connecting-ip": "203.0.113.41",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: "List-Unsubscribe=One-Click",
      }),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(lcRes.status, 200);

    const alertId = "w".repeat(43);
    await kv.put(`watchstop:${alertId}`, "sub_1");
    const wStop = await stopToken(secret, alertId);
    const wRes = await handle(
      new Request(`https://factlot.com/account/watch-alerts/stop/${wStop}`, {
        method: "POST",
        headers: {
          origin: "null",
          "cf-connecting-ip": "203.0.113.41",
        },
      }),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(wRes.status, 200);

    // Every HTML form page rendered by page() MUST send Referrer-Policy: same-origin (never
    // no-referrer, which forces Chrome/Safari/Firefox to send Origin: null on same-origin POSTs).
    const acctGet = await handle(
      new Request("https://factlot.com/account", {
        headers: { "cf-connecting-ip": "203.0.113.42" },
      }),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(acctGet.status, 200);
    assert.equal(acctGet.headers.get("referrer-policy"), "same-origin");
    const paidKey = generateKey();
    await writeKey(
      kv,
      await hashKey(paidKey),
      {
        plan: "pro",
        status: "active",
        customer: "cus_form_1",
        subscription: "sub_form_1",
        stripe_status: "active",
        created: new Date(clock.t).toISOString(),
        checked_at: clock.t,
      },
      clock.t,
    );
    const browserOrigin =
      acctGet.headers.get("referrer-policy") === "no-referrer"
        ? "null"
        : "https://factlot.com";
    const acctPost = await handle(
      new Request("https://factlot.com/account", {
        method: "POST",
        headers: {
          origin: browserOrigin,
          "sec-fetch-site": "same-origin",
          "cf-connecting-ip": "203.0.113.42",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ key: paidKey, action: "view" }).toString(),
      }),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(acctPost.status, 200);
  });
});

describe("[M-4] Malformed Authorization headers on /mcp always return 401 with RFC 9728 WWW-Authenticate", () => {
  it("never silently downgrades malformed Authorization headers on /mcp to anonymous", async () => {
    const { env, inner, clock } = makeEnv();
    const malformedHeaders = [
      `a:b:${"c".repeat(32)}`,
      `Token a:b:${"c".repeat(32)}`,
      "Basic dXNlcjpwYXNz",
      "Bearer",
      "Bearer   ",
      `Token fl_live_${"A".repeat(43)}`,
    ];

    for (const auth of malformedHeaders) {
      const res = await handle(
        new Request("https://api.factlot.com/mcp", {
          method: "POST",
          headers: {
            authorization: auth,
            "cf-connecting-ip": "203.0.113.50",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/list",
            params: {},
          }),
        }),
        env,
        inner,
        { now: () => clock.t },
      );
      assert.equal(res.status, 401, `expected 401 for Authorization: ${auth}`);
      const www = res.headers.get("www-authenticate") ?? "";
      assert.match(www, /^Bearer /);
      assert.match(
        www,
        /resource_metadata="https:\/\/api\.factlot\.com\/\.well-known\/oauth-protected-resource\/mcp"/,
      );
    }
  });
});

describe("[M-6] Constant-time Web Crypto timingSafeEqual helpers", () => {
  it("compares byte arrays and arbitrary strings safely", async () => {
    assert.equal(
      typeof (
        crypto.subtle as typeof crypto.subtle & { timingSafeEqual?: unknown }
      ).timingSafeEqual,
      "function",
    );
    assert.equal(
      timingSafeEqualBytes(
        new Uint8Array([1, 2, 3]),
        new Uint8Array([1, 2, 3]),
      ),
      true,
    );
    assert.equal(
      timingSafeEqualBytes(
        new Uint8Array([1, 2, 3]),
        new Uint8Array([1, 2, 4]),
      ),
      false,
    );
    assert.equal(
      timingSafeEqualBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])),
      false,
    );

    assert.equal(await timingSafeEqualStrings("abc-123", "abc-123"), true);
    assert.equal(await timingSafeEqualStrings("abc-123", "abc-124"), false);
    assert.equal(await timingSafeEqualStrings("abc", "abc-123"), false);
    assert.equal(await timingSafeEqualStrings("", ""), true);
  });
});

describe("[L-1] Per-IP RL_ANON rate limiting on GET token redemption routes", () => {
  it("rate-limits GET /account/recover/<tok>, /account/free-key/<tok>, /account/free-key-delete/<tok>, and /authorize/email/<tok>", async () => {
    for (const url of [
      "https://factlot.com/account/recover/forged.token",
      "https://factlot.com/account/free-key/forged.token",
      "https://factlot.com/account/free-key-delete/forged.token",
      "https://api.factlot.com/authorize/email/forged.token",
    ]) {
      const { env, inner, clock } = makeEnv({}, 2);
      const getOnce = () =>
        handle(
          new Request(url, {
            method: "GET",
            headers: { "cf-connecting-ip": "203.0.113.60" },
          }),
          env,
          inner,
          { now: () => clock.t },
        );
      assert.notEqual((await getOnce()).status, 429, `1st GET ${url}`);
      assert.notEqual((await getOnce()).status, 429, `2nd GET ${url}`);
      assert.equal((await getOnce()).status, 429, `3rd GET ${url} must 429`);
    }
  });
});

describe("[L-2] PDF parse deadline propagation in ingest.ts extractLease", () => {
  it("aborts multi-page PDF parsing with 422 PdfTooSlow when deps.now passes deadline", async () => {
    const doc = await PDFDocument.create();
    const p1 = doc.addPage([612, 792]);
    p1.drawText("Lease page one with tenant and landlord clauses.");
    const p2 = doc.addPage([612, 792]);
    p2.drawText("Lease page two with base rent $15,000 per month.");
    const pdfBytes = await doc.save();
    const b64 = Buffer.from(pdfBytes).toString("base64");

    // Advance the injected clock by 25s after session creation so pdfPages trips PdfTooSlow.
    let t = Date.UTC(2026, 11, 19, 14, 0, 0);
    let reads = 0;
    const now = () => {
      reads += 1;
      if (reads >= 4) t += 25_000;
      return t;
    };

    const ans = await extractLease(
      { ANTHROPIC_API_KEY: "sk-ant-test" },
      { document: { pdf_base64: b64 } },
      async (pages) => ({
        charged: pages,
        quota: {
          used: pages,
          limit: 500,
          remaining: 500 - pages,
          resets_at: "2027-01-01T00:00:00.000Z",
        },
        refund: async () => true,
      }),
      { now, timeoutMs: 5_000 },
    );
    assert.equal(ans.status, 422);
    assert.equal(ans.body.code, "PdfTooSlow");
  });
});

describe("[L-6] HSTS on HTTPS Worker responses and JSON-LD script-breakout escaping", () => {
  it("attaches Strict-Transport-Security on HTTPS responses across router, pages, and property-pages", async () => {
    const { env, inner, clock } = makeEnv();
    const httpsRes = await handle(
      new Request("https://api.factlot.com/v1/plans"),
      env,
      inner,
      { now: () => clock.t },
    );
    assert.equal(
      httpsRes.headers.get("strict-transport-security"),
      "max-age=31536000; includeSubDomains",
    );

    const htmlPage = page("Security", "<p>ok</p>");
    assert.equal(
      htmlPage.headers.get("strict-transport-security"),
      "max-age=31536000; includeSubDomains",
    );

    const propRes = await propertyPagesRoute(
      new Request("https://factlot.com/property/us-48201/001", {
        method: "POST",
      }),
      { ...env, PROPERTY_PAGES_ENABLED: "true" },
      "/property/us-48201/001",
    );
    assert.ok(propRes);
    assert.equal(
      propRes.headers.get("strict-transport-security"),
      "max-age=31536000; includeSubDomains",
    );

    // Static HTML assets from env.ASSETS receive default CSP, X-Frame-Options, and nosniff.
    const assetEnv = {
      ...env,
      ASSETS: {
        fetch: async () =>
          new Response("<!doctype html><html><body>ok</body></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      },
    };
    const staticHome = await handle(
      new Request("https://factlot.com/"),
      assetEnv,
      inner,
      { now: () => clock.t },
    );
    assert.equal(staticHome.status, 200);
    assert.match(
      staticHome.headers.get("content-security-policy") ?? "",
      /default-src 'none'; script-src 'self'/,
    );
    assert.equal(staticHome.headers.get("x-content-type-options"), "nosniff");
    assert.equal(staticHome.headers.get("x-frame-options"), "DENY");

    // Verify scripts/site/build.mjs escapes "<" as "\\u003c" in JSON-LD script blocks.
    const buildSrc = readFileSync(
      new URL("../../../scripts/site/build.mjs", import.meta.url),
      "utf8",
    );
    assert.match(
      buildSrc,
      /JSON\.stringify\(o,\s*null,\s*2\)\.replaceAll\("<",\s*"\\\\u003c"\)/,
    );
  });
});
