import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scanTracked } from "./secret-scan.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..", "..");

async function walkNonTestTs(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (
      e.name === "node_modules" ||
      e.name === "dist" ||
      e.name.startsWith(".")
    )
      continue;
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      out.push(...(await walkNonTestTs(full)));
    } else if (
      e.name.endsWith(".ts") &&
      !e.name.endsWith(".test.ts") &&
      !e.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out.sort();
}

describe("Repeatable Defensive Security Invariants (FactLot Core & Workers)", () => {
  it("keeps all git-tracked files free of leaked credentials or private keys", () => {
    const findings = scanTracked(REPO_ROOT);
    assert.deepEqual(
      findings,
      [],
      `Tracked secret-scan findings: ${JSON.stringify(findings)}`,
    );
  });

  it("forbids Math.random() and unbounded .formData() across deploy/ and packages/", async () => {
    const files = [
      ...(await walkNonTestTs(join(REPO_ROOT, "deploy"))),
      ...(await walkNonTestTs(join(REPO_ROOT, "packages"))),
    ];
    const violations: string[] = [];
    for (const f of files) {
      const src = await readFile(f, "utf8");
      const rel = relative(REPO_ROOT, f);
      if (/\bMath\.random\s*\(/.test(src))
        violations.push(`${rel}: Math.random()`);
      if (/\.formData\s*\(/.test(src)) violations.push(`${rel}: .formData()`);
    }
    assert.deepEqual(
      violations,
      [],
      `Forbidden runtime calls: ${violations.join(", ")}`,
    );
  });

  it("forbids manual charCodeAt XOR secret loops and Origin: null CSRF exemptions in Cloudflare Worker", async () => {
    const cfFiles = await walkNonTestTs(
      join(REPO_ROOT, "deploy", "cloudflare", "src"),
    );
    const violations: string[] = [];
    for (const f of cfFiles) {
      const src = await readFile(f, "utf8");
      const rel = relative(REPO_ROOT, f);
      if (/charCodeAt\([^)]*\)\s*\^\s*[a-zA-Z0-9_.]+\.charCodeAt/.test(src)) {
        violations.push(
          `${rel}: manual charCodeAt XOR loop (use timingSafeEqualStrings)`,
        );
      }
      if (/origin\s*!==\s*["']null["']/.test(src)) {
        violations.push(`${rel}: Origin: null CSRF exemption`);
      }
    }
    assert.deepEqual(violations, [], violations.join("; "));
  });

  it("requires PDFString.of(/URI) link annotations to wrap URLs with escapePdfString", async () => {
    for (const rel of [
      "packages/reports/src/pdf.ts",
      "packages/reports/src/institutional.ts",
    ]) {
      const src = await readFile(join(REPO_ROOT, rel), "utf8");
      for (const m of src.matchAll(/URI:\s*PDFString\.of\(([^)]+)\)/g)) {
        assert.ok(
          m[1]!.includes("escapePdfString"),
          `${rel} passes unescaped URI to PDFString.of(${m[1]})`,
        );
      }
    }
  });

  it("preserves __proto__ rejection and bounded UsageMeter bucket guards", async () => {
    const limitsTs = await readFile(
      join(REPO_ROOT, "packages/tools/src/limits.ts"),
      "utf8",
    );
    const corePy = await readFile(
      join(REPO_ROOT, "python/src/factlot/_core.py"),
      "utf8",
    );
    const serverUsage = await readFile(
      join(REPO_ROOT, "packages/server/src/usage.ts"),
      "utf8",
    );
    assert.ok(
      limitsTs.includes('"__proto__"'),
      "limits.ts must reject __proto__",
    );
    assert.ok(
      corePy.includes('"__proto__"'),
      "python _core.py must reject __proto__",
    );
    assert.ok(
      serverUsage.includes("MAX_TOOL_KEYS_PER_BUCKET"),
      "server usage.ts must cap tool key cardinality",
    );
    assert.ok(
      serverUsage.includes("Object.defineProperty"),
      "server usage.ts must populate outputs safely",
    );
  });
});
