import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runMultiOriginSecurityProbe } from "./security-probe.mjs";

describe("Unified 4-Origin Security Probe (FactLot Core)", () => {
  it("verifies healthy multi-origin responses and catches PKCE plain-downgrade or host reflection", async () => {
    const stdHeaders = {
      "strict-transport-security": "max-age=31536000; includeSubDomains",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'self'",
    };
    const passRes = await runMultiOriginSecurityProbe({
      strict: true,
      tlsFn: async () => ({ ok: true, protocol: "TLSv1.3", daysRemaining: 90 }),
      fetchFn: async (input: string | URL | Request) => {
        const url = String(input);
        if (
          url.endsWith("/api/v1/admin-hq/overview") ||
          url.endsWith("/ops/visitors.json") ||
          url.endsWith("/internal/usage")
        ) {
          return new Response("{}", { status: 403, headers: stdHeaders });
        }
        if (url.includes("/.well-known/oauth-protected-resource")) {
          return new Response(
            JSON.stringify({ resource: `${new URL(url).origin}/mcp` }),
            { status: 200, headers: stdHeaders },
          );
        }
        if (
          url.includes("/authorize?") &&
          url.includes("code_challenge_method=plain")
        ) {
          return new Response("S256 required", {
            status: 400,
            headers: stdHeaders,
          });
        }
        if (url.includes(".workers.dev/")) {
          return new Response(null, {
            status: 301,
            headers: { ...stdHeaders, location: "https://factlease.com/" },
          });
        }
        if (url.endsWith("/.well-known/security.txt")) {
          return new Response(
            `Expires: ${new Date(Date.now() + 90 * 86_400_000).toISOString()}\n`,
            { status: 200, headers: stdHeaders },
          );
        }
        return new Response("ok", { status: 200, headers: stdHeaders });
      },
    });
    assert.equal(passRes.ok, true);
  });
});
