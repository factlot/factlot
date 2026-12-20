import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  MAX_EXCHANGE_RESPONSE_BYTES,
  attestationEnabled,
  configureAttestation,
  configureExchange,
  configureRegistryRunner,
  inputShapeIssue,
  publishedAttestationKeys,
  registryAvailable,
  runTool,
  runToolAsync,
  runWithAttestation,
  runWithExchangeCaller,
  runWithExchangeConfig,
  runWithRegistryRunner,
  unknownFields,
  withoutNulls,
} from "./index.ts";

afterEach(() => {
  configureRegistryRunner(undefined);
  configureExchange({});
  configureAttestation(undefined);
});

async function generateEd25519Pem(): Promise<string> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as { privateKey: Parameters<typeof crypto.subtle.exportKey>[1] };
  const pkcs8 = new Uint8Array(
    await crypto.subtle.exportKey("pkcs8", pair.privateKey),
  );
  return `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString("base64")}\n-----END PRIVATE KEY-----`;
}

describe("[M-2] inputShapeIssue, withoutNulls, and unknownFields prototype-pollution hardening", () => {
  it("rejects __proto__ keys at root and nested depths in inputShapeIssue", () => {
    const rootPayload = JSON.parse(
      '{"__proto__":{"polluted":true}}',
    ) as unknown;
    const issue1 = inputShapeIssue(rootPayload);
    assert.ok(issue1);
    assert.match(issue1.message, /"__proto__"/);

    const nestedPayload = JSON.parse(
      '{"items":[{"ok":1},{"__proto__":{"polluted":true}}]}',
    ) as unknown;
    const issue2 = inputShapeIssue(nestedPayload);
    assert.ok(issue2);
    assert.equal(issue2.path, "items.1.__proto__");
    assert.equal(
      ({} as Record<string, unknown>).polluted,
      undefined,
      "Object.prototype must stay untouched",
    );
  });

  it("treats Object.prototype keys as unknown in unknownFields and safe in withoutNulls", () => {
    const schema = {
      type: "object",
      properties: {
        amount: { type: "number" },
        note: { type: "string" },
      },
      required: ["amount"],
      additionalProperties: false,
    };

    const issues = unknownFields(schema, {
      amount: 100,
      constructor: "evil",
      toString: "evil",
      hasOwnProperty: "evil",
    });
    assert.deepEqual(issues.map((i) => i.path).sort(), [
      "constructor",
      "hasOwnProperty",
      "toString",
    ]);

    const payload = JSON.parse(
      '{"amount":100,"note":null,"__proto__":{"polluted":1},"constructor":null}',
    ) as unknown;
    const stripped = withoutNulls(schema, payload) as Record<string, unknown>;
    assert.equal(stripped.amount, 100);
    // Declared optional null field ("note") is stripped; undeclared Object.prototype name
    // ("constructor") is preserved as an own property so unknownFields catches it, and __proto__
    // never mutates stripped's prototype or Object.prototype.
    assert.equal(Object.hasOwn(stripped, "note"), false);
    assert.equal(Object.hasOwn(stripped, "constructor"), true);
    assert.deepEqual(
      unknownFields(schema, stripped)
        .map((i) => i.path)
        .sort(),
      ["__proto__", "constructor"],
    );
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.getPrototypeOf(stripped), Object.prototype);
  });
});

