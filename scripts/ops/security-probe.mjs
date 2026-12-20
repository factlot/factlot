#!/usr/bin/env node
/**
 * Unified Read-Only 4-Origin Production Security Probe (FactLot & FactLease).
 *
 *   npm run ops:security-probe
 *   node scripts/ops/security-probe.mjs --strict --json
 */
import tls from "node:tls";
import { realpathSync } from "node:fs";
import { URL, fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_TARGETS = {
  factlotSite: "https://factlot.com",
  factlotApi: "https://api.factlot.com",
  factlotOs: "https://record.factlot.com",
  factleaseSite: "https://factlease.com",
  factleaseWorkersDev: "https://san-antonio-lease-ledger.raexs4518.workers.dev",
};

const UA = "FactLotSecurityProbe/1.0 (+https://factlot.com; read-only)";

export function inspectTlsHost(hostname, port = 443, timeoutMs = 10_000) {
  return new Promise((resolve) => {
    const sock = tls.connect(
      { host: hostname, port, servername: hostname, rejectUnauthorized: true },
      () => {
        const cert = sock.getPeerCertificate();
        const protocol = sock.getProtocol() || "";
        sock.end();
        const validToMs = cert?.valid_to ? Date.parse(cert.valid_to) : NaN;
        const daysRemaining = Number.isFinite(validToMs)
          ? Math.floor((validToMs - Date.now()) / 86_400_000)
          : -1;
        resolve({
          ok:
            (protocol === "TLSv1.3" || protocol === "TLSv1.2") &&
            daysRemaining > 14,
          protocol,
          daysRemaining,
        });
      },
    );
    sock.setTimeout(timeoutMs, () => {
      sock.destroy();
      resolve({ ok: false, protocol: "timeout", daysRemaining: -1 });
    });
    sock.on("error", (err) => {
      resolve({
        ok: false,
        protocol: `error:${err.message}`,
        daysRemaining: -1,
      });
    });
  });
}

export async function runMultiOriginSecurityProbe(opts = {}) {
  const targets = { ...DEFAULT_TARGETS, ...(opts.targets || {}) };
  const fetchFn = opts.fetchFn || globalThis.fetch;
  const tlsFn = opts.tlsFn || inspectTlsHost;
  const strict = Boolean(opts.strict);
  const results = [];

  const record = (status, check, detail = "") => {
    results.push({ status, check, detail });
  };

  const safeFetch = async (url, init = {}) => {
    return fetchFn(url, {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": UA, ...(init.headers || {}) },
      signal: globalThis.AbortSignal.timeout(opts.timeoutMs || 15_000),
      ...init,
    });
  };

  for (const [label, origin] of [
    ["factlot.com", targets.factlotSite],
    ["api.factlot.com", targets.factlotApi],
    ["record.factlot.com", targets.factlotOs],
    ["factlease.com", targets.factleaseSite],
  ]) {
    const host = new URL(origin).hostname;
    const tlsInfo = await tlsFn(host);
    record(
      tlsInfo.ok ? "PASS" : "FAIL",
      `TLS & cert freshness (${label})`,
      `${tlsInfo.protocol}, ${tlsInfo.daysRemaining}d remaining`,
    );
  }

  for (const [label, url, requireCsp] of [
    ["factlot.com /", `${targets.factlotSite}/`, true],
    [
      "api.factlot.com /.well-known/mcp.json",
      `${targets.factlotApi}/.well-known/mcp.json`,
      false,
    ],
    ["record.factlot.com /health", `${targets.factlotOs}/health`, false],
    ["factlease.com /", `${targets.factleaseSite}/`, true],
  ]) {
    try {
      const res = await safeFetch(url);
      const hsts = res.headers.get("strict-transport-security") || "";
      const nosniff = (
        res.headers.get("x-content-type-options") || ""
      ).toLowerCase();
      const csp = res.headers.get("content-security-policy") || "";
      const maxAge = Number(hsts.match(/max-age=(\d+)/i)?.[1] ?? "0");

      record(
        res.status === 200 ? "PASS" : "FAIL",
        `Reachability (${label})`,
        `HTTP ${res.status}`,
      );
      record(
        maxAge >= 31_536_000 ? "PASS" : "WARN",
        `HSTS >= 1yr (${label})`,
        hsts || "missing",
      );
      record(
        nosniff === "nosniff" ? "PASS" : "WARN",
        `X-Content-Type-Options nosniff (${label})`,
        nosniff || "missing",
      );
      if (requireCsp) {
        record(
          csp.length > 0 ? "PASS" : "FAIL",
          `Content-Security-Policy (${label})`,
          csp.slice(0, 90) || "missing",
        );
      }
    } catch (err) {
      record(
        "FAIL",
        `Reachability (${label})`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  for (const [label, url, allowedStatuses] of [
    [
      "FactLot OS Admin-HQ fail-closed",
      `${targets.factlotOs}/api/v1/admin-hq/overview`,
      [401, 403],
    ],
    [
      "FactLease /ops/visitors.json fail-closed",
      `${targets.factleaseSite}/ops/visitors.json`,
      [401, 403, 503],
    ],
    [
      "FactLot API /internal/usage fail-closed",
      `${targets.factlotApi}/internal/usage`,
      [401, 403, 404, 405, 503],
    ],
  ]) {
    try {
      const res = await safeFetch(url);
      record(
        allowedStatuses.includes(res.status) ? "PASS" : "FAIL",
        label,
        `HTTP ${res.status}`,
      );
    } catch (err) {
      record("FAIL", label, err instanceof Error ? err.message : String(err));
    }
  }

  for (const [label, url] of [
    [
      "api.factlot.com OAuth PRM host-header immunity",
      `${targets.factlotApi}/.well-known/oauth-protected-resource`,
    ],
    [
      "record.factlot.com OAuth PRM host-header immunity",
      `${targets.factlotOs}/.well-known/oauth-protected-resource`,
    ],
  ]) {
    try {
      const res = await safeFetch(url, {
        headers: { "x-forwarded-host": "evil.invalid" },
      });
      const body = await res.text();
      const wwwAuth = res.headers.get("www-authenticate") || "";
      const poisoned =
        body.includes("evil.invalid") || wwwAuth.includes("evil.invalid");
      record(
        !poisoned ? "PASS" : "FAIL",
        label,
        poisoned ? "Reflected evil.invalid!" : `Clean (HTTP ${res.status})`,
      );
    } catch (err) {
      record("FAIL", label, err instanceof Error ? err.message : String(err));
    }
  }

  try {
    const res = await safeFetch(
      `${targets.factlotApi}/authorize?response_type=code&client_id=probe_nonexistent&redirect_uri=${encodeURIComponent("https://127.0.0.1/cb")}&code_challenge=probechallenge&code_challenge_method=plain`,
    );
    record(
      res.status >= 400 && res.status < 500 ? "PASS" : "FAIL",
      "OAuth 2.1 PKCE rejects code_challenge_method=plain",
      `HTTP ${res.status}`,
    );
  } catch (err) {
    record(
      "FAIL",
      "OAuth 2.1 PKCE rejects code_challenge_method=plain",
      err instanceof Error ? err.message : String(err),
    );
  }

  try {
    const res = await safeFetch(
      `${targets.factleaseWorkersDev}/?workers-fallback=1`,
    );
    const loc = res.headers.get("location") || "";
    const locked =
      (res.status === 301 || res.status === 308) &&
      loc.startsWith("https://factlease.com");
    record(
      locked ? "PASS" : "FAIL",
      "FactLease workers.dev ?workers-fallback=1 redirect lock",
      `HTTP ${res.status} -> ${loc || "(no location)"}`,
    );
  } catch (err) {
    record(
      "FAIL",
      "FactLease workers.dev ?workers-fallback=1 redirect lock",
      err instanceof Error ? err.message : String(err),
    );
  }

  for (const [label, origin] of [
    ["factlease.com security.txt", targets.factleaseSite],
    ["factlot.com security.txt", targets.factlotSite],
  ]) {
    try {
      const res = await safeFetch(`${origin}/.well-known/security.txt`);
      if (res.status !== 200) {
        record("WARN", label, `HTTP ${res.status}`);
        continue;
      }
      const txt = await res.text();
      const expStr = txt.match(/^Expires:\s*(.+)$/im)?.[1]?.trim() || "";
      const expMs = expStr ? Date.parse(expStr) : NaN;
      const daysLeft = Number.isFinite(expMs)
        ? Math.floor((expMs - Date.now()) / 86_400_000)
        : -1;
      record(
        daysLeft > 14 ? "PASS" : "FAIL",
        label,
        expStr
          ? `Expires in ${daysLeft}d (${expStr})`
          : "Missing Expires field",
      );
    } catch (err) {
      record("FAIL", label, err instanceof Error ? err.message : String(err));
    }
  }

  const failed = results.filter(
    (r) => r.status === "FAIL" || (strict && r.status === "WARN"),
  );
  return { ok: failed.length === 0, results, failedCount: failed.length };
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entry);
  } catch {
    return import.meta.url === pathToFileURL(entry).href;
  }
}

if (isDirectRun()) {
  const args = process.argv.slice(2);
  const strict = args.includes("--strict");
  const jsonOut = args.includes("--json");
  runMultiOriginSecurityProbe({ strict }).then((summary) => {
    if (jsonOut) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      for (const r of summary.results) {
        console.log(
          `${r.status.padEnd(4)}  ${r.check}${r.detail ? ` — ${r.detail}` : ""}`,
        );
      }
      console.log(
        `\nSummary: ${summary.ok ? "ALL CHECKS PASSED" : `${summary.failedCount} CHECK(S) FAILED`}`,
      );
    }
    process.exit(summary.ok ? 0 : 1);
  });
}
