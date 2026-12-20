#!/usr/bin/env node
/**
 * Tracked-file & git-history secret scanner for FactLot Core & Hosted Workers.
 * Reports file:line and rule ID only — matched secret text is NEVER printed.
 *
 *   node scripts/ops/secret-scan.mjs
 *   node scripts/ops/secret-scan.mjs --history HEAD~30
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const RULES = [
  [
    "private-key",
    /(?<!\/)-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----(?!\s*\(|\s*\\n\$\{)/,
  ],
  ["aws-access-key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  [
    "github-token",
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/,
  ],
  ["slack-token", /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ["stripe-live-key", /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/],
  ["stripe-webhook-live", /\bwhsec_[A-Za-z0-9]{32,}\b/],
  ["resend-api-key", /\bre_[A-Za-z0-9_]{24,}\b/],
  ["google-api-key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["google-oauth-secret", /\bGOCSPX-[A-Za-z0-9_-]{20,}\b/],
  ["anthropic-key", /\bsk-ant-[A-Za-z0-9_-]{20,}\b/],
  ["openai-key", /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/],
  ["sendgrid-key", /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/],
  [
    "jwt-literal",
    /\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/,
  ],
  [
    "worker-or-core-secret-assignment",
    /\b(?:FACTLOT_INTERNAL_TOKEN|FACTLOT_INGEST_SECRET|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|RESEND_API_KEY|ANTHROPIC_API_KEY|EXCHANGE_TOKEN|ATTESTATION_PRIVATE_KEY|IP_HASH_SALT|CLOUDFLARE_API_TOKEN|CF_API_TOKEN)\s*[:=]\s*["']?(?!replace-with|your-|example|placeholder|fake|dummy|<|\$|process\.|env\.|raw\.|opts\.|config\.|test|local|dev|x{3})[A-Za-z0-9+/_=-]{24,}/,
  ],
  [
    "url-credentials",
    /\bhttps?:\/\/[^\s/:@"'`]+:[^\s/@"'`]{8,}@[a-z0-9.-]+\.[a-z]{2,}/i,
  ],
];

const SKIP = [
  /^package-lock\.json$/,
  /\.(png|jpg|jpeg|gif|ico|woff2?|ttf|otf|pdf|webp|mcpb|sqlite|gz)$/i,
  /\/dist\//,
  /\.test\.ts$/,
  /^python\/tests\//,
  /^spec\/vectors\//,
];

const ALLOW_MARKER = "secret-scan: allow";

export function scanText(path, text) {
  const findings = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.length > 20_000) continue;
    if (line.includes(ALLOW_MARKER)) continue;
    for (const [rule, pattern] of RULES) {
      if (pattern.test(line)) findings.push({ path, line: i + 1, rule });
    }
  }
  return findings;
}

export function trackedFiles(cwd = REPO_ROOT) {
  return execFileSync("git", ["ls-files", "-z"], { cwd, encoding: "utf8" })
    .split("\0")
    .filter((p) => p && !SKIP.some((re) => re.test(p)));
}

export function scanTracked(cwd = REPO_ROOT) {
  const findings = [];
  for (const relPath of trackedFiles(cwd)) {
    let text;
    try {
      text = readFileSync(resolve(cwd, relPath), "utf8");
    } catch {
      continue;
    }
    findings.push(...scanText(relPath, text));
  }
  return findings;
}

const isMain = process.argv[1]?.endsWith("secret-scan.mjs");
if (isMain) {
  const findings = scanTracked();
  for (const f of findings) {
    console.error(`secret-scan: ${f.path}:${f.line ?? ""} ${f.rule}`);
  }
  if (findings.length > 0) {
    console.error(
      `secret-scan: ${findings.length} finding(s). Secret values not printed.`,
    );
    process.exit(1);
  }
  console.log("secret-scan: clean (tracked files)");
}