describe("[M-1] Request-scoped AsyncLocalStorage isolation for registry, exchange, and attestation", () => {
  it("isolates concurrent runWithRegistryRunner scopes without clobbering module fallback", async () => {
    configureRegistryRunner(async () => ({
      ok: true,
      result: { source: "global-fallback" },
    }));

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const [resA, resB, resNone, resGlobal] = await Promise.all([
      runWithRegistryRunner(
        async (_name, input) => {
          await sleep(25);
          return { ok: true, result: { scope: "A", input } };
        },
        async () => {
          assert.equal(registryAvailable(), true);
          return runToolAsync("registry_coverage", {});
        },
      ),
      runWithRegistryRunner(
        async (_name, input) => {
          await sleep(5);
          return { ok: true, result: { scope: "B", input } };
        },
        async () => {
          assert.equal(registryAvailable(), true);
          return runToolAsync("registry_coverage", {});
        },
      ),
      runWithRegistryRunner(undefined, async () => {
        await sleep(10);
        return registryAvailable();
      }),
      runToolAsync("registry_coverage", {}),
    ]);

    assert.ok(resA.ok);
    assert.equal((resA.result as { scope: string }).scope, "A");
    assert.ok(resB.ok);
    assert.equal((resB.result as { scope: string }).scope, "B");
    assert.equal(resNone, false);
    assert.ok(resGlobal.ok);
    assert.equal(
      (resGlobal.result as { source: string }).source,
      "global-fallback",
    );
  });

  it("isolates concurrent runWithExchangeConfig and runWithAttestation scopes", async () => {
    const [pemA, pemB] = await Promise.all([
      generateEd25519Pem(),
      generateEd25519Pem(),
    ]);
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const [keysA, keysB, keysOff] = await Promise.all([
      runWithAttestation({ signingKey: pemA, keyId: "kid-alpha" }, async () => {
        await sleep(20);
        assert.equal(attestationEnabled(), true);
        return publishedAttestationKeys();
      }),
      runWithAttestation({ signingKey: pemB, keyId: "kid-beta" }, async () => {
        await sleep(5);
        assert.equal(attestationEnabled(), true);
        return publishedAttestationKeys();
      }),
      runWithAttestation(undefined, async () => {
        await sleep(10);
        assert.equal(attestationEnabled(), false);
        return publishedAttestationKeys();
      }),
    ]);

    assert.equal(keysA[0]?.kid, "kid-alpha");
    assert.equal(keysB[0]?.kid, "kid-beta");
    assert.notEqual(keysA[0]?.x, keysB[0]?.x);
    assert.deepEqual(keysOff, []);

    // Verify concurrent exchange token isolation across overlapping async calls.
    const seenAuth: (string | undefined)[] = [];
    configureExchange({
      fetch: (async (_url: string, init?: RequestInit) => {
        await sleep(10);
        const h = (init?.headers ?? {}) as Record<string, string>;
        seenAuth.push(h.authorization);
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              id: "11111111-2222-3333-4444-555555555555",
              digest: "d".repeat(64),
              package_root: "r".repeat(64),
              status: "sent",
              sandbox: !h.authorization,
              owner_token: "own1",
              counterparty_token: "cnt1",
              reliances_recorded: [],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }) as typeof fetch,
    });

    const verified = runTool("doc_verify_facts", {
      document: {
        pages: ["Tenant's Proportionate Share is 8.00% of Operating Expenses."],
        sha256: "a".repeat(64),
        title: "Synthetic lease",
      },
      as_of: "2026-11-19",
      candidates: [
        {
          predicate: "lease.pro_rata_share",
          value: 0.08,
          quote: "Tenant's Proportionate Share is 8.00%",
          page: 1,
        },
      ],
    });
    assert.ok(verified.ok);
    const facts = (
      verified.result as { verified: { fact: Record<string, unknown> }[] }
    ).verified.map((x) => x.fact);
    const pkgOut = runTool("fact_package_create", {
      facts,
      title: "Synthetic",
      created_at: "2026-11-19T12:00:00Z",
    });
    assert.ok(pkgOut.ok);
    const sendArgs = {
      package: (pkgOut.result as { package: unknown }).package,
      kind: "fact_confirmation",
      title: "Isolation check",
      subject: { label: "Suite 100" },
      from: { organisation: "Org A", person: "Alice" },
      to: { organisation: "Org B", person: "Bob" },
      items: [
        {
          key: "share",
          label: "Share",
          value: "8.00%",
          position: "accept_theirs",
          their_value: "8.00%",
          fact_ids: [facts[0]!.id],
        },
      ],
      approved_by: "Alice",
      approval_confirmed: true,
    };

    const [outWithTok, outNoTok] = await Promise.all([
      runWithExchangeConfig({ token: "secret-tok-1" }, () =>
        runWithExchangeCaller({ accountId: "acct_1" }, () =>
          runToolAsync("fact_package_send", sendArgs),
        ),
      ),
      runWithExchangeConfig({ token: undefined }, () =>
        runWithExchangeCaller({ accountId: "acct_1" }, () =>
          runToolAsync("fact_package_send", sendArgs),
        ),
      ),
    ]);
    assert.ok(outWithTok.ok);
    assert.equal(
      (outWithTok.result as { recorded_as: string }).recorded_as,
      "real",
    );
    assert.ok(outNoTok.ok);
    assert.equal(
      (outNoTok.result as { recorded_as: string }).recorded_as,
      "sandbox",
    );
  });
});

describe("[M-5] Exchange outbound timeout signal and bounded streaming response reader", () => {
  it("attaches AbortSignal.timeout and aborts oversize streaming exchange responses early", async () => {
    let sawSignal = false;
    let chunksPulled = 0;
    let cancelled = false;
    const chunk = new Uint8Array(256 * 1024).fill(0x61); // 256 KiB

    configureExchange({
      fetch: (async (_url: string, init?: RequestInit) => {
        sawSignal = init?.signal instanceof AbortSignal;
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            chunksPulled += 1;
            if (chunksPulled > 20) {
              controller.close();
              return;
            }
            controller.enqueue(chunk);
          },
          cancel() {
            cancelled = true;
          },
        });
        // No Content-Length header: simulates chunked/HTTP2 unbounded response.
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch,
    });

    const out = await runToolAsync("fact_package_status", {
      package_id: "11111111-2222-3333-4444-555555555555",
      token: "tok123",
    });
    assert.equal(sawSignal, true);
    assert.equal(cancelled, true);
    // 2 MiB / 256 KiB = 8 chunks; reader aborts on the 9th chunk instead of pulling all 20.
    assert.ok(
      chunksPulled <= MAX_EXCHANGE_RESPONSE_BYTES / chunk.byteLength + 2,
      `expected early stream abort, pulled ${chunksPulled} chunks`,
    );
    assert.equal(out.ok, false);
    assert.equal(out.error.error, "ExchangeUnavailable");
  });
});
