#!/usr/bin/env node
// Builds factlot.com into one folder: copies site/ (without its notes and anything named _*) and renders
// the pages generated from the tool catalog and the shared vectors. Every number on a generated
// page is computed here by the built packages and checked against a vector case, and the build
// fails on a broken internal link, an external script or stylesheet, or JSON-LD that does not parse.
//
//   npm run build && node scripts/site/build.mjs [outDir]   (default deploy/cloudflare/public)
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { transformSync } from "esbuild";

import {
  countyBody,
  countyDescription,
  countyTitle,
  exampleBody,
  exampleDescription,
  exampleTitle,
  otherDistrictsTable,
  valueCountyCount,
  hubExampleLinks,
  countWord,
  hubHostedTable,
  hubRollSentence,
  hubCountyLinks,
  hubReadouts,
  countyReadouts,
  texasMap,
} from "./texas-pages.mjs";
import {
  paidToolsOf,
  restReference,
  restReferenceHtml,
  restReferenceJson,
  vectorInputs,
} from "./rest-reference.mjs";
import {
  connectBody,
  connectData,
  connectFigure,
  connectJson,
} from "./connect.mjs";
import {
  HOME_CONNECT,
  connectTile,
  coveragePreview,
  factCard,
  flowTall,
  flowWide,
  platSvg,
  texasSoftwareSentence,
} from "./home.mjs";
import {
  buildCoverageCatalog,
  loadSourceConfigs,
} from "./coverage-catalog.mjs";
import {
  hostedMarkets,
  marketBody,
  marketCard,
  marketDescription,
  marketLinks,
  marketTitle,
  sourceNotices,
} from "./market-pages.mjs";
import {
  fieldsLead,
  hostedFieldsTable,
  placeFieldsText,
  servedFields,
} from "./fields.mjs";
import {
  CONTACT,
  OPERATOR,
  headLinks,
  siteFooter,
  siteHeader,
} from "./shell.mjs";
import { siteProblems } from "./link-check.mjs";
import { published } from "./site-files.mjs";
import { miniMapSvg, texasOverviewSvg } from "./coverage-maps.mjs";
import {
  indexBody,
  indexDescription,
  indexTitle,
  loadStories,
  storyBody,
  storyPath,
  storyTitle,
} from "./stories.mjs";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const out = path.resolve(
  process.argv[2] ?? path.join(root, "deploy/cloudflare/public"),
);
const SITE = "https://factlot.com";
const REPO = "https://github.com/factlot/factlot";
const TODAY = new Date().toISOString().slice(0, 10);

const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const readJson = (rel) => JSON.parse(read(rel));
const { runTool, tools: toolSpecs } = await import(
  pathToFileURL(path.join(root, "packages/tools/dist/index.js")).href
);
const { ReportRequest, reportRequestJsonSchema } = await import(
  pathToFileURL(path.join(root, "packages/reports/dist/index.js")).href
);

const VERSION = readJson("packages/mcp/package.json").version;
const catalog = readJson("spec/schemas/tools.json");
const tools = Array.isArray(catalog) ? catalog : catalog.tools;
const toolByName = new Map(tools.map((t) => [t.name, t]));
const calcTools = tools.filter((t) => t.name.startsWith("calc_"));

// Data stories (docs/data-stories.md): verified story files under site/_data/stories. With none, the
// /data/ section is not built and not linked. FACTLOT_STORIES_DIR points the build at another folder (tests).
const stories = loadStories(
  process.env.FACTLOT_STORIES_DIR
    ? path.resolve(process.env.FACTLOT_STORIES_DIR)
    : path.join(root, "site/_data/stories"),
);

const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** Last commit date of any of the files (YYYY-MM-DD), or today for uncommitted work. */
function lastmod(files) {
  const dirty = execFileSync("git", ["status", "--porcelain", "--", ...files], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  if (dirty) return TODAY;
  const d = execFileSync("git", ["log", "-1", "--format=%cs", "--", ...files], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  return d || TODAY;
}

// Plan facts from site/_data/plans.json (scripts/site/gen-plans.ts writes it from deploy/cloudflare/src/plans.ts):
// what needs a Pro or Team key, how a lookup is counted, prices and the checkout links /v1/plans gives. The
// pricing, home, MCP and Try pages state them through these {{PLAN_*}} placeholders, so none of them can drift.
const plansData = readJson("site/_data/plans.json");
/** Escaped text with each snake_case identifier (registry_get, as_of, registry_*) as code. */
const codeify = (text) =>
  esc(text).replace(
    /\bregistry_\*|\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g,
    (m) => `<code>${m}</code>`,
  );
const proPlan = plansData.paid.find((p) => p.id === "pro");
const teamPlan = plansData.paid.find((p) => p.id === "team");
const grouped = (v) => v.toLocaleString("en-US");
// The paid-only entries as a list: the sentence's own opening, then one item per entry with what
// Free gets instead. The sentence must be exactly its entries, so the list cannot say otherwise.
const paidOnlyLead = plansData.paid_only_text.split(": ")[0];
{
  const whats = plansData.paid_only.map((f) => f.what);
  if (
    plansData.paid_only_text !==
    `${paidOnlyLead}: ${whats.slice(0, -1).join("; ")}; and ${whats.at(-1)}.`
  )
    throw new Error("plans.json: paid_only_text is not its paid_only entries");
}
const PLAN_VARS = {
  PLAN_PAID_ONLY_LEAD: esc(paidOnlyLead),
  PLAN_PAID_ONLY_LIST: `<ul class="paid-only">
${plansData.paid_only.map((f) => `<li>${codeify(f.what)}<br /><span class="small">Free: ${codeify(f.free)}</span></li>`).join("\n")}
</ul>`,
  PLAN_FREE_RPM: grouped(plansData.free.requests_per_minute),
  PLAN_FREE_LOOKUPS_DAY: grouped(plansData.free.registry_lookups_per_day),
  PLAN_FREE_REPORTS: grouped(plansData.free.reports_per_month),
  PLAN_PRO_KEYS: grouped(proPlan.keys),
  PLAN_PRO_RPM: grouped(proPlan.requests_per_minute),
  PLAN_PRO_LOOKUPS: grouped(proPlan.registry_lookups_per_month),
  PLAN_PRO_REPORTS: grouped(proPlan.reports_per_month),
  PLAN_TEAM_MONTHLY_USD: String(teamPlan.usd_per_month),
  PLAN_TEAM_KEYS: grouped(teamPlan.keys),
  PLAN_TEAM_RPM: grouped(teamPlan.requests_per_minute),
  PLAN_TEAM_LOOKUPS: grouped(teamPlan.registry_lookups_per_month),
  PLAN_TEAM_REPORTS: grouped(teamPlan.reports_per_month),
  PLAN_PAID_ONLY: codeify(plansData.paid_only_text),
  PLAN_LOOKUP_COUNTED: codeify(plansData.lookup_counted),
  PLAN_LOOKUP_RULE: codeify(plansData.lookup_rule),
  PLAN_FREE_KEY_NOTE: esc(plansData.free.free_key_note),
  PLAN_PRO_MONTHLY_USD: String(proPlan.usd_per_month),
  PLAN_PRO_YEARLY_USD: String(proPlan.usd_per_year),
  PLAN_CHECKOUT_PRO: esc(plansData.checkout.pro),
  PLAN_CHECKOUT_PRO_YEARLY: esc(plansData.checkout.pro_yearly),
  PLAN_CHECKOUT_TEAM: esc(plansData.checkout.team),
};

function fill(template, vars) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => {
    if (!(k in vars)) throw new Error(`no value for ${m}`);
    return vars[k];
  });
}

const text = (html) =>
  html
    .replace(/<[^>]+>/g, "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The body with an id on every h2 (a heading without one gets its words, lower-cased and
 * hyphenated), and the sections for the contents list: [id, text] of each h2 that is not a
 * card's or a boxed panel's heading.
 */
function sections(body) {
  const taken = new Set([...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const list = [];
  const out = body.replace(
    /<h2\b([^>]*)>([\s\S]*?)<\/h2>/g,
    (whole, attrs, inner, offset) => {
      const before = body.slice(0, offset).trimEnd();
      if (/<article class="[^"]*">$/.test(before)) return whole;
      let id = /\bid="([^"]+)"/.exec(attrs)?.[1];
      if (!id) {
        const base =
          text(inner)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") || "section";
        id = base;
        for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
        taken.add(id);
        attrs += ` id="${id}"`;
      }
      // A boxed section's heading: the contents list points at the box.
      const box = /<section class="[^"]*" id="([^"]+)"[^>]*>$/.exec(before);
      list.push([box ? box[1] : id, text(inner)]);
      return `<h2${attrs}>${inner}</h2>`;
    },
  );
  return { body: out, list };
}

/**
 * A table marked `stack` becomes one box per row on a phone, so each cell takes its column's
 * heading as `data-label` (the row's own heading is the first column).
 */
function labelCells(table) {
  const heads = [
    ...(/<thead>[\s\S]*?<\/thead>/.exec(table)?.[0] ?? "").matchAll(
      /<th\b[^>]*>([\s\S]*?)<\/th>/g,
    ),
  ].map((m) => text(m[1]));
  return table.replace(/<tr>([\s\S]*?)<\/tr>/g, (row, cells) => {
    let i = /<th\b/.test(cells) ? 1 : 0;
    return `<tr>${cells.replace(/<td\b/g, () => `<td data-label="${esc(heads[i++] ?? "")}"`)}</tr>`;
  });
}

/**
 * Every table in a box: one it can scroll in, so a wide table never widens the page, or, for a
 * table marked `stack`, one that lets its rows stand as boxes on a phone.
 */
const boxTables = (body) =>
  body.replace(/<table\b[\s\S]*?<\/table>/g, (table, offset) =>
    /<div class="(?:covscroll|tablewrap)[^"]*">$/.test(
      body.slice(0, offset).trimEnd(),
    )
      ? table
      : /^<table class="stack"/.test(table)
        ? `<div class="tablewrap stacks">${labelCells(table)}</div>`
        : `<div class="tablewrap">${table}</div>`,
  );

/**
 * A page. `lead`: HTML under the title (a page type's own figures). `figure`: HTML beside the
 * title on a wide screen and under it on a narrow one (a map, a fact card, a specification).
 * Both say only what the page's body says. `contents`: false leaves out the "On this page" list
 * (a page whose body needs the full width).
 */
function layout({
  urlPath,
  title,
  description,
  h1,
  body,
  crumbs,
  jsonld = [],
  scripts = [],
  lead = "",
  figure = "",
  contents = true,
}) {
  const url = SITE + urlPath;
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [["/", "FactLot"], ...crumbs].map(([p, name], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: SITE + p,
    })),
  };
  const ld = [breadcrumb, ...jsonld]
    .map(
      (o) =>
        `<script type="application/ld+json">\n${JSON.stringify(o, null, 2).replaceAll("<", "\\u003c")}\n</script>`,
    )
    .join("\n");
  const crumbHtml = [["/", "FactLot"], ...crumbs.slice(0, -1)]
    .map(([p, name]) => `<a href="${p}">${esc(name)}</a>`)
    .concat(esc(crumbs.at(-1)[1]))
    .join(" › ");
  const { body: withIds, list } = sections(body);
  const toc =
    contents && list.length >= 3
      ? `<nav class="toc" aria-label="On this page">
<p>On this page</p>
<ol>
${list.map(([id, label]) => `<li><a href="#${id}">${esc(label)}</a></li>`).join("\n")}
</ol>
</nav>
`
      : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${url}" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="icon" href="/icon-48.png" sizes="48x48" type="image/png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="FactLot" />
<meta property="og:url" content="${url}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:image" content="${SITE}/social-preview.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${esc(title)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${SITE}/social-preview.png" />
${headLinks()}
<link rel="stylesheet" href="/styles.css" />
${ld}
${[...new Set(["/try/telemetry.js", ...scripts])].map((src) => `<script src="${src}" defer></script>`).join("\n")}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${siteHeader({ current: urlPath })}
<main id="main">
<section aria-labelledby="page-title">
<div class="wrap doc${toc ? " has-toc" : ""}">
<header class="doc-head${figure ? " has-figure" : ""}">
<div class="doc-title">
<p class="small breadcrumbs">${crumbHtml}</p>
<h1 id="page-title">${esc(h1)}</h1>
${lead}
</div>
${figure ? `<div class="doc-figure">\n${figure}\n</div>` : ""}
</header>
<div class="doc-body">
${boxTables(withIds)}
</div>
${toc}</div>
</section>
</main>
${siteFooter({ stories: stories.length > 0 })}
</body>
</html>
`;
}

/** A specification plate: [label, html] rows, set like a title block on a drawing. */
const spec = (rows) => `<dl class="spec">
${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("\n")}
</dl>`;

const pages = []; // { urlPath, html, sources }
// The Worker strips trailing slashes and answers these paths itself on every host
// (deploy/cloudflare/src/router.ts), so a page there would never be served.
const WORKER_PATHS = [
  "/mcp",
  "/openapi.json",
  "/openapi-3.0.json",
  "/health",
  "/v1",
  "/billing",
  // The withdrawn website lookup: the Worker sends /try/ and /lookup/ to /coverage/.
  "/lookup",
  "/try",
];
const workerPath = (p) =>
  WORKER_PATHS.some((w) => p === w || p.startsWith(`${w}/`));
function addPage(page, sources) {
  const p = page.urlPath.replace(/\/+$/, "");
  if (workerPath(p))
    throw new Error(
      `${page.urlPath} is a path the Worker answers itself; pick another`,
    );
  pages.push({
    urlPath: page.urlPath,
    html: layout(page),
    sources,
    lastmod: page.lastmod,
  });
}

// --- values, steps and vector checks -------------------------------------------------------

function at(obj, dotted) {
  return dotted
    .split(".")
    .reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** A vector's expected number is rounded; accept anything within half a unit of its last digit. */
function matches(actual, expected) {
  if (typeof expected === "number") {
    if (typeof actual !== "number") return false;
    const decimals = (String(expected).split(".")[1] ?? "").length;
    return Math.abs(actual - expected) <= 0.5 * 10 ** -decimals + 1e-9;
  }
  if (expected === null) return actual == null;
  return JSON.stringify(actual) === JSON.stringify(expected);
}

function run(toolName, input, expect, label) {
  const r = runTool(toolName, input);
  if (!r.ok)
    throw new Error(
      `${label}: ${toolName} failed: ${JSON.stringify(r).slice(0, 300)}`,
    );
  for (const [k, v] of Object.entries(expect ?? {})) {
    if (!matches(at(r.result, k), v))
      throw new Error(
        `${label}: ${k} = ${JSON.stringify(at(r.result, k))}, vector says ${JSON.stringify(v)}`,
      );
  }
  return r.result;
}

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const num = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });

function fmt(value, unit) {
  if (typeof value === "number") {
    if (unit === "USD") return usd.format(value);
    if (unit === "%" || unit === "percent") return `${num.format(value)}%`;
    return unit ? `${num.format(value)} ${esc(unit)}` : num.format(value);
  }
  if (typeof value === "string") return esc(value);
  if (typeof value === "boolean") return value ? "yes" : "no";
  return `<code>${esc(JSON.stringify(value))}</code>`;
}

function valueTable(value) {
  const rows = Object.entries(value).filter(
    ([, v]) =>
      v === null ||
      typeof v !== "object" ||
      (Array.isArray(v) &&
        v.length <= 4 &&
        v.every((x) => typeof x !== "object")),
  );
  if (!rows.length) return "";
  return `<table>
<caption class="visually-hidden">Result values</caption>
<thead><tr><th scope="col">Result</th><th scope="col">Value</th></tr></thead>
<tbody>
${rows.map(([k, v]) => `<tr><th scope="row"><code>${esc(k)}</code></th><td>${v === null ? "none" : fmt(v)}</td></tr>`).join("\n")}
</tbody>
</table>`;
}

const MAX_STEPS = 40;
function stepsTable(steps) {
  const shown = steps.slice(0, MAX_STEPS);
  return `<table>
<caption class="visually-hidden">Audit trail</caption>
<thead><tr><th scope="col">Step</th><th scope="col">Value</th><th scope="col">Formula</th></tr></thead>
<tbody>
${shown.map((s) => `<tr><th scope="row">${esc(s.label)}</th><td>${fmt(s.value, s.unit)}</td><td>${s.formula ? `<code>${esc(s.formula)}</code>` : ""}</td></tr>`).join("\n")}
</tbody>
</table>${steps.length > MAX_STEPS ? `\n<p class="small">First ${MAX_STEPS} of ${steps.length} steps shown; the tool returns all of them.</p>` : ""}`;
}

let txRule; // the verified Texas rule's metadata, set when its page is built

// --- /mcp-server/ ---------------------------------------------------------------------------------

addPage(
  {
    urlPath: "/mcp-server/",
    title: "Commercial real estate MCP server | FactLot",
    description:
      "FactLot's hosted MCP server gives AI agents CRE calculators with audit trails, lease document verification, property IDs and cited public-record facts. No API key.",
    h1: "Commercial real estate MCP server",
    crumbs: [["/mcp-server/", "MCP server"]],
    figure: `${spec([
      ["Remote URL", "<code>https://api.factlot.com/mcp</code>"],
      ["Transport", "Streamable HTTP, stateless"],
      ["Registry name", "<code>com.factlot/factlot</code>"],
    ])}
<ul class="families" aria-label="Tool families">
${["calc_*", "doc_*", "id_*", "fact_*", "rules_*", "registry_*", "report_create", "search", "fetch", "schema_get"].map((f) => `<li><code>${f}</code></li>`).join("\n")}
</ul>`,
    body: fill(read("site/_content/mcp.html"), { VERSION, ...PLAN_VARS }),
    scripts: ["/try/freekey.js"],
  },
  ["site/_content/mcp.html", "site/try/freekey.js", "site/_data/plans.json"],
);

// --- /connect/ and /connect.json ---------------------------------------------------------------
// Both come from site/_data/connect.json (scripts/site/connect.mjs), so they cannot drift.

const connectRaw = readJson("site/_data/connect.json");
// The REST reference on /connect/ and in /connect.json (scripts/site/rest-reference.mjs).
const restEntries = restReference(readJson("site/_data/rest-reference.json"), {
  catalog: tools,
  reportSchema: reportRequestJsonSchema(),
  vectors: (tool) => vectorInputs(root, tool),
  paidTools: paidToolsOf(readJson("site/_data/plans.json").paid_only),
  validate: (tool, body) => {
    const schema =
      tool === "report_create"
        ? ReportRequest
        : toolSpecs.find((t) => t.name === tool)?.input;
    const r = schema?.safeParse(body);
    return !r ? "no schema" : r.success ? undefined : r.error.message;
  },
});
addPage(
  {
    urlPath: "/connect/",
    title:
      "Connect FactLot to Claude, ChatGPT, Gemini, Copilot and other AI clients | FactLot",
    description:
      "How to connect FactLot's hosted MCP server to Claude, ChatGPT, Gemini, Microsoft Copilot Studio, Amazon Bedrock, Cursor, VS Code, Windsurf, Zed and agent frameworks: the URL, command or config to paste, and whether a key is needed.",
    h1: "Connect FactLot to your AI client",
    crumbs: [["/connect/", "Connect"]],
    figure: connectFigure(connectRaw, VERSION),
    body: connectBody(connectRaw, VERSION) + restReferenceHtml(restEntries),
  },
  [
    "site/_content/mcp.html",
    "site/_data/connect.json",
    "scripts/site/connect.mjs",
    "site/_data/rest-reference.json",
    "scripts/site/rest-reference.mjs",
    "spec/schemas/tools.json",
  ],
);

// --- /pricing/ ------------------------------------------------------------------------------------
// The plan numbers are written in the fragment; site.test.ts checks them against
// deploy/cloudflare/src/plans.ts, so the page cannot drift from what the Worker enforces.

addPage(
  {
    urlPath: "/pricing/",
    title: "Pricing: hosted plans and registry lookups | FactLot",
    description:
      "FactLot's hosted API: Free, Pro ($49 a month or $490 a year) and Team ($599 a month). What each plan includes, request rates, registry lookups, reports, what counts as a lookup, and how to cancel.",
    h1: "Pricing",
    crumbs: [["/pricing/", "Pricing"]],
    body: fill(read("site/_content/pricing.html"), {
      REPO,
      ...PLAN_VARS,
      // The hosted Texas counties, in words, from hosted.json (the pack's manifest).
      TX_COUNTY_COUNT_CAP: (() => {
        const w = countWord(
          readJson("site/_data/hosted.json").counties.filter(
            (c) => c.state === "TX",
          ).length,
        );
        return w.charAt(0).toUpperCase() + w.slice(1);
      })(),
    }),
    scripts: ["/try/freekey.js"],
  },
  [
    "site/_content/pricing.html",
    "deploy/cloudflare/src/plans.ts",
    "site/_data/plans.json",
    "site/_data/hosted.json",
    "site/try/freekey.js",
  ],
);

// --- calculators ---------------------------------------------------------------------------

const manifest = readJson("site/_content/calculators/manifest.json");
const bySlug = new Map(manifest.map((m) => [m.slug, m]));

for (const m of manifest) {
  const tool = toolByName.get(m.tool);
  if (!tool)
    throw new Error(`calculators/${m.slug}: no tool ${m.tool} in tools.json`);
  const vectorRel = `spec/vectors/calc/${m.vector_file}`;
  const vector = readJson(vectorRel);
  const kase = vector.cases.find((c) => c.name === m.example_case);
  if (!kase)
    throw new Error(
      `calculators/${m.slug}: no case "${m.example_case}" in ${vectorRel}`,
    );
  const result = run(m.tool, kase.input, kase.expect, `calculators/${m.slug}`);
  const fragmentRel = `site/_content/calculators/${m.slug}.html`;
  const formulaId = `${tool.formula.id}@${tool.formula.version}`;
  const body = JSON.stringify(kase.input);
  const curlBody = body.length <= 1200 ? `-d '${body}'` : "-d @input.json";
  const workbook = m.workbook
    ? `<h2 id="excel">Check it in Excel</h2>
<p>The <a href="${REPO}/blob/main/examples/reconciliation/${encodeURIComponent(m.workbook)}">${esc(m.workbook)}</a> workbook recomputes this calculator with live Excel formulas beside FactLot's numbers and a difference column. Its inputs are synthetic; the <a href="${REPO}/blob/main/examples/reconciliation/README.md">reconciliation guide</a> explains each sheet.</p>`
    : "";
  if (
    m.workbook &&
    !fs.existsSync(path.join(root, "examples/reconciliation", m.workbook))
  )
    throw new Error(`calculators/${m.slug}: workbook ${m.workbook} not found`);
  const related = m.related
    .map((s) => {
      const r = bySlug.get(s);
      if (!r)
        throw new Error(`calculators/${m.slug}: related ${s} is not a page`);
      return `<li><a href="/calculators/${s}/">${esc(r.h1)}</a></li>`;
    })
    .join("\n");
  const warnings = result.warnings?.length
    ? `<h3>Warnings</h3>\n<ul>\n${result.warnings.map((w) => `<li>${esc(typeof w === "string" ? w : (w.message ?? JSON.stringify(w)))}</li>`).join("\n")}\n</ul>`
    : "";
  addPage(
    {
      urlPath: `/calculators/${m.slug}/`,
      title: `${m.title} | FactLot`,
      description: m.description,
      h1: m.h1,
      crumbs: [
        ["/calculators/", "Calculators"],
        [`/calculators/${m.slug}/`, m.title],
      ],
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: `${m.h1} — FactLot`,
          description: m.description,
          url: `${SITE}/calculators/${m.slug}/`,
          applicationCategory: "FinanceApplication",
          operatingSystem: "Web, MCP, REST API, Python",
          isAccessibleForFree: true,
          provider: { "@id": `${SITE}/#organization` },
        },
        ...(m.slug === "texas-unequal-appraisal"
          ? [
              {
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: [
                  {
                    "@type": "Question",
                    name: "Is there a free online Houston (HCAD) unequal appraisal calculator for commercial property?",
                    acceptedAnswer: {
                      "@type": "Answer",
                      text: "Yes. FactLot provides a free, deterministic Texas Tax Code §41.43(b)(3) and §42.26(a)(3) unequal-appraisal calculator in the browser, via REST API, and via MCP. Enter your subject parcel's HCAD appraised value and improvement SF along with 5 or more adjusted comparable parcels to compute the statutory median $/SF, target equalized value, and a printable 1-page audit trail.",
                    },
                  },
                  {
                    "@type": "Question",
                    name: "How do you calculate unequal appraisal value under Texas Tax Code §42.26(a)(3)?",
                    acceptedAnswer: {
                      "@type": "Answer",
                      text: "Normalize comparable commercial properties to appraised value per square foot ($/SF) from the appraisal district roll (such as HCAD), apply documented percentage or dollar adjustments for material differences, take the median adjusted $/SF across the comparable set, and multiply that median $/SF by your subject building's square footage to compute the equalized target value.",
                    },
                  },
                  {
                    "@type": "Question",
                    name: "What is the Harris County (HCAD) commercial property tax protest deadline?",
                    acceptedAnswer: {
                      "@type": "Answer",
                      text: "Under Texas Tax Code §41.44, the standard protest deadline is May 15 or 30 days after the appraisal district mails your notice of appraised value, whichever is later (adjusted to the next business day if it falls on a weekend or legal holiday). Always check 'Value is unequal as compared to other properties' when filing via HCAD iFile or Form 50-132.",
                    },
                  },
                  {
                    "@type": "Question",
                    name: "Should I use HCAD gross building area or BOMA rentable SF in an unequal appraisal grid?",
                    acceptedAnswer: {
                      "@type": "Answer",
                      text: "Use a consistent area basis across the subject and every comparable. HCAD real_acct.txt reports tax-roll gross improvement area (which can include structured parking garages on major Houston towers). Mixing gross building area on one parcel with BOMA office RSF on another distorts per-SF equity comparisons.",
                    },
                  },
                ],
              },
            ]
          : m.slug === "net-effective-rent"
            ? [
                {
                  "@context": "https://schema.org",
                  "@type": "FAQPage",
                  mainEntity: [
                    {
                      "@type": "Question",
                      name: "How do you calculate commercial Net Effective Rent (NER) with TI and free rent?",
                      acceptedAnswer: {
                        "@type": "Answer",
                        text: "Discount the tenant's base rent cash flows (including escalations and free-rent abatement months) minus landlord concessions (tenant improvement allowances and leasing commissions) to present value, then amortize over the lease term. FactLot computes both straight-line and PV-based NER with a full step-by-step audit trail.",
                      },
                    },
                    {
                      "@type": "Question",
                      name: "How do NNN and Full-Service Gross (FSG) leases compare in Houston commercial real estate?",
                      acceptedAnswer: {
                        "@type": "Answer",
                        text: "In Houston NNN leases (common in retail, industrial, and many suburban offices), the tenant pays base rent plus property taxes, insurance, and CAM directly ($6–$14+/SF/yr depending on asset class and ISD/MUD tax stack). In Full-Service Gross (FSG) office towers (Downtown CBD & Galleria Class A), base-year operating expenses are bundled into the stated rent.",
                      },
                    },
                  ],
                },
              ]
            : m.slug === "cam-reconciliation"
              ? [
                  {
                    "@context": "https://schema.org",
                    "@type": "FAQPage",
                    mainEntity: [
                      {
                        "@type": "Question",
                        name: "What is a 95% gross-up in commercial CAM reconciliation?",
                        acceptedAnswer: {
                          "@type": "Answer",
                          text: "A 95% gross-up adjusts variable building operating expenses (such as janitorial, utilities, and management fees) to what they would have been at 95% occupancy so tenants in a partially vacant building pay their fair pro-rata share of variable costs rather than fixed building vacancy.",
                        },
                      },
                      {
                        "@type": "Question",
                        name: "What is the difference between a cumulative and non-cumulative CAM cap?",
                        acceptedAnswer: {
                          "@type": "Answer",
                          text: "A non-cumulative cap limits controllable operating expense growth to a fixed annual percentage over the prior year's actual expense, while a cumulative cap compounds the ceiling from the base year so unused cap headroom from low-inflation years carries forward.",
                        },
                      },
                    ],
                  },
                ]
              : m.slug === "direct-capitalization"
                ? [
                    {
                      "@context": "https://schema.org",
                      "@type": "FAQPage",
                      mainEntity: [
                        {
                          "@type": "Question",
                          name: "How do you calculate commercial real estate value using direct capitalization (cap rate)?",
                          acceptedAnswer: {
                            "@type": "Answer",
                            text: "Divide stabilized Year-1 Net Operating Income (NOI) by the market capitalization rate (Value = NOI / Cap Rate). Because Texas has no state income tax and relies heavily on local property taxes (often 2.2%–3.2% of assessed value in Greater Houston), accurate HCAD tax underwriting directly impacts NOI and implied asset value.",
                          },
                        },
                      ],
                    },
                  ]
                : m.slug === "debt-sizing"
                  ? [
                      {
                        "@context": "https://schema.org",
                        "@type": "FAQPage",
                        mainEntity: [
                          {
                            "@type": "Question",
                            name: "How do commercial lenders size a CRE loan across LTV, DSCR, and Debt Yield?",
                            acceptedAnswer: {
                              "@type": "Answer",
                              text: "Lenders compute the maximum loan under each constraint independently — Loan-to-Value (Value × Max LTV), Debt Service Coverage Ratio (NOI / Min DSCR capitalized by the mortgage constant), and Debt Yield (NOI / Min Debt Yield) — and the lowest of the three is the binding maximum loan amount.",
                            },
                          },
                        ],
                      },
                    ]
                  : []),
      ],
      figure: spec([
        ["Tool", `<code>${esc(m.tool)}</code>`],
        ["Formula", `<code>${esc(formulaId)}</code>`],
        ["REST", `<code>https://api.factlot.com${esc(tool.path)}</code>`],
        ["MCP", "<code>https://api.factlot.com/mcp</code>"],
      ]),
      scripts: ["/try/calculators.js"],
      body: `<p class="lede">${esc(m.description)}</p>
<section class="fl-tool-box" data-fl-calc="${esc(m.slug)}" data-fl-endpoint="${esc(tool.path)}" data-fl-example="${esc(JSON.stringify(kase.input))}"></section>
${read(fragmentRel)}
<h2 id="example">Worked example</h2>
<p>Inputs from FactLot's shared test case "${esc(m.example_case)}", which the TypeScript and Python libraries must both reproduce:</p>
<pre><code>${esc(JSON.stringify(kase.input, null, 2))}</code></pre>
<h3>Result</h3>
${valueTable(result.value)}
<h3>Audit trail</h3>
<p>Every intermediate value, in order, with the formula that produced it. Formula <code>${esc(formulaId)}</code>.</p>
${stepsTable(result.steps)}
${warnings}
${workbook}
<h2 id="use">Use it from an agent or your code</h2>
<ul class="plain">
<li><strong>MCP:</strong> tool <code>${esc(m.tool)}</code> on <code>https://api.factlot.com/mcp</code> (<a href="/mcp-server/">connect a client</a>).</li>
<li><strong>Python:</strong> <code>factlot.run_tool("${esc(m.tool)}", input)</code> runs the same calculation offline (<a href="${REPO}/blob/main/python/README.md">Python SDK</a>).</li>
<li><strong>Input schema:</strong> every field is described in <a href="${REPO}/blob/main/spec/schemas/tools.json">tools.json</a>.</li>
</ul>
<pre><code>curl -s https://api.factlot.com${esc(tool.path)} \\
  -H 'content-type: application/json' \\
  ${esc(curlBody)}</code></pre>
<h2 id="related">Related calculators</h2>
<ul>
${related}
<li><a href="/calculators/">All calculators</a></li>
</ul>`,
    },
    [fragmentRel, "site/_content/calculators/manifest.json", vectorRel],
  );
}

addPage(
  {
    urlPath: "/calculators/",
    title: "Commercial real estate calculators with audit trails | FactLot",
    description: `${calcTools.length} deterministic commercial real estate calculators: net effective rent, debt sizing, CAM, yield maintenance, ASC 842, WALT, cap rate, waterfalls. Every step shown.`,
    h1: "Commercial real estate calculators",
    crumbs: [["/calculators/", "Calculators"]],
    body: `<p class="lede">FactLot has ${calcTools.length} calculators for lease economics, debt, valuation and returns. Each returns the value, every intermediate step with its formula, warnings, and a versioned formula ID, so an analyst or an AI agent can show exactly how a number was made. The TypeScript and Python libraries produce identical results, checked by shared test cases.</p>
<div class="cards catalogue">
${manifest
  .map((m) => {
    const t = toolByName.get(m.tool);
    return `<article class="card"><h2><a href="/calculators/${m.slug}/">${esc(m.h1)}</a></h2><p>${esc(m.description)}</p><p class="card-ids"><code>${esc(m.tool)}</code> <code>${esc(`${t.formula.id}@${t.formula.version}`)}</code></p></article>`;
  })
  .join("\n")}
</div>
<h2 id="all">Every calculator</h2>
<p>All of them run on the hosted <a href="/mcp-server/">MCP server</a> and REST API, and offline in the SDKs.</p>
<table>
<caption class="visually-hidden">All calculators</caption>
<thead><tr><th scope="col">Calculator</th><th scope="col">Tool</th><th scope="col">Formula</th></tr></thead>
<tbody>
${calcTools.map((t) => `<tr><th scope="row">${esc(t.title)}</th><td><code>${esc(t.name)}</code></td><td><code>${esc(`${t.formula?.id}@${t.formula?.version}`)}</code></td></tr>`).join("\n")}
</tbody>
</table>`,
  },
  ["site/_content/calculators/manifest.json", "spec/schemas/tools.json"],
);

// --- Texas protest deadline ----------------------------------------------------------------

{
  const RULE_TOOL = "rules_tx_property_tax_protest_deadline";
  const vectorRel = "spec/vectors/rules/tx_property_tax_protest_deadline.json";
  const vector = readJson(vectorRel);
  const now = new Date();
  // After May the next season is next year's.
  const first = now.getUTCFullYear() + (now.getUTCMonth() >= 5 ? 1 : 0);
  const years = [first, first + 1, first + 2];
  const rows = years.map((y) => {
    const kase = vector.cases.find(
      (c) => c.input.tax_year === y && Object.keys(c.input).length === 1,
    );
    return run(RULE_TOOL, { tax_year: y }, kase?.expect, `texas ${y}`);
  });
  if (
    !vector.cases.some(
      (c) =>
        years.includes(c.input.tax_year) && Object.keys(c.input).length === 1,
    )
  )
    throw new Error(
      "texas: no vector case covers the years on the page; add one",
    );
  const rule = rows[0].value.rule;
  txRule = rule;
  const long = (iso) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    });
  // Older builds of the rule call the conservative date recommended_file_by.
  const fileBy = (v) => v.conservative_file_by ?? v.recommended_file_by;
  const table = `<table>
<caption class="visually-hidden">Texas protest deadlines by tax year</caption>
<thead><tr><th scope="col">Tax year</th><th scope="col">Statutory deadline</th><th scope="col">Conservative file-by date</th><th scope="col">Why</th></tr></thead>
<tbody>
${rows
  .map((r, i) => {
    const v = r.value;
    const why = v.skipped_non_business_days.length
      ? `May 15 falls on a ${v.skipped_non_business_days[0].reason}; skipped ${v.skipped_non_business_days.map((s) => `${s.date} (${esc(s.reason)})`).join(", ")}`
      : "May 15 is a business day";
    return `<tr><th scope="row">${years[i]}</th><td>${long(v.deadline)}</td><td>${long(fileBy(v))}</td><td>${why}</td></tr>`;
  })
  .join("\n")}
</tbody>
</table>`;
  const sources = `<ul>\n${rule.citations.map((c) => `<li><a href="${esc(c.url)}">${esc(c.law)}</a></li>`).join("\n")}\n</ul>`;
  const next = rows[0].value;
  const nextSummary = next.skipped_non_business_days.length
    ? `For tax year ${years[0]}, May 15 falls on a ${esc(next.skipped_non_business_days[0].reason)}, so under §1.06 the general deadline is ${long(next.deadline)}. The conservative file-by date is ${long(fileBy(next))}.`
    : `For tax year ${years[0]}, May 15 is a business day, so the general deadline is ${long(next.deadline)}.`;
  addPage(
    {
      urlPath: "/texas/property-tax-protest-deadline/",
      title: `Texas property tax protest deadline ${years[0]} | FactLot`,
      description: `The ${years[0]} Texas property tax protest deadline is ${long(next.deadline)} under Tax Code §41.44 and §1.06, unless a later notice moves it. Statute citations included.`,
      h1: `Texas property tax protest deadline (${years[0]})`,
      crumbs: [
        ["/texas/", "Texas"],
        [
          "/texas/property-tax-protest-deadline/",
          "Texas property tax protest deadline",
        ],
      ],
      scripts: ["/try/calculators.js"],
      body: `<section class="fl-tool-box" data-fl-calc="texas-protest-deadline" data-fl-endpoint="/v1/rules/tx_property_tax_protest_deadline" data-fl-example="${esc(JSON.stringify({ tax_year: years[0], notice_delivered_date: `${years[0]}-04-10` }))}"></section>
${fill(read("site/_content/texas-protest-deadline.html"), {
  TX_RULE_ID: esc(`${rule.id}@${rule.version}`),
  TX_TABLE: table,
  TX_NEXT_YEAR: String(years[0]),
  TX_NEXT_SUMMARY: nextSummary,
  TX_SOURCES: sources,
  TX_CHECKED: long(rule.verification.verified_at),
})}`,
    },
    [
      "site/_content/texas-protest-deadline.html",
      vectorRel,
      "packages/calc/src/rules.ts",
    ],
  );
}

// The county boundaries the maps are drawn from (scripts/site/coverage-geometry.mjs wrote the file).
const geoRel = "site/_content/coverage-geometry.json";
const geo = readJson(geoRel);

let houstonSummaryJson;
let houstonSubmarketsCsv;
let houstonFlagshipCsv;
// --- /houston/ & /texas/ hubs -----------------------------------------------------------------------

{
  const hubCounties = readJson("site/_data/texas-counties.json").counties;
  const hubExamples = readJson("site/_data/texas-examples.json").examples.map(
    (e) => e.county,
  );
  const hubTotal = hubCounties.reduce((a, c) => a + c.hosted_parcels, 0);
  const harrisCounty = hubCounties.find((c) => c.slug === "harris");
  const galvestonCounty = hubCounties.find((c) => c.slug === "galveston");
  const harrisCount = (harrisCounty?.hosted_parcels ?? 87717).toLocaleString(
    "en-US",
  );
  const galvestonCount = (
    galvestonCounty?.hosted_parcels ?? 10088
  ).toLocaleString("en-US");
  const houstonSubmarketsRel = "site/_data/houston-submarkets.json";
  const houstonSubmarkets = readJson(houstonSubmarketsRel);

  const COMPOSITE_TAX_RATE = 0.022;
  const medianOf = (arr) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };
  const taxBurdenFor = (s) => {
    const psfs = (s.flagshipParcels ?? []).map((p) => p.psf);
    const medPsf = medianOf(psfs);
    const minPsf = psfs.length ? Math.min(...psfs) : 0;
    const maxPsf = psfs.length ? Math.max(...psfs) : 0;
    const impliedTaxPsf = medPsf * COMPOSITE_TAX_RATE;
    const maxTaxPsf = maxPsf * COMPOSITE_TAX_RATE;
    const rent = s.benchmarks.medianRentPsfYr;
    return {
      medPsf,
      minPsf,
      maxPsf,
      impliedTaxPsf,
      maxTaxPsf,
      pctOfRent: rent > 0 ? (impliedTaxPsf / rent) * 100 : 0,
      maxPctOfRent: rent > 0 ? (maxTaxPsf / rent) * 100 : 0,
    };
  };

  const submarketBenchTable = `<h2 id="submarket-benchmarks">Greater Houston CRE submarket benchmarks (live asking rents, HCAD &amp; tax burden)</h2>
<p>Verified asking-rent medians across ${houstonSubmarkets.reduce((a, s) => a + (s.benchmarks?.observedSuites ?? 0), 0).toLocaleString("en-US")} observed commercial suites in FactLot &amp; Fact Lease's Greater Houston ledger, joined with 2026 Harris County (HCAD) flagship appraisals to show <strong>implied annual property tax as a % of asking rent</strong> (at an illustrative 2.20% Harris County composite commercial tax rate; MUD/TIRZ stacks can run 2.5%–3.4%). Read the full <a href="/houston/2026-hcad-commercial-valuations/"><strong>2026 Houston CRE Benchmark &amp; HCAD Valuation Report</strong></a>, grab a <a href="/houston/embed/">free brokerage embed</a>, or download <a href="/houston/submarkets.csv">submarkets CSV</a>, <a href="/houston/flagship-hcad-2026.csv">flagship HCAD CSV</a>, or <a href="/houston/summary.json">JSON</a>.</p>
<table>
  <thead>
    <tr>
      <th scope="col">Houston submarket</th>
      <th scope="col">Observed suites</th>
      <th scope="col">Median asking rent</th>
      <th scope="col">P25–P75 IQR</th>
      <th scope="col">Implied tax / rent @ 2.2%</th>
    </tr>
  </thead>
  <tbody>
${houstonSubmarkets
  .map((s) => {
    const b = s.benchmarks;
    const tb = taxBurdenFor(s);
    return `    <tr><th scope="row"><a href="/houston/${s.slug}/">${esc(s.shortName)}</a></th><td>${b.observedSuites.toLocaleString("en-US")} (n=${b.statedRentN} stated)</td><td><strong>$${b.medianRentPsfYr.toFixed(2)}/SF/yr</strong></td><td>$${b.p25RentPsfYr.toFixed(2)}–$${b.p75RentPsfYr.toFixed(2)}/SF</td><td><strong>${tb.pctOfRent.toFixed(1)}%</strong> ($${tb.impliedTaxPsf.toFixed(2)}/SF)</td></tr>`;
  })
  .join("\n")}
  </tbody>
</table>`;

  addPage(
    {
      urlPath: "/houston/",
      title:
        "Houston Commercial Real Estate (CRE), 9-County Backbone & HCAD Data | FactLot",
      description: `Greater Houston commercial real estate (CRE) intelligence on FactLot: 9-county MSA backbone (126,479 commercial parcels across 16 submarkets, 133,493 storefront/pad-site aliases), 3-badge non-disclosure underwriting (zero silent mixing), 103 active Houston for-sale comps, ${harrisCount} Harris County (HCAD) & ${galvestonCount} Galveston standalone API parcels (2022–2026), and 26 deterministic CRE calculators.`,
      h1: "Houston Commercial Real Estate (CRE): 9-county backbone, 3-badge underwriting & calculators",
      crumbs: [
        ["/texas/", "Texas"],
        ["/houston/", "Houston CRE"],
      ],
      figure: texasMap(geo, hubCounties, "harris"),
      scripts: ["/try/hcad-lookup.js"],
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "Dataset",
          name: "FactLot Greater Houston 9-County Commercial Real Estate & HCAD Registry",
          description: `Cited commercial real estate parcel registry for Greater Houston spanning 126,479 commercial parcels across all 9 MSA counties (Harris, Fort Bend, Montgomery, Brazoria, Galveston, Liberty, Chambers, Waller, Austin), 16 submarkets, 133,493 storefront & pad-site aliases, 3-badge non-disclosure underwriting (zero silent mixing), and 103 active Houston for-sale comps — alongside ${harrisCount} Harris County (HCAD) 2022–2026 and ${galvestonCount} Galveston 2023–2026 standalone hosted API parcels.`,
          url: `${SITE}/houston/`,
          identifier: "https://doi.org/10.5281/zenodo.25018690",
          sameAs: [
            "https://doi.org/10.5281/zenodo.25018690",
            "https://zenodo.org/records/25018690",
          ],
          isAccessibleForFree: true,
          license: "https://www.apache.org/licenses/LICENSE-2.0",
          creator: { "@id": `${SITE}/#organization` },
          spatialCoverage: { "@type": "Place", name: "Greater Houston, Texas" },
          distribution: [
            {
              "@type": "DataDownload",
              encodingFormat: "application/json",
              contentUrl: `${SITE}/houston/summary.json`,
            },
            {
              "@type": "DataDownload",
              encodingFormat: "text/csv",
              contentUrl: `${SITE}/houston/submarkets.csv`,
            },
            {
              "@type": "DataDownload",
              encodingFormat: "text/csv",
              contentUrl: `${SITE}/houston/flagship-hcad-2026.csv`,
            },
          ],
        },
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "What Houston commercial real estate data does FactLot host?",
              acceptedAnswer: {
                "@type": "Answer",
                text: `FactLot's Greater Houston 9-county MSA backbone covers 126,479 commercial parcels (Harris, Fort Bend, Montgomery, Brazoria, Galveston, Liberty, Chambers, Waller, and Austin counties), 16 submarkets, and 133,493 storefront/pad-site aliases — separating net_rentable_sf from structured parking garages, resolving exact parcel CAD tax/SF, layering FEMA/TIRZ/MUD/CCN/Comptroller overlays, serving 103 active Houston for-sale comps at record.factlot.com/houston/comps, and enforcing strict 3-badge underwriting separation (2,320 verified disclosures, isolated Firm Vault, and 13,605 implied sale / 2,468 implied lease modeled estimates at 9.97% MdAPE; modeled estimate generated by FactLot's Proprietary Capital-Stack & Tax Model from cited public debt, tax, and operating filings; not a certified USPAP appraisal (Tex. Occ. Code Ch. 1103)). The standalone hosted API additionally serves ${harrisCount} Harris County (HCAD) and ${galvestonCount} Galveston County parcels as part of ${hubTotal.toLocaleString("en-US")} hosted Texas parcels across 18 counties.`,
              },
            },
            {
              "@type": "Question",
              name: "When is the Houston (Harris County) commercial property tax protest deadline?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Under Texas Tax Code §41.44(a)(1), the general protest deadline is May 15 or the 30th day after the appraisal district delivers the notice of appraised value, whichever is later (rolled forward for weekends and legal holidays under §1.06).",
              },
            },
            {
              "@type": "Question",
              name: "How do Houston CRE teams connect FactLot to AI assistants?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Add https://api.factlot.com/mcp (63 tools; ?pack=houston 15 tools; ?pack=core 20 tools; no API key required on the free tier) or the live 12-tool Layer 1 & 3-badge CRE MCP Server at https://cre-mcp-server-316206446691.us-east1.run.app/mcp in Claude, ChatGPT, Gemini, or Cursor.",
              },
            },
            {
              "@type": "Question",
              name: "Where can I see live Greater Houston commercial asking rents?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "FactLot's companion asking-rent ledger, Fact Lease (https://factlease.com/houston), tracks dated public-web asking rents across 3,173 Greater Houston commercial suites (as of 9 Dec 2026) by ZIP code and asset class (office, industrial, retail and flex).",
              },
            },
            {
              "@type": "Question",
              name: "How does FactLot calculate Texas §42.26(a)(3) unequal appraisal?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "The Texas unequal-appraisal calculator takes your subject parcel and selected comparable properties, normalizes per square foot when specified, applies documented percentage or dollar adjustments, and computes the statutory median adjusted value with a full step-by-step audit trail.",
              },
            },
          ],
        },
      ],
      body: `${fill(read("site/_content/houston.html"), {
        HARRIS_PARCELS: harrisCount,
        GALVESTON_PARCELS: galvestonCount,
        TX_TOTAL_PARCELS: hubTotal.toLocaleString("en-US"),
      }).replace(
        '<h2 id="snapshot">',
        `<section class="fl-tool-box" data-fl-hcad-lookup="1"></section>\n${submarketBenchTable}\n<h2 id="snapshot">`,
      )}`,
    },
    [
      "site/_content/houston.html",
      "site/_data/texas-counties.json",
      houstonSubmarketsRel,
      "scripts/site/texas-pages.mjs",
    ],
  );

  // Machine-readable Greater Houston CRE summary JSON + CSV for AI agents & Google Dataset Search.
  houstonSummaryJson = `${JSON.stringify(
    {
      name: "FactLot Greater Houston Commercial Real Estate Summary",
      url: `${SITE}/houston/`,
      report_url: `${SITE}/houston/2026-hcad-commercial-valuations/`,
      doi: "10.5281/zenodo.25018690",
      zenodo_url: "https://doi.org/10.5281/zenodo.25018690",
      csv_url: `${SITE}/houston/submarkets.csv`,
      flagship_hcad_csv_url: `${SITE}/houston/flagship-hcad-2026.csv`,
      embed_url: `${SITE}/houston/embed/`,
      generated_at: TODAY,
      harris_county_hcad: {
        hosted_parcels: harrisCounty?.hosted_parcels ?? 87717,
        neighborhood_code_parcels:
          harrisCounty?.neighborhood_code_parcels ?? 87713,
        roll_years: (harrisCounty?.rolls ?? []).map((r) => r.tax_year),
        data_as_of: harrisCounty?.data_as_of ?? "2026-11-01",
        page: `${SITE}/texas/harris/`,
      },
      galveston_county: {
        hosted_parcels: galvestonCounty?.hosted_parcels ?? 10088,
        roll_years: (galvestonCounty?.rolls ?? []).map((r) => r.tax_year),
        data_as_of: galvestonCounty?.data_as_of ?? "2026-11-01",
        page: `${SITE}/texas/galveston/`,
      },
      texas_total_hosted_parcels: hubTotal,
      houston_9_county_backbone: {
        commercial_parcels: 126479,
        counties: [
          { fips: "48201", name: "Harris County" },
          { fips: "48157", name: "Fort Bend County" },
          { fips: "48339", name: "Montgomery County" },
          { fips: "48039", name: "Brazoria County" },
          { fips: "48167", name: "Galveston County" },
          { fips: "48291", name: "Liberty County" },
          { fips: "48071", name: "Chambers County" },
          { fips: "48473", name: "Waller County" },
          { fips: "48015", name: "Austin County" },
        ],
        submarkets_count: 16,
        storefront_pad_aliases: 133493,
        separates_net_rentable_sf_from_parking_garage: true,
        exact_cad_tax_psf_from_millage: true,
        covered_land_ios_far_threshold: 0.12,
      },
      three_badge_underwriting: {
        zero_silent_mixing: true,
        model_versions: [
          "calc.tx_capital_stack_tax@2",
          "calc.tx_sale_bayesian@2",
          "calc.tx_lease_econ@1",
        ],
        verified_disclosure_filings: {
          total: 2320,
          sale_valuation: 1804,
          lease: 516,
        },
        firm_vault_isolation: "PostgreSQL FORCE ROW LEVEL SECURITY",
        proprietary_model: {
          implied_sale_comps: 13605,
          implied_lease_comps: 2468,
          submarket_asset_class_rent_benchmarks: 122,
          holdout_debt_plus_cad_mdape_pct: 9.97,
        },
        statutory_disclaimer:
          "Modeled estimate generated by FactLot's Proprietary Capital-Stack & Tax Model from cited public debt, tax, and operating filings; not a certified USPAP appraisal (Tex. Occ. Code Ch. 1103).",
      },
      layer1_national_public_registry: {
        stats_url:
          "https://cre-record-public-316206446691.us-east1.run.app/app?op=stats",
        jurisdictions: 51,
        counties: 894,
        parcels: 7440012,
        natural_person_owners_withheld: 1621835,
      },
      active_comps_directory: {
        count: 103,
        url: "https://record.factlot.com/houston/comps",
      },
      companion_asking_rent_ledger: {
        name: "Fact Lease",
        url: "https://factlease.com/houston",
        mcp: "https://factlease.com/mcp",
        as_of: "2026-12-09",
        observed_suites: 3173,
        stated_rent_psf_suites: 1535,
        median_asking_rent_psf_yr: 18.0,
      },
      mcp_endpoint: "https://api.factlot.com/mcp",
      cre_mcp_server: {
        url: "https://cre-mcp-server-316206446691.us-east1.run.app/mcp",
        tools: 12,
      },
      mcp_packs: {
        houston: "https://api.factlot.com/mcp?pack=houston",
        core: "https://api.factlot.com/mcp?pack=core",
        all: "https://api.factlot.com/mcp",
      },
      submarkets: houstonSubmarkets.map((s) => {
        const tb = taxBurdenFor(s);
        return {
          slug: s.slug,
          name: s.name,
          url: `${SITE}/houston/${s.slug}/`,
          zip_codes: s.zipCodes,
          corridors: s.corridors,
          asking_rent_benchmarks: {
            observed_suites: s.benchmarks.observedSuites,
            stated_rent_n: s.benchmarks.statedRentN,
            median_rent_psf_yr: s.benchmarks.medianRentPsfYr,
            p25_rent_psf_yr: s.benchmarks.p25RentPsfYr,
            p75_rent_psf_yr: s.benchmarks.p75RentPsfYr,
            median_suite_sf: s.benchmarks.medianSuiteSf,
            by_use: s.benchmarks.byUse,
          },
          implied_tax_burden_at_2_20_pct: {
            composite_tax_rate: COMPOSITE_TAX_RATE,
            median_flagship_hcad_psf: Number(tb.medPsf.toFixed(2)),
            implied_annual_tax_psf: Number(tb.impliedTaxPsf.toFixed(2)),
            implied_tax_pct_of_median_rent: Number(tb.pctOfRent.toFixed(1)),
          },
          cited_hcad_flagship_parcels: s.flagshipParcels ?? [],
        };
      }),
    },
    null,
    2,
  )}\n`;

  const csvEsc = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  houstonSubmarketsCsv =
    [
      "slug,submarket,url,zip_codes,observed_suites,stated_rent_n,median_rent_psf_yr,p25_rent_psf_yr,p75_rent_psf_yr,median_suite_sf,median_flagship_hcad_psf,implied_tax_psf_at_2_20_pct,implied_tax_pct_of_rent,corridors",
      ...houstonSubmarkets.map((s) => {
        const tb = taxBurdenFor(s);
        return [
          s.slug,
          s.name,
          `${SITE}/houston/${s.slug}/`,
          s.zipCodes.join(" "),
          s.benchmarks.observedSuites,
          s.benchmarks.statedRentN,
          s.benchmarks.medianRentPsfYr.toFixed(2),
          s.benchmarks.p25RentPsfYr.toFixed(2),
          s.benchmarks.p75RentPsfYr.toFixed(2),
          s.benchmarks.medianSuiteSf,
          tb.medPsf.toFixed(2),
          tb.impliedTaxPsf.toFixed(2),
          tb.pctOfRent.toFixed(1),
          s.corridors,
        ]
          .map(csvEsc)
          .join(",");
      }),
    ].join("\n") + "\n";

  const propertySlug = (label) =>
    label
      .split(",")[0]
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

  const allFlagships = houstonSubmarkets.flatMap((s) =>
    (s.flagshipParcels ?? []).map((p) => ({
      ...p,
      slug: propertySlug(p.label),
      street: p.label.split(",")[0].trim(),
      zip: (p.label.match(/\b(77\d{3})\b/) ?? [])[1] ?? s.zipCodes[0],
      submarketSlug: s.slug,
      submarketName: s.shortName,
      submarketFullName: s.name,
      submarketIndexableZips: s.indexableZips ?? [],
      medianRentPsfYr: s.benchmarks.medianRentPsfYr,
      p25RentPsfYr: s.benchmarks.p25RentPsfYr,
      p75RentPsfYr: s.benchmarks.p75RentPsfYr,
      observedSuites: s.benchmarks.observedSuites,
      statedRentN: s.benchmarks.statedRentN,
    })),
  );
  const flagshipsByPsf = [...allFlagships].sort((a, b) => b.psf - a.psf);
  const totalFlagshipVal = allFlagships.reduce(
    (sum, p) => sum + p.appraisedValue,
    0,
  );
  const totalFlagshipSf = allFlagships.reduce((sum, p) => sum + p.areaSf, 0);
  const totalObservedSuites = houstonSubmarkets.reduce(
    (sum, s) => sum + s.benchmarks.observedSuites,
    0,
  );
  const totalStatedRents = houstonSubmarkets.reduce(
    (sum, s) => sum + s.benchmarks.statedRentN,
    0,
  );

  houstonFlagshipCsv =
    [
      "submarket_slug,submarket,address,urn,hcad_account,appraised_value_usd,improvement_area_sf,assessed_psf,hcad_neighborhood,submarket_median_rent_psf_yr,implied_tax_psf_at_2_20_pct,implied_tax_pct_of_submarket_rent",
      ...flagshipsByPsf.map((p) => {
        const taxPsf = p.psf * COMPOSITE_TAX_RATE;
        const taxPct =
          p.medianRentPsfYr > 0 ? (taxPsf / p.medianRentPsfYr) * 100 : 0;
        return [
          p.submarketSlug,
          p.submarketName,
          p.label,
          p.urn,
          p.account,
          p.appraisedValue,
          p.areaSf,
          p.psf.toFixed(2),
          p.neighborhood,
          p.medianRentPsfYr.toFixed(2),
          taxPsf.toFixed(2),
          taxPct.toFixed(1),
        ]
          .map(csvEsc)
          .join(",");
      }),
    ].join("\n") + "\n";

  // Flagship citable Houston CRE Research Report (/houston/2026-hcad-commercial-valuations/).
  addPage(
    {
      urlPath: "/houston/2026-hcad-commercial-valuations/",
      title: "2026 Houston CRE Benchmarks & HCAD Valuations | FactLot",
      description: `Open 2026 Houston commercial real estate benchmark report: asking-rent medians across ${totalObservedSuites.toLocaleString("en-US")} suites in 8 submarkets and ${allFlagships.length} cited Harris County (HCAD) flagship commercial appraisals ($${(totalFlagshipVal / 1e9).toFixed(2)}B across ${(totalFlagshipSf / 1e6).toFixed(1)}M SF) with free CSV download.`,
      h1: "2026 Houston Commercial Real Estate Benchmark Report: Submarket Asking Rents & Cited HCAD Appraisals",
      crumbs: [
        ["/texas/", "Texas"],
        ["/houston/", "Houston CRE"],
        [
          "/houston/2026-hcad-commercial-valuations/",
          "2026 HCAD Benchmark Report",
        ],
      ],
      figure: texasMap(geo, hubCounties, "harris"),
      scripts: ["/try/hcad-lookup.js"],
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "Report",
          headline:
            "2026 Houston Commercial Real Estate Benchmark Report: Submarket Asking Rents & Cited HCAD Appraisals",
          description: `Primary-source 2026 Houston CRE benchmark study pairing ${totalObservedSuites.toLocaleString("en-US")} observed commercial suites (n=${totalStatedRents} stated rents) with ${allFlagships.length} cited Harris Central Appraisal District (HCAD) commercial assets totaling $${(totalFlagshipVal / 1e9).toFixed(2)}B across ${(totalFlagshipSf / 1e6).toFixed(1)}M SF.`,
          url: `${SITE}/houston/2026-hcad-commercial-valuations/`,
          identifier: "https://doi.org/10.5281/zenodo.25018690",
          sameAs: [
            "https://doi.org/10.5281/zenodo.25018690",
            "https://zenodo.org/records/25018690",
          ],
          datePublished: "2026-12-08",
          dateModified: TODAY,
          author: { "@id": `${SITE}/#organization` },
          publisher: { "@id": `${SITE}/#organization` },
          spatialCoverage: { "@type": "Place", name: "Greater Houston, Texas" },
          isAccessibleForFree: true,
        },
        {
          "@context": "https://schema.org",
          "@type": "Dataset",
          name: "2026 Houston Commercial Real Estate Flagship HCAD Valuations & Submarket Rents Dataset",
          description: `Downloadable CSV and JSON tables of all 8 Greater Houston commercial submarkets and ${allFlagships.length} verified 2026 Harris County (HCAD) flagship commercial parcels with canonical fl:parcel:us-48201:* identifiers.`,
          url: `${SITE}/houston/2026-hcad-commercial-valuations/`,
          identifier: "https://doi.org/10.5281/zenodo.25018690",
          sameAs: [
            "https://doi.org/10.5281/zenodo.25018690",
            "https://zenodo.org/records/25018690",
          ],
          isAccessibleForFree: true,
          license: "https://www.apache.org/licenses/LICENSE-2.0",
          creator: { "@id": `${SITE}/#organization` },
          spatialCoverage: {
            "@type": "Place",
            name: "Harris County, Houston, Texas",
          },
          distribution: [
            {
              "@type": "DataDownload",
              encodingFormat: "text/csv",
              contentUrl: `${SITE}/houston/flagship-hcad-2026.csv`,
            },
            {
              "@type": "DataDownload",
              encodingFormat: "text/csv",
              contentUrl: `${SITE}/houston/submarkets.csv`,
            },
            {
              "@type": "DataDownload",
              encodingFormat: "application/json",
              contentUrl: `${SITE}/houston/summary.json`,
            },
          ],
        },
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "Which Houston CRE submarket has the highest median commercial asking rent in 2026?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Across FactLot and Fact Lease's observed Greater Houston public-web ledger (predominantly direct small-to-midsize suites mixing NNN and FSG quotes), Texas Medical Center leads at $24.90/SF/yr (n=16 stated suites), followed by Katy / West Houston ($24.00/SF/yr, n=59), Galleria / Uptown ($23.32/SF/yr, n=141), and Downtown Houston CBD ($21.52/SF/yr, n=66). Class-A trophy FSG office towers in Downtown CBD and Galleria typically quote higher ($38–$55+/SF gross).",
              },
            },
            {
              "@type": "Question",
              name: "How wide is the 2026 HCAD commercial appraisal spread per square foot in Houston?",
              acceptedAnswer: {
                "@type": "Answer",
                text: `Across ${allFlagships.length} verified 2026 Harris County (HCAD) flagship commercial assets spanning all 8 submarkets, assessed values range from $${flagshipsByPsf.at(-1).psf.toFixed(2)}/SF (${flagshipsByPsf.at(-1).label}) to $${flagshipsByPsf[0].psf.toFixed(2)}/SF (${flagshipsByPsf[0].label}).`,
              },
            },
            {
              "@type": "Question",
              name: "What percentage of Houston commercial asking rent goes to property taxes in 2026?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Joining FactLot's cited 2026 Harris County (HCAD) commercial appraisals with Fact Lease's office-weighted pooled asking rents at an illustrative 2.20% composite commercial tax rate shows implied annual property taxes ranging from 3.2% of pooled asking rent in North Houston / IAH ($0.54/SF) and 5.5% in Westchase ($0.98/SF) up to 16.5% median in Downtown Houston CBD ($3.55/SF). On trophy towers such as 609 Main St ($8.49/SF implied tax), that equals 39.4% of the pooled CBD median ($21.52/SF) or roughly 15%–19% of typical Class-A trophy gross rents ($45–$55/SF).",
              },
            },
            {
              "@type": "Question",
              name: "Can I download the 2026 Houston HCAD and asking-rent tables as CSV or query them via MCP?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Yes. Both CSV tables (/houston/flagship-hcad-2026.csv and /houston/submarkets.csv) and JSON summary (/houston/summary.json) are free under Apache 2.0, and AI agents can query live Harris County HCAD parcels directly via https://api.factlot.com/mcp?pack=houston.",
              },
            },
          ],
        },
      ],
      body: `<p class="lede">An open, primary-source Greater Houston commercial real estate benchmark combining dated public-web asking rents (${totalObservedSuites.toLocaleString("en-US")} suites across 8 submarkets; n=${totalStatedRents.toLocaleString("en-US")} stated quotes) with ${allFlagships.length} verified 2026 Harris Central Appraisal District (HCAD) flagship commercial parcels totaling $${(totalFlagshipVal / 1e9).toFixed(2)}B across ${(totalFlagshipSf / 1e6).toFixed(1)}M SF.</p>
<div class="fl-kpis">
  <div class="fl-kpi"><span class="fl-kpi-label">Houston Submarkets</span><strong class="fl-kpi-val">8 Covered</strong></div>
  <div class="fl-kpi"><span class="fl-kpi-label">Observed Suites</span><strong class="fl-kpi-val">${totalObservedSuites.toLocaleString("en-US")} (n=${totalStatedRents.toLocaleString("en-US")})</strong></div>
  <div class="fl-kpi"><span class="fl-kpi-label">Cited HCAD Flagships</span><strong class="fl-kpi-val">${allFlagships.length} Assets ($${(totalFlagshipVal / 1e9).toFixed(2)}B)</strong></div>
  <div class="fl-kpi"><span class="fl-kpi-label">HCAD Basis Spread</span><strong class="fl-kpi-val">$${flagshipsByPsf.at(-1).psf.toFixed(2)}–$${flagshipsByPsf[0].psf.toFixed(2)}/SF</strong></div>
</div>
<p class="actions">
  <a class="button primary" href="/houston/flagship-hcad-2026.csv">Download Flagship HCAD CSV</a>
  <a class="button" href="/houston/submarkets.csv">Download Submarkets CSV</a>
  <a class="button" href="/houston/summary.json">JSON Dataset</a>
  <a class="button" href="/calculators/texas-unequal-appraisal/">Run §42.26 Tax Calculator</a>
</p>

<h2 id="key-findings">Key 2026 Houston CRE Findings</h2>
<ul>
  <li><strong>Submarket asking-rent spread (office-weighted pooled ledger):</strong> Across ${totalObservedSuites.toLocaleString("en-US")} non-overlapping suites in 8 submarkets (mostly office &amp; flex; NNN and FSG quotes pooled), Texas Medical Center leads at <strong>$24.90/SF/yr</strong> (n=16), followed by Katy / West Houston (<strong>$24.00/SF/yr</strong>, n=59), Galleria / Uptown (<strong>$23.32/SF/yr</strong>, n=141), Downtown CBD (<strong>$21.52/SF/yr</strong>, n=66), Energy Corridor (<strong>$19.50/SF/yr</strong>, n=111), Westchase (<strong>$18.01/SF/yr</strong>, n=363), North Houston / IAH (<strong>$16.61/SF/yr</strong>, n=204, office-weighted), and Port / Ship Channel (<strong>$12.50/SF/yr</strong>, n=25, office/flex-weighted; pure bulk industrial NNN rents quote separately).</li>
  <li><strong>16.5× HCAD commercial assessment dispersion:</strong> Verified 2026 Harris County appraised values per HCAD gross building SF span <strong>$${flagshipsByPsf.at(-1).psf.toFixed(2)}/SF</strong> (${esc(flagshipsByPsf.at(-1).label)}, North Houston / IAH) and <strong>$26.14/SF</strong> (580 Westlake Park Blvd, Energy Corridor) up to <strong>$280.62/SF</strong> (6624 Fannin St, TMC) and <strong>$${flagshipsByPsf[0].psf.toFixed(2)}/SF</strong> (${esc(flagshipsByPsf[0].label)}, Downtown CBD). <em>Note:</em> HCAD improvement area is gross building area and on some high-rises (e.g. 2800 Post Oak Blvd / Williams Tower, 3.10M gross SF vs. ~1.48M office RSF) includes structured parking garages; FactLot OS's 9-county Greater Houston backbone explicitly separates <code>net_rentable_sf</code> from structured parking garage SF so underwriting <code>$/SF</code> metrics are never distorted.</li>
  <li><strong>5.2× submarket spread in Implied Property Tax Burden (vs. Pooled Asking Rent @ 2.20%):</strong> Applying an illustrative <strong>2.20% Harris County composite commercial tax rate</strong> to cited 2026 HCAD flagship medians vs. each submarket's pooled asking rent yields <strong>3.2% in North Houston / IAH ($0.54/SF)</strong> and <strong>5.5% in Westchase ($0.98/SF)</strong> versus <strong>16.5% median in Downtown CBD ($3.55/SF)</strong>. On trophy 609 Main St ($8.49/SF implied tax), that equals <strong>39.4% of the pooled CBD median ($21.52/SF)</strong> — or roughly <strong>15%–19%</strong> against typical Class-A trophy gross asking rents ($45–$55/SF). (MUD/TIRZ tax stacks of 2.5%–3.4% raise effective tax burdens further.)</li>
  <li><strong>Sharp intra-submarket §42.26 tax equity gaps:</strong> Within the same or adjacent HCAD commercial neighborhood codes, 2026 appraisals diverge dramatically — Downtown CBD (<code>5900.00</code>/<code>5900.01</code>: <strong>$119.02 to $385.85/SF</strong>), Energy Corridor (<code>9650.20</code>: <strong>$26.14 to $68.20/SF</strong>), and Westchase (<code>9250.00</code> vs <code>5910.12</code>: <strong>$40.32 to $86.28/SF</strong>) — illustrating why Texas Tax Code §41.43(b)(3) and §42.26(a)(3) median-comp equity audits matter ahead of the statutory <a href="/texas/property-tax-protest-deadline/">May 15 (§41.44) protest deadline</a>.</li>
</ul>

<h2 id="submarket-summary">1. Greater Houston Submarket Asking Rents, HCAD Spread &amp; Implied Tax Burden</h2>
<p>Implied annual property tax per SF and tax burden (% of submarket median asking rent) are modeled at an illustrative 2.20% Harris County composite commercial tax rate applied to each submarket's cited flagship HCAD median $/SF (actual tax bills vary by ISD, City, MUD, and TIRZ jurisdictions).</p>
<table>
  <thead>
    <tr>
      <th scope="col">Submarket</th>
      <th scope="col">Observed suites</th>
      <th scope="col">Median asking rent</th>
      <th scope="col">Cited HCAD $/SF range</th>
      <th scope="col">Implied tax / SF @ 2.2%</th>
      <th scope="col">Tax % of asking rent</th>
    </tr>
  </thead>
  <tbody>
${houstonSubmarkets
  .map((s) => {
    const b = s.benchmarks;
    const tb = taxBurdenFor(s);
    const rangeStr =
      (s.flagshipParcels ?? []).length > 1
        ? `$${tb.minPsf.toFixed(2)}–$${tb.maxPsf.toFixed(2)}/SF`
        : `$${tb.minPsf.toFixed(2)}/SF`;
    return `    <tr><th scope="row"><a href="/houston/${s.slug}/">${esc(s.shortName)}</a></th><td>${b.observedSuites.toLocaleString("en-US")} (n=${b.statedRentN})</td><td><strong>$${b.medianRentPsfYr.toFixed(2)}/SF/yr</strong></td><td>${rangeStr}</td><td>$${tb.impliedTaxPsf.toFixed(2)}/SF/yr</td><td><strong>${tb.pctOfRent.toFixed(1)}%</strong></td></tr>`;
  })
  .join("\n")}
  </tbody>
</table>

<h2 id="flagship-table">2. All ${allFlagships.length} Cited 2026 Harris County (HCAD) Flagship Commercial Properties</h2>
<p>Every figure below is cited directly from the Harris Central Appraisal District (HCAD) certified 2026 roll (<code>real_acct.txt</code>, as of 2026-11-01). Click <em>Run §42.26 math</em> on any asset to open the interactive Texas unequal-appraisal calculator pre-populated with its HCAD value and SF.</p>
<table>
  <thead>
    <tr>
      <th scope="col">Property &amp; HCAD Account</th>
      <th scope="col">Submarket</th>
      <th scope="col">2026 HCAD Appraised</th>
      <th scope="col">HCAD Gross Area SF</th>
      <th scope="col">Assessed $/Gross SF</th>
      <th scope="col">Implied tax vs. pooled rent</th>
      <th scope="col">HCAD Nbhd</th>
      <th scope="col">Tax Equity Check</th>
    </tr>
  </thead>
  <tbody>
${flagshipsByPsf
  .map((p) => {
    const taxPsf = p.psf * COMPOSITE_TAX_RATE;
    const taxPct =
      p.medianRentPsfYr > 0 ? (taxPsf / p.medianRentPsfYr) * 100 : 0;
    const noteHtml = p.sfNote
      ? `<br /><span class="small">${esc(p.sfNote)}</span>`
      : "";
    return `    <tr><th scope="row"><a href="/houston/properties/${p.slug}/">${esc(p.label)}</a><br /><span class="small"><code>${esc(p.account)}</code></span>${noteHtml}</th><td><a href="/houston/${p.submarketSlug}/">${esc(p.submarketName)}</a></td><td>$${p.appraisedValue.toLocaleString("en-US")}</td><td>${p.areaSf.toLocaleString("en-US")} SF</td><td><strong>$${p.psf.toFixed(2)}/SF</strong></td><td>${taxPct.toFixed(1)}% ($${taxPsf.toFixed(2)}/SF)</td><td><code>${esc(p.neighborhood)}</code></td><td><a href="/calculators/texas-unequal-appraisal/?val=${p.appraisedValue}&amp;sf=${p.areaSf}&amp;label=${encodeURIComponent(p.label)}">Run §42.26 math →</a></td></tr>`;
  })
  .join("\n")}
  </tbody>
</table>

<section class="fl-tool-box" data-fl-hcad-lookup="1"></section>

<h2 id="methodology">3. Data Provenance, Open Citation &amp; AI Access</h2>
<ul>
  <li><strong>HCAD appraisal rolls:</strong> Harris Central Appraisal District (HCAD) 2022–2026 public rolls (${harrisCount} commercial parcels hosted on FactLot; canonical URN scheme <code>fl:parcel:us-48201:&lt;account&gt;</code>). Software and public-record data, not legal or tax advice.</li>
  <li><strong>Asking-rent benchmarks:</strong> Aggregated from dated public-web broker listings tracked by FactLot's companion ledger <a href="https://factlease.com/houston" rel="noopener">Fact Lease</a>.</li>
  <li><strong>Direct AI / MCP access &amp; active comps:</strong> Connect Claude, ChatGPT, Gemini, or Cursor to <code>https://api.factlot.com/mcp?pack=houston</code> (15 Houston &amp; HCAD tools, zero API key required) or the live 12-tool 9-county / 3-badge CRE MCP Server at <code>https://cre-mcp-server-316206446691.us-east1.run.app/mcp</code>, browse <a href="https://record.factlot.com/houston/comps" rel="noopener">103 active Houston CRE for-sale comps</a>, or fetch <code>https://factlot.com/houston/summary.json</code>.</li>
  <li><strong>Permanent Zenodo DOI:</strong> <a href="https://doi.org/10.5281/zenodo.25018690" rel="noopener"><code>10.5281/zenodo.25018690</code></a> (<a href="https://zenodo.org/records/25018690" rel="noopener">Zenodo open-data archive</a>, CC BY 4.0).</li>
  <li><strong>How to cite this report:</strong> <code>Stovall, R. (2026). "2026 Greater Houston Commercial Real Estate Benchmarks &amp; Harris County (HCAD) Flagship Valuations" (Version 2026.12.09) [Dataset]. FactLot. https://doi.org/10.5281/zenodo.25018690</code></li>
</ul>`,
    },
    [houstonSubmarketsRel, "site/_data/texas-counties.json"],
  );

  // Free embeddable Houston CRE widget & attribution badge for Houston brokerages & newsletters (/houston/embed/).
  const embedSnippet = `<aside class="factlot-houston-card" aria-label="FactLot Houston CRE Tools">
  <h3>Free Houston CRE Tools, 103 Comps &amp; HCAD Benchmarks</h3>
  <p>9-county Greater Houston backbone (126,479 commercial parcels across 16 submarkets), cited 2022–2026 HCAD rolls, 3-badge underwriting, and deterministic CRE calculators.</p>
  <p>
    <a href="https://factlot.com/houston/" target="_blank" rel="noopener">Houston CRE Hub</a> &middot;
    <a href="https://record.factlot.com/houston/comps" target="_blank" rel="noopener">103 Active Houston Comps</a> &middot;
    <a href="https://factlot.com/houston/2026-hcad-commercial-valuations/" target="_blank" rel="noopener">2026 HCAD Report</a> &middot;
    <a href="https://factlot.com/calculators/texas-unequal-appraisal/" target="_blank" rel="noopener">§42.26 Tax Calculator</a> &middot;
    <a href="https://factlot.com/calculators/net-effective-rent/" target="_blank" rel="noopener">NER Calculator</a>
  </p>
  <p><small>Open CRE data by <a href="https://factlot.com/houston/" target="_blank" rel="noopener">FactLot</a></small></p>
</aside>`;

  addPage(
    {
      urlPath: "/houston/embed/",
      title: "Embed Free Houston CRE Tools, Comps & HCAD Data | FactLot",
      description:
        "Free, zero-script HTML embed snippets and FactLot OS property comp widgets (/embed/comps/:slug) for Houston commercial real estate brokerages, property-tax consultants, and CRE newsletters.",
      h1: "Embed free Houston CRE calculators, comps & HCAD benchmarks",
      crumbs: [
        ["/texas/", "Texas"],
        ["/houston/", "Houston CRE"],
        ["/houston/embed/", "Embed"],
      ],
      body: `<p class="lede">Houston commercial brokerages, property-tax consultants, and CRE market newsletters can embed FactLot's free zero-script Houston CRE resource card, link directly to any interactive calculator with pre-filled deal parameters, or embed live property comp pages from the <a href="https://record.factlot.com/houston/comps" rel="noopener">103 Active Houston CRE For-Sale Comps Directory</a> (<code>/embed/comps/:slug</code>) — with HCAD provenance, separated 3-badge comps, and no cookies required.</p>
<h2 id="preview">Live preview</h2>
<div class="fl-tool-box">
  <p><strong>Free Houston CRE Tools, 103 Comps &amp; HCAD Benchmarks</strong></p>
  <p class="small">9-county Greater Houston backbone (126,479 commercial parcels across 16 submarkets), cited 2022–2026 HCAD rolls, 3-badge underwriting, and deterministic CRE calculators.</p>
  <p class="small"><a href="/houston/">Houston CRE Hub</a> &middot; <a href="https://record.factlot.com/houston/comps" rel="noopener">103 Active Houston Comps</a> &middot; <a href="/houston/2026-hcad-commercial-valuations/">2026 HCAD Report</a> &middot; <a href="/calculators/texas-unequal-appraisal/">§42.26 Tax Calculator</a> &middot; <a href="/calculators/net-effective-rent/">NER Calculator</a></p>
</div>
<h2 id="code">Copy-paste HTML snippet</h2>
<pre><code>${esc(embedSnippet)}</code></pre>
<h2 id="deep-links">Pre-filled Houston calculator &amp; comp directory links</h2>
<p>Link clients directly into any interactive calculator or live comp card:</p>
<ul>
  <li><strong>103 Active Houston CRE For-Sale Comps Directory:</strong> <code>https://record.factlot.com/houston/comps</code> (embeddable per-property widgets at <code>https://record.factlot.com/embed/comps/:slug</code>)</li>
  <li><strong>Downtown Houston §42.26 Tax Check (609 Main St):</strong> <code>https://factlot.com/calculators/texas-unequal-appraisal/?val=510444156&amp;sf=1322904&amp;label=609+Main+St</code></li>
  <li><strong>2026 Houston CRE Benchmark Report:</strong> <code>https://factlot.com/houston/2026-hcad-commercial-valuations/</code></li>
  <li><strong>Open Houston Submarkets CSV:</strong> <code>https://factlot.com/houston/submarkets.csv</code></li>
  <li><strong>Open 2026 HCAD Flagships CSV:</strong> <code>https://factlot.com/houston/flagship-hcad-2026.csv</code></li>
</ul>`,
    },
    [houstonSubmarketsRel],
  );

  // 8 Greater Houston CRE submarket cluster pages (/houston/<slug>/).
  for (const s of houstonSubmarkets) {
    const b = s.benchmarks;
    const indexableSet = new Set(s.indexableZips ?? []);
    const zipLinks = s.zipCodes
      .map((z) =>
        indexableSet.has(z)
          ? `<a href="https://factlease.com/houston/zip/${z}" rel="noopener">${z}</a>`
          : `<code>${z}</code>`,
      )
      .join(" &middot; ");
    const calcLinks = s.relatedCalculators
      .map(([href, label]) => `<li><a href="${href}">${esc(label)}</a></li>`)
      .join("\n");
    const siblingLinks = houstonSubmarkets
      .filter((o) => o.slug !== s.slug)
      .map(
        (o) =>
          `<li><a href="/houston/${o.slug}/">${esc(o.shortName)} CRE ($${o.benchmarks.medianRentPsfYr.toFixed(2)}/SF)</a></li>`,
      )
      .join("\n");
    const useSummary = Object.entries(b.byUse)
      .sort((a, c) => c[1] - a[1])
      .map(([k, v]) => `${k}: ${v}`)
      .join(" · ");
    const flagshipHtml =
      s.flagshipParcels && s.flagshipParcels.length > 0
        ? `<h2 id="hcad-benchmarks">Cited 2026 HCAD flagship commercial properties in ${esc(s.shortName)}</h2>
<p>Verified Harris Central Appraisal District (HCAD) commercial parcel roll figures (as of 2026-11-01, <code>real_acct.txt</code>). Click any property to launch the interactive Texas §42.26 unequal-appraisal calculator pre-loaded with its HCAD value and SF.</p>
<table>
  <thead>
    <tr>
      <th scope="col">Property &amp; HCAD account</th>
      <th scope="col">2026 HCAD appraised</th>
      <th scope="col">Improvement SF</th>
      <th scope="col">Assessed $/SF</th>
      <th scope="col">HCAD nbhd</th>
      <th scope="col">Tax equity check</th>
    </tr>
  </thead>
  <tbody>
${s.flagshipParcels
  .map(
    (p) =>
      `    <tr><th scope="row"><a href="/houston/properties/${propertySlug(p.label)}/">${esc(p.label)}</a><br /><span class="small"><code>${esc(p.account)}</code></span></th><td>$${p.appraisedValue.toLocaleString("en-US")}</td><td>${p.areaSf.toLocaleString("en-US")} SF</td><td><strong>$${p.psf.toFixed(2)}/SF</strong></td><td><code>${esc(p.neighborhood)}</code></td><td><a href="/calculators/texas-unequal-appraisal/?val=${p.appraisedValue}&amp;sf=${p.areaSf}&amp;label=${encodeURIComponent(p.label)}">Run §42.26 math →</a></td></tr>`,
  )
  .join("\n")}
  </tbody>
</table>`
        : "";
    addPage(
      {
        urlPath: `/houston/${s.slug}/`,
        title: s.title,
        description: s.description,
        h1: `${s.name} commercial real estate: HCAD rolls & asking-rent benchmarks`,
        crumbs: [
          ["/texas/", "Texas"],
          ["/houston/", "Houston CRE"],
          [`/houston/${s.slug}/`, s.shortName],
        ],
        figure: texasMap(geo, hubCounties, "harris"),
        scripts: ["/try/hcad-lookup.js"],
        jsonld: [
          {
            "@context": "https://schema.org",
            "@type": "Dataset",
            name: `${s.name} Commercial Real Estate Benchmarks & HCAD Roll Dataset`,
            description: s.description,
            url: `${SITE}/houston/${s.slug}/`,
            isAccessibleForFree: true,
            license: "https://www.apache.org/licenses/LICENSE-2.0",
            creator: { "@id": `${SITE}/#organization` },
            spatialCoverage: {
              "@type": "Place",
              name: `${s.name}, Houston, Texas`,
            },
            distribution: [
              {
                "@type": "DataDownload",
                encodingFormat: "application/json",
                contentUrl: `${SITE}/houston/summary.json`,
              },
              {
                "@type": "DataDownload",
                encodingFormat: "text/csv",
                contentUrl: `${SITE}/houston/submarkets.csv`,
              },
            ],
          },
        ],
        body: `<p class="lede">${esc(s.description)}</p>
<div class="fl-kpis">
  <div class="fl-kpi"><span class="fl-kpi-label">Median Asking Rent</span><strong class="fl-kpi-val">$${b.medianRentPsfYr.toFixed(2)}/SF/yr</strong></div>
  <div class="fl-kpi"><span class="fl-kpi-label">P25–P75 Asking Range</span><strong class="fl-kpi-val">$${b.p25RentPsfYr.toFixed(2)}–$${b.p75RentPsfYr.toFixed(2)}</strong></div>
  <div class="fl-kpi"><span class="fl-kpi-label">Observed Suites</span><strong class="fl-kpi-val">${b.observedSuites.toLocaleString("en-US")} (n=${b.statedRentN} stated)</strong></div>
  <div class="fl-kpi"><span class="fl-kpi-label">Median Suite Size</span><strong class="fl-kpi-val">${b.medianSuiteSf.toLocaleString("en-US")} SF</strong></div>
</div>
<p class="actions">
  <a class="button primary" href="/calculators/texas-unequal-appraisal/">Run §42.26 tax calculator</a>
  <a class="button" href="/texas/harris/">Harris County (HCAD) roll</a>
  <a class="button" href="/houston/submarkets.csv">Download CSV</a>
  <a class="button" href="/connect/">Connect via MCP</a>
</p>
${flagshipHtml}
<section class="fl-tool-box" data-fl-hcad-lookup="1"></section>
<h2 id="profile">Submarket profile &amp; corridors</h2>
<table>
  <tbody>
    <tr><th scope="row">Submarket</th><td>${esc(s.name)}</td></tr>
    <tr><th scope="row">Key corridors</th><td>${esc(s.corridors)}</td></tr>
    <tr><th scope="row">Core ZIP codes (live asking rents)</th><td>${zipLinks}</td></tr>
    <tr><th scope="row">Observed inventory mix</th><td>${esc(useSummary)}${s.rentSampleNote ? `<br /><span class="small">${esc(s.rentSampleNote)}</span>` : ""}</td></tr>
    <tr><th scope="row">Primary asset classes</th><td>${esc(s.assetClasses)}</td></tr>
    <tr><th scope="row">Appraisal district coverage</th><td>${harrisCount} Harris County (HCAD) commercial parcels (2022–2026) &amp; ${galvestonCount} Galveston parcels</td></tr>
    <tr><th scope="row">Open data exports</th><td><a href="/houston/summary.json">JSON summary</a> &middot; <a href="/houston/submarkets.csv">CSV table</a> &middot; <code>https://api.factlot.com/mcp?pack=houston</code></td></tr>
  </tbody>
</table>
<h2 id="hcad">Cited HCAD public-record coverage</h2>
<p>${esc(s.hcadContext)}</p>
<h2 id="workflows">Broker &amp; owner underwriting workflows</h2>
<ul>
  <li><strong>For brokers &amp; tenant reps:</strong> ${esc(s.brokerWorkflow)}</li>
  <li><strong>For commercial owners &amp; asset managers:</strong> ${esc(s.ownerWorkflow)}</li>
</ul>
<h2 id="calculators">Interactive calculators for ${esc(s.shortName)}</h2>
<ul>
${calcLinks}
</ul>
<h2 id="other-submarkets">Other Greater Houston CRE submarkets</h2>
<ul>
${siblingLinks}
<li><a href="/houston/">Back to Greater Houston CRE hub</a></li>
</ul>`,
      },
      [houstonSubmarketsRel, "site/_data/texas-counties.json"],
    );
  }

  // 4 high-intent Greater Houston CRE stakeholder guides targeting soft SERPs & AI Overviews.
  addPage(
    {
      urlPath: "/houston/commercial-property-tax-rates/",
      title:
        "2026 Houston & Harris County Commercial Property Tax Rates | FactLot",
      description:
        "2026 Harris County (HCAD) & Houston commercial property tax rate stack (City of Houston, Harris County, ISDs, MUDs, TIRZ/Management Districts), NNN tax $/SF math, and §42.26 protest check.",
      h1: "2026 Houston & Harris County commercial property tax rates (HCAD NNN stack)",
      crumbs: [
        ["/texas/", "Texas"],
        ["/houston/", "Houston CRE"],
        ["/houston/commercial-property-tax-rates/", "2026 Tax Rates"],
      ],
      scripts: ["/try/hcad-lookup.js"],
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "What is the typical commercial property tax rate in Houston and Harris County in 2026?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Inside the City of Houston and Houston ISD, combined Harris County commercial property tax rates typically cluster around 2.0% to 2.4% of HCAD appraised value (county, flood control, port, hospital district, HCC, City of Houston, and ISD). Suburban commercial parcels inside Municipal Utility Districts (MUDs) or management districts along Katy Freeway, West Houston, and North Houston commonly carry 2.5% to 3.4% composite rates.",
              },
            },
            {
              "@type": "Question",
              name: "How do Harris County commercial property taxes translate into NNN $/SF/yr?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Multiply the building's HCAD appraised value per square foot by the parcel's combined taxing-unit rate. For example, at a 2.20% illustrative Houston composite rate, a $161.47/SF Downtown CBD tower carries ~$3.55/SF/yr in annual property taxes, while a $60.75/SF Energy Corridor office building carries ~$1.34/SF/yr.",
              },
            },
            {
              "@type": "Question",
              name: "How do commercial owners reduce Harris County (HCAD) property taxes?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "File a protest by May 15 (or 30 days after notice mail date under Texas Tax Code §41.44), check both 'Incorrect appraised (market) value' and 'Value is unequal as compared to other properties,' request HCAD's §41.461 evidence packet, and run a §41.43(b)(3) / §42.26(a)(3) median adjusted comparable grid.",
              },
            },
          ],
        },
      ],
      body: `<p class="lede"><strong>Quick answer:</strong> Greater Houston commercial properties inside Harris County carry combined tax rates of roughly <strong>2.0%–2.4%</strong> inside the City of Houston (county + city + ISD + special districts) and <strong>2.5%–3.4%</strong> in suburban MUD / management-district corridors — translating to <strong>$0.54 to $8.49+/SF/yr</strong> in NNN property-tax pass-through depending on HCAD appraised value.</p>

<p class="cta-row">
  <a class="button primary" href="/calculators/texas-unequal-appraisal/">Run &sect;42.26 Unequal Appraisal Calculator &rarr;</a>
  <a class="button" href="/houston/hcad-commercial-property-tax-protest-guide/">Step-by-Step HCAD Protest Guide</a>
  <a class="button" href="/texas/property-tax-protest-deadline/">Check May 15 Deadline</a>
</p>

<h2 id="stack">Typical Harris County &amp; 9-county Greater Houston tax stack</h2>
<p>Unlike states with a single county levy, Texas commercial parcels are taxed by overlapping jurisdictions. Inside <a href="https://record.factlot.com/" rel="noopener">FactLot OS</a>, all 126,479 commercial parcels across the 9-county Greater Houston MSA resolve exact parcel-verified CAD tax/SF (<code>$/SF/yr</code>) from linked taxing-unit millage rates as well as TIRZ, Management District, and MUD overlays. Always verify final bills on your County Tax Office statement.</p>
<table>
  <thead>
    <tr>
      <th scope="col">Jurisdiction / Corridor Profile</th>
      <th scope="col">Typical Combined Rate</th>
      <th scope="col">Key Taxing Units Included</th>
      <th scope="col">Annual Tax per $100/SF Assessed</th>
    </tr>
  </thead>
  <tbody>
    <tr><th scope="row">City of Houston + Houston ISD (Downtown, Galleria, TMC, Heights)</th><td>~2.0% – 2.3%</td><td>Harris County, Flood Control, Port, Hospital, HCC, City of Houston, HISD (+ Management District where applicable)</td><td>$2.00 – $2.30/SF/yr</td></tr>
    <tr><th scope="row">West Houston / Spring Branch ISD &amp; Energy Corridor</th><td>~2.1% – 2.5%</td><td>Harris County units, City of Houston / Memorial Villages, SBISD or Katy ISD, Energy Corridor / Westchase Mgmt Dist.</td><td>$2.10 – $2.50/SF/yr</td></tr>
    <tr><th scope="row">Suburban MUD Corridors (Katy, Cy-Fair, IAH / North Beltway 8)</th><td>~2.5% – 3.4%</td><td>Harris County units, Katy ISD / CFISD / Aldine ISD / Humble ISD + Municipal Utility District (MUD) debt &amp; O&amp;M</td><td>$2.50 – $3.40/SF/yr</td></tr>
    <tr><th scope="row">East Houston / Pasadena / Ship Channel Industrial</th><td>~2.1% – 2.7%</td><td>Harris County units, City of Pasadena / La Porte / Baytown / Deer Park, local ISD, San Jacinto College</td><td>$2.10 – $2.70/SF/yr</td></tr>
  </tbody>
</table>

<h2 id="submarket-burden">2026 Houston submarket implied property-tax burden (at 2.20%)</h2>
<p>Joining 22 cited 2026 HCAD flagship commercial parcels (<a href="https://doi.org/10.5281/zenodo.25018690" rel="noopener">Zenodo DOI 10.5281/zenodo.25018690</a>) against submarket asking rents shows how sharply NNN property taxes vary across Greater Houston:</p>
<table>
  <thead>
    <tr>
      <th scope="col">Houston Submarket</th>
      <th scope="col">Median Flagship HCAD $/SF</th>
      <th scope="col">Implied Tax @ 2.20% ($/SF/yr)</th>
      <th scope="col">Pooled Asking Rent ($/SF/yr)</th>
      <th scope="col">Landmark HCAD Example</th>
    </tr>
  </thead>
  <tbody>
    <tr><th scope="row"><a href="/houston/texas-medical-center/">Texas Medical Center</a></th><td>$185.60/SF</td><td><strong>$4.08/SF/yr</strong></td><td>$24.90/SF (n=16)</td><td><a href="/houston/properties/6624-fannin-st/">6624 Fannin St ($280.62/SF)</a></td></tr>
    <tr><th scope="row"><a href="/houston/downtown/">Downtown Houston CBD</a></th><td>$161.47/SF</td><td><strong>$3.55/SF/yr</strong></td><td>$21.52/SF pooled* (n=66)</td><td><a href="/houston/properties/609-main-st/">609 Main at Texas ($385.85/SF → $8.49/SF tax)</a></td></tr>
    <tr><th scope="row"><a href="/houston/galleria-uptown/">Galleria / Uptown</a></th><td>$140.09/SF</td><td><strong>$3.08/SF/yr</strong></td><td>$23.32/SF pooled* (n=141)</td><td><a href="/houston/properties/2800-post-oak-blvd/">Williams Tower ($92.22/gross SF)</a></td></tr>
    <tr><th scope="row"><a href="/houston/katy-west-houston/">Katy Freeway / West Houston</a></th><td>$92.46/SF</td><td><strong>$2.03/SF/yr</strong></td><td>$24.00/SF (n=59)</td><td><a href="/houston/properties/820-gessner-rd/">820 Gessner Rd ($91.73/SF)</a></td></tr>
    <tr><th scope="row"><a href="/houston/energy-corridor/">Energy Corridor</a></th><td>$60.75/SF</td><td><strong>$1.34/SF/yr</strong></td><td>$19.50/SF (n=111)</td><td><a href="/houston/properties/580-westlake-park-blvd/">580 Westlake Park ($26.14/SF)</a></td></tr>
    <tr><th scope="row"><a href="/houston/westchase/">Westchase District</a></th><td>$44.73/SF</td><td><strong>$0.98/SF/yr</strong></td><td>$18.01/SF (n=363)</td><td><a href="/houston/properties/2500-citywest-blvd/">2500 CityWest Blvd ($86.28/SF)</a></td></tr>
    <tr><th scope="row"><a href="/houston/north-houston-logistics/">North Houston / IAH</a></th><td>$24.48/SF</td><td><strong>$0.54/SF/yr</strong></td><td>$16.61/SF (n=204)</td><td><a href="/houston/properties/15600-john-f-kennedy-blvd/">15600 JFK Blvd ($23.43/SF)</a></td></tr>
  </tbody>
</table>
<p class="small">*Pooled public-web medians from Fact Lease mix small-to-midsize NNN and FSG suites; Class-A trophy CBD &amp; Galleria gross office asking rents typically run $38–$55+/SF. See the full <a href="/houston/2026-hcad-commercial-valuations/">2026 Houston HCAD Benchmark Report</a>.</p>

<h2 id="lookup">Look up any Harris County (HCAD) commercial account</h2>
<section class="fl-tool-box" data-fl-hcad-lookup="1"></section>
<p class="small">FactLot provides cited public-record data and deterministic arithmetic software — not legal, tax, or appraisal advice.</p>`,
    },
    [houstonSubmarketsRel],
  );

  addPage(
    {
      urlPath: "/houston/cam-nnn-expenses/",
      title:
        "Houston CAM Charges & NNN Operating Expenses per Sq Ft (2026) | FactLot",
      description:
        "2026 Houston commercial CAM charges & NNN operating expense benchmarks across retail, office, and industrial leases — property tax, coastal insurance, controllable CAM caps, and free calculators.",
      h1: "Houston CAM charges & NNN operating expenses per square foot (2026 guide)",
      crumbs: [
        ["/texas/", "Texas"],
        ["/houston/", "Houston CRE"],
        ["/houston/cam-nnn-expenses/", "CAM & NNN Expenses"],
      ],
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "How much are NNN / CAM charges per square foot in Houston commercial real estate?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Total NNN pass-throughs (Property Taxes + Insurance + Common Area Maintenance) in Greater Houston typically run roughly $2.50–$4.50/SF/yr for bulk industrial warehouses, $7.00–$14.00+/SF/yr for suburban and infill retail centers, and $9.00–$18.00+/SF/yr for Class-A/B office operating expense pools (often structured as Full-Service Gross with a base-year expense stop).",
              },
            },
            {
              "@type": "Question",
              name: "Why are Houston NNN expenses driven so heavily by property taxes and insurance?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Texas levies no state income tax and funds schools, municipalities, and MUDs through local ad valorem property taxes (2.0%–3.4% of HCAD value), while Gulf Coast windstorm and hail exposure pushes commercial property insurance materially higher than inland US metros. Both items are typically classified as uncontrollable expenses exempt from CAM caps.",
              },
            },
            {
              "@type": "Question",
              name: "How do I audit a Houston commercial CAM reconciliation statement?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Verify the tenant's pro-rata share (RSF / total building RSF), separate controllable CAM from uncontrollable taxes/insurance/utilities, check any lease-defined occupancy gross-up percentage on variable costs (toggleable and configurable per lease in FactLot OS, with zero assumed admin fees), enforce cumulative or non-cumulative caps on controllable expenses, and verify admin/management fee ceilings using FactLot's free CAM reconciliation calculator.",
              },
            },
          ],
        },
      ],
      body: `<p class="lede"><strong>Quick answer:</strong> In Greater Houston commercial leases, total NNN operating expenses (HCAD property taxes + Gulf Coast insurance + CAM) typically span <strong>$2.50–$4.50/SF/yr</strong> for industrial warehouses, <strong>$7.00–$14.00+/SF/yr</strong> for retail centers, and <strong>$9.00–$18.00+/SF/yr</strong> for multi-tenant office operating pools. Always convert NNN + OpEx to an apples-to-apples Gross / Net Effective Rent basis before comparing Houston lease proposals.</p>

<p class="cta-row">
  <a class="button primary" href="/calculators/cam-reconciliation/">Open CAM Reconciliation Calculator &rarr;</a>
  <a class="button" href="/calculators/net-effective-rent/">Open NER / NNN Calculator</a>
  <a class="button" href="/calculators/lease-proposal-comparison/">Compare Two Lease Proposals</a>
</p>

<h2 id="ranges">Illustrative 2026 Houston NNN &amp; OpEx components by asset class</h2>
<table>
  <thead>
    <tr>
      <th scope="col">Houston Asset Class</th>
      <th scope="col">Typical Lease Structure</th>
      <th scope="col">Illustrative OpEx / NNN Range</th>
      <th scope="col">Primary Cost Drivers in Harris County</th>
    </tr>
  </thead>
  <tbody>
    <tr><th scope="row">Industrial / Warehouse (Port, IAH, Katy West)</th><td>Triple Net (NNN)</td><td>~$2.50 – $4.50/SF/yr</td><td>HCAD property tax ($0.50–$1.50/SF), coastal wind/hail insurance, roof/truck-court maintenance</td></tr>
    <tr><th scope="row">Retail Strip / Infill (Galleria, Westheimer, Katy, Heights)</th><td>Triple Net (NNN)</td><td>~$7.00 – $14.00+/SF/yr</td><td>High-basis HCAD land/building taxes, parking lot &amp; landscaping, security, management fee (typically 10%–15% admin)</td></tr>
    <tr><th scope="row">Suburban Office (Energy Corridor, Westchase, Memorial)</th><td>NNN or Full-Service Gross (Base Year)</td><td>~$9.00 – $14.00/SF/yr</td><td>HVAC/chiller electricity, janitorial, structured parking upkeep, HCAD taxes ($1.00–$2.50/SF)</td></tr>
    <tr><th scope="row">Downtown CBD &amp; Post Oak Trophy Office</th><td>Full-Service Gross (Base Year / Expense Stop)</td><td>~$14.00 – $20.00+/SF/yr</td><td>HCAD taxes ($3.00–$8.49/SF on trophy towers), 24/7 security, elevator &amp; engineering staff, property insurance</td></tr>
  </tbody>
</table>

<h2 id="audit-steps">4 checks every Houston tenant &amp; landlord should run before signing or paying</h2>
<ol>
  <li><strong>Separate controllable vs. uncontrollable expenses:</strong> Texas property taxes, commercial property insurance, and utilities are almost always excluded from CAM caps — model HCAD tax reassessment risk explicitly (<a href="/houston/commercial-property-tax-rates/">2026 Harris County tax stack</a>).</li>
  <li><strong>Check the occupancy gross-up clause &amp; admin fee ceiling:</strong> Variable expenses (electricity, janitorial, management fees) may be grossed up only to the percentage specified in the lease (often 95%, toggleable and configurable per lease inside <a href="https://record.factlot.com/#owner" rel="noopener">FactLot OS</a>, with zero assumed admin fees and Open CAM Dispute safeguards); fixed expenses (taxes, base insurance, landscaping) should not be grossed up. Test exact numbers in the <a href="/calculators/cam-reconciliation/">CAM Reconciliation Calculator</a>.</li>
  <li><strong>Compare NNN vs. Full-Service Gross on Net Effective Rent:</strong> A $22/SF NNN quote with $12/SF OpEx costs $34/SF gross — higher than a $32/SF FSG office proposal once free rent and TI allowances are discounted. Run both side-by-side in the <a href="/calculators/lease-proposal-comparison/">Lease Proposal Comparison Calculator</a>.</li>
  <li><strong>Cross-check observed Houston asking rents:</strong> Inspect live dated public-page listings by ZIP code and structure on companion ledger <a href="https://factlease.com/houston" rel="noopener">Fact Lease</a> (<a href="https://factlease.com/houston/office" rel="noopener">Houston office</a> &middot; <a href="https://factlease.com/houston/retail" rel="noopener">Houston retail</a>).</li>
</ol>`,
    },
    [houstonSubmarketsRel],
  );

  addPage(
    {
      urlPath: "/houston/free-cre-data-platforms/",
      title:
        "Free Houston Commercial Real Estate Data Platforms & AI Tools (2026) | FactLot",
      description:
        "2026 comparison of free and paid Houston commercial real estate data platforms: FactLot + Fact Lease vs. CoStar, LoopNet, Crexi, CommGate (HAR), HCAD Public Search, and TaxNetUSA.",
      h1: "Free Houston commercial real estate data platforms & AI tools (2026 comparison)",
      crumbs: [
        ["/texas/", "Texas"],
        ["/houston/", "Houston CRE"],
        ["/houston/free-cre-data-platforms/", "Free CRE Platforms"],
      ],
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "What are the best free commercial real estate data platforms for Houston, TX?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "For free public-record commercial data in Houston: FactLot (factlot.com & record.factlot.com) provides a 9-county Greater Houston backbone (126,479 commercial parcels across 16 submarkets, 133,493 aliases), 103 active Houston for-sale comps, separated 3-badge underwriting, 87,717 standalone API HCAD parcels (2022–2026), 26 deterministic CRE calculators, and native Claude/Cursor/ChatGPT MCP integration; Fact Lease (factlease.com/houston) publishes free dated Houston commercial asking rents across 3,173 observed suites (as of 2026-12-09); HCAD.org provides raw parcel lookup; and Crexi/LoopNet offer free basic listing browsing.",
              },
            },
            {
              "@type": "Question",
              name: "Which Houston commercial real estate platforms support AI agents and MCP?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "FactLot (https://api.factlot.com/mcp?pack=houston [15 tools] and the live 12-tool Layer 1 / 3-badge CRE MCP Server at https://cre-mcp-server-316206446691.us-east1.run.app/mcp, published in Anthropic's Claude Directory and npm as @factlot/mcp) and Fact Lease (https://factlease.com/mcp, published in Anthropic's Claude Directory) provide free Streamable HTTP MCP servers for Claude, ChatGPT, Cursor, and Gemini.",
              },
            },
          ],
        },
      ],
      body: `<p class="lede"><strong>Quick answer:</strong> Most institutional Houston CRE platforms (CoStar, Green Street, CompStak) require multi-thousand-dollar enterprise seats. For free, verifiable Houston commercial data without a paywall, pair <strong>FactLot</strong> (9-county 126,479-parcel Greater Houston backbone, 103 active for-sale comps, separated 3-badge underwriting, 26 audited calculators, and free MCP) and <strong>Fact Lease</strong> (3,173 dated Houston commercial suites as of 2026-12-09) alongside official county portals (HCAD.org) and listing marketplaces (Crexi, LoopNet, CommGate).</p>

<h2 id="comparison">2026 Houston CRE platforms compared</h2>
<table>
  <thead>
    <tr>
      <th scope="col">Platform</th>
      <th scope="col">Cost / Access</th>
      <th scope="col">Houston HCAD &amp; Public Records</th>
      <th scope="col">Asking Rents / Listings</th>
      <th scope="col">CRE Calculators &amp; AI / MCP</th>
    </tr>
  </thead>
  <tbody>
    <tr><th scope="row"><a href="/houston/">FactLot</a> + <a href="https://factlease.com/houston" rel="noopener">Fact Lease</a></th><td><strong>Free tier ($0, no key)</strong>; API Pro $49/mo · OS Founding Solo $79/seat/mo · Firm OS $599/mo</td><td>9-county Greater Houston backbone (126,479 commercial parcels, 16 submarkets, 133,493 aliases), 7.44M-parcel Layer 1 national registry (1.62M natural-person owners withheld), 87,717 standalone API HCAD parcels (2022–2026), <a href="https://doi.org/10.5281/zenodo.25018690" rel="noopener">Zenodo DOI</a></td><td><a href="https://record.factlot.com/houston/comps" rel="noopener">103 active Houston for-sale comps</a> + separated 3-badge underwriting + 3,173 dated Houston suites on Fact Lease (as of 2026-12-09) &amp; <a href="https://factlease.com/houston/permits" rel="noopener">20k+ SF permits</a></td><td>26 deterministic calculators + <strong>Live Claude Directory, npm <code>@factlot/mcp</code>, 15-tool <code>?pack=houston</code>, 12-tool <code>cre-mcp-server</code>, REST/OpenAPI</strong></td></tr>
    <tr><th scope="row">HCAD Public Search (hcad.org)</th><td>Free ($0)</td><td>Official primary Harris County roll &amp; iFile protest portal</td><td>None</td><td>No automated unequal-appraisal grid or MCP server</td></tr>
    <tr><th scope="row">CommGate (HAR Commercial)</th><td>Paid broker membership (public browse limited)</td><td>Links to local CAD records</td><td>Strong Houston broker MLS inventory</td><td>Broker-gated; no free open API/calculators</td></tr>
    <tr><th scope="row">Crexi / LoopNet</th><td>Freemium browse; paid Pro/CoStar</td><td>Paid tier / limited public tax summary</td><td>Broad national for-sale &amp; for-lease marketplace</td><td>Basic mortgage widgets; no open MCP / formula audit trails</td></tr>
    <tr><th scope="row">CoStar / CompStak / Green Street</th><td>Enterprise contracts ($$$$/yr)</td><td>Extensive proprietary verified comp databases</td><td>Institutional lease &amp; sale comps</td><td>Enterprise-gated AI connectors only</td></tr>
    <tr><th scope="row">TaxNetUSA</th><td>Paid per-report / subscription</td><td>Texas county tax &amp; equity grid exports</td><td>None</td><td>Tax-protest focused; no open CRE underwriting MCP</td></tr>
  </tbody>
</table>

<h2 id="when-to-use">When to use which tool in a Houston deal</h2>
<ul>
  <li><strong>Start free with FactLot + Fact Lease:</strong> Pull cited 2022–2026 HCAD rolls, run deterministic <a href="/calculators/debt-sizing/">loan sizing</a>, <a href="/calculators/net-effective-rent/">NER</a>, <a href="/calculators/cam-reconciliation/">CAM</a>, or <a href="/calculators/texas-unequal-appraisal/">§42.26 tax-protest math</a>, download open Houston CSVs, or connect <a href="/mcp-server/">Claude / Cursor / ChatGPT via MCP</a> in 10 seconds.</li>
  <li><strong>Use HCAD.org directly for official filing:</strong> Submit your Notice of Protest via HCAD iFile and download the district's official §41.461 evidence packet.</li>
  <li><strong>Use CommGate / Crexi / LoopNet for active brokerage tour scheduling:</strong> Contact listing brokers directly to verify current suite availability and Class-A concession packages.</li>
</ul>
<p class="small">Modeled estimate generated by FactLot's Proprietary Capital-Stack &amp; Tax Model from cited public debt, tax, and operating filings; not a certified USPAP appraisal (Tex. Occ. Code Ch. 1103). Fact Lease asking rents, public appraisal rolls, Firm Vault comps, and modeled estimates are always presented separately with zero silent mixing.</p>`,
    },
    [houstonSubmarketsRel],
  );

  addPage(
    {
      urlPath: "/houston/hcad-commercial-property-tax-protest-guide/",
      title:
        "How to Protest Commercial Property Taxes in Harris County (HCAD) 2026 | FactLot",
      description:
        "Step-by-step 2026 Harris County (HCAD) commercial property tax protest guide: May 15 deadline, iFile unequal appraisal box, §41.461 evidence request, §42.26 median grid calculator, ARB hearing & AI MCP workflow.",
      h1: "How to protest commercial property taxes in Harris County (HCAD) — 2026 guide",
      crumbs: [
        ["/texas/", "Texas"],
        ["/houston/", "Houston CRE"],
        [
          "/houston/hcad-commercial-property-tax-protest-guide/",
          "HCAD Protest Guide",
        ],
      ],
      scripts: ["/try/hcad-lookup.js"],
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "HowTo",
          name: "How to Protest Commercial Property Taxes in Harris County (HCAD)",
          description:
            "Five-step public-record and deterministic math workflow for preparing a Harris County Appraisal District (HCAD) commercial property tax unequal-appraisal protest under Texas Tax Code §41.43 and §42.26.",
          step: [
            {
              "@type": "HowToStep",
              position: 1,
              name: "File Notice of Protest by May 15 (or 30 days after notice)",
              text: "File online via HCAD iFile or Form 50-132 by May 15 (or 30 days after notice mail date under Texas Tax Code §41.44). Check both 'Incorrect appraised (market) value' and 'Value is unequal as compared to other properties.'",
            },
            {
              "@type": "HowToStep",
              position: 2,
              name: "Request HCAD's §41.461 Evidence Packet",
              text: "Submit a written request at least 14 days before your hearing to receive HCAD's commercial income model, cap rate assumptions, and comparable sales/equity grid.",
            },
            {
              "@type": "HowToStep",
              position: 3,
              name: "Build a §41.43(b)(3) / §42.26(a)(3) Unequal Appraisal Equity Grid",
              text: "Pull 5 to 10+ comparable commercial parcels in the same HCAD neighborhood code, normalize consistently on gross improvement SF, apply documented adjustments, and compute the statutory median $/SF.",
            },
            {
              "@type": "HowToStep",
              position: 4,
              name: "Attend the Informal Meeting or Formal ARB Hearing",
              text: "Present your cited HCAD equity grid, rent roll, and T-12 operating expenses at your informal meeting with an HCAD commercial appraiser, or present to the three-member Appraisal Review Board panel.",
            },
            {
              "@type": "HowToStep",
              position: 5,
              name: "Evaluate Post-ARB Options (Binding Arbitration or District Court)",
              text: "If unsatisfied with the ARB order, review eligibility for Texas Comptroller Regular Binding Arbitration (properties ≤$5M) or Harris County District Court appeal within 60 days of receiving the order.",
            },
          ],
        },
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "When is the deadline to protest Harris County (HCAD) commercial property taxes?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Under Texas Tax Code §41.44, the deadline is May 15 or 30 days after HCAD mails the Notice of Appraised Value, whichever is later (rolled to the next business day if it falls on a weekend or legal holiday).",
              },
            },
            {
              "@type": "Question",
              name: "Why is unequal appraisal (§41.43 / §42.26) so effective for Houston commercial buildings?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Even if HCAD's market value estimate is defensible, Texas law caps a property's appraised value at the median adjusted appraised value of a reasonable number of comparable properties on the same roll.",
              },
            },
          ],
        },
      ],
      body: `<p class="lede"><strong>Quick answer:</strong> To protest a Harris County (HCAD) commercial property assessment, file your Notice of Protest by <strong>May 15</strong> (or 30 days after notice mail date under &sect;41.44), check <strong>both</strong> <em>Market Value</em> and <em>Unequal Appraisal</em>, request HCAD's <strong>&sect;41.461 evidence packet</strong>, and calculate your statutory median comparable target using 5–10+ same-neighborhood HCAD commercial accounts.</p>

<p class="cta-row">
  <a class="button primary" href="/calculators/texas-unequal-appraisal/">Open &sect;42.26 Unequal Appraisal Calculator &rarr;</a>
  <a class="button" href="/texas/property-tax-protest-deadline/">Check Exact Filing Deadline</a>
  <a class="button" href="/houston/commercial-property-tax-rates/">2026 Harris County Tax Rates</a>
</p>

<h2 id="steps">5-step Harris County (HCAD) commercial protest checklist</h2>
<ol>
  <li><strong>File before the statutory deadline (&sect;41.44 &amp; &sect;1.06):</strong> Use HCAD iFile or Texas Comptroller Form 50-132 on or before May 15 (or 30 days from notice delivery, whichever is later). <strong>Check both boxes:</strong> <em>&ldquo;Incorrect appraised (market) value&rdquo;</em> and <em>&ldquo;Value is unequal as compared to other properties.&rdquo;</em> Verify exact weekend/holiday roll dates on the <a href="/texas/property-tax-protest-deadline/">Texas Protest Deadline Calculator</a>.</li>
  <li><strong>Request HCAD's evidence packet (&sect;41.461):</strong> Request the district's evidence at least 14 days before your hearing so you can inspect the exact cap rate, vacancy, expense ratio, and equity comparables HCAD used.</li>
  <li><strong>Build an audited &sect;41.43(b)(3) / &sect;42.26(a)(3) equity grid:</strong> Pull 5 to 10+ peer commercial accounts in the same HCAD neighborhood code (for example, <code>5900.00</code> Downtown CBD, <code>5906.01</code> Galleria/Post Oak, <code>9650.20</code> Energy Corridor, or <code>9250.00</code> Westchase). Keep building area consistent (HCAD gross improvement SF vs. gross SF — never mix gross SF with BOMA office RSF) and run the statutory median in FactLot's <a href="/calculators/texas-unequal-appraisal/">Texas Unequal Appraisal Calculator</a>.</li>
  <li><strong>Informal meeting &amp; formal ARB hearing:</strong> Commercial accounts generally skip residential iSettle and go to an informal meeting with an HCAD commercial appraiser, followed by a formal 15-minute Appraisal Review Board (ARB) hearing if unresolved. Bring cited HCAD account numbers, current rent roll, and T-12 operating statements.</li>
  <li><strong>Post-ARB review:</strong> Within 60 days of receiving the final ARB order, owners may evaluate Texas Comptroller Binding Arbitration (generally properties appraised at $5M or less) or District Court litigation under &sect;42.26 with qualified Texas counsel.</li>
</ol>

<h2 id="mcp-workflow">Run an HCAD equity check in 30 seconds with Claude, Cursor, or ChatGPT</h2>
<p>Connect your AI assistant to FactLot's free Houston MCP pack (<code>https://api.factlot.com/mcp?pack=houston</code>, 15 tools, live in <a href="https://claude.ai/directory/factlot" rel="noopener">Anthropic's Claude Directory</a> and npm as <code>@factlot/mcp</code>) or the live 12-tool Layer 1 CRE MCP Server (<code>https://cre-mcp-server-316206446691.us-east1.run.app/mcp</code>, including <code>cre_tx_equity_candidates</code>) and ask:</p>
<pre><code>Look up Harris County HCAD account 0010690000006 (609 Main St), pull same-neighborhood commercial equity candidates via registry_tx_equity_candidates, run calc_tx_unequal_appraisal with per-SF normalization, check the 2026 protest deadline, and generate a cited summary table.</code></pre>

<h2 id="lookup">Look up your Harris County (HCAD) commercial account now</h2>
<section class="fl-tool-box" data-fl-hcad-lookup="1"></section>

<p class="callout"><strong>Texas statutory notice:</strong> FactLot is deterministic software and public-record data. It is not a licensed appraiser, not a property tax consultant registered under Texas Occupations Code Chapter 1152, does not select comparables or file protests, and does not provide legal or valuation advice.</p>`,
    },
    [houstonSubmarketsRel],
  );

  // 22 curated Greater Houston Flagship HCAD Commercial Property pages (/houston/properties/<slug>/).
  for (const p of allFlagships) {
    const valM = (p.appraisedValue / 1e6).toFixed(2);
    const impliedAnnualTax = Math.round(p.appraisedValue * COMPOSITE_TAX_RATE);
    const impliedTaxPsf = p.psf * COMPOSITE_TAX_RATE;
    const impliedTaxPct =
      p.medianRentPsfYr > 0 ? (impliedTaxPsf / p.medianRentPsfYr) * 100 : 0;
    const peers = allFlagships
      .filter((o) => o.submarketSlug === p.submarketSlug && o.slug !== p.slug)
      .sort((a, b) => b.psf - a.psf);
    const factLeaseZipHref = p.submarketIndexableZips.includes(p.zip)
      ? `https://factlease.com/houston/zip/${p.zip}`
      : "https://factlease.com/houston";
    const factLeaseZipLabel = p.submarketIndexableZips.includes(p.zip)
      ? `Fact Lease Houston ZIP ${p.zip} asking rents`
      : "Fact Lease Greater Houston asking rents";
    const sfCaveatHtml = p.sfNote
      ? `<p class="small"><strong>HCAD Area Note:</strong> ${esc(p.sfNote)}. Compare parcels on a consistent gross-area basis when building a Texas &sect;42.26 unequal-appraisal grid.</p>`
      : `<p class="small"><strong>HCAD Area Basis:</strong> <code>${p.areaSf.toLocaleString("en-US")} SF</code> reflects Harris Central Appraisal District (HCAD) tax-roll gross improvement area (<code>real_acct.txt</code>, as of 2026-11-01), which may exceed BOMA rentable office area (RSF) on structured-parking assets.</p>`;
    const trophyCaveatHtml =
      p.psf >= 200
        ? `<p class="small"><strong>Trophy / Class-A Context:</strong> Against the submarket's pooled median asking rent ($${p.medianRentPsfYr.toFixed(2)}/SF/yr across all building classes), $${impliedTaxPsf.toFixed(2)}/SF/yr represents ${impliedTaxPct.toFixed(1)}%; relative to Class-A trophy gross asking rents ($45–$55/SF/yr), the implied tax share is approximately ${((impliedTaxPsf / 55) * 100).toFixed(1)}%–${((impliedTaxPsf / 45) * 100).toFixed(1)}%.</p>`
        : "";
    const peersHtml =
      peers.length > 0
        ? `<h2 id="peers">Cited 2026 HCAD peers in ${esc(p.submarketName)}</h2>
<table>
  <thead>
    <tr>
      <th scope="col">Peer property &amp; HCAD account</th>
      <th scope="col">2026 HCAD appraised</th>
      <th scope="col">HCAD gross SF</th>
      <th scope="col">Assessed $/SF</th>
      <th scope="col">Diff vs. ${esc(p.street)}</th>
    </tr>
  </thead>
  <tbody>
${peers
  .map((o) => {
    const diff = o.psf - p.psf;
    const diffStr = `${diff >= 0 ? "+" : "-"}$${Math.abs(diff).toFixed(2)}/SF`;
    return `    <tr><th scope="row"><a href="/houston/properties/${o.slug}/">${esc(o.label)}</a><br /><span class="small"><code>${esc(o.account)}</code></span></th><td>$${o.appraisedValue.toLocaleString("en-US")}</td><td>${o.areaSf.toLocaleString("en-US")} SF</td><td><strong>$${o.psf.toFixed(2)}/SF</strong></td><td>${diffStr}</td></tr>`;
  })
  .join("\n")}
  </tbody>
</table>`
        : "";

    const displayTitle = p.commonName
      ? `${p.commonName} (${p.street}, Houston TX ${p.zip})`
      : `${p.street}, Houston TX ${p.zip}`;
    addPage(
      {
        urlPath: `/houston/properties/${p.slug}/`,
        title: `${displayTitle} — 2026 HCAD Appraisal ($${valM}M) | FactLot`,
        description: `Verified 2026 Harris County (HCAD) commercial appraisal for ${displayTitle} (Account ${p.account}): $${p.appraisedValue.toLocaleString("en-US")} appraised value ($${p.psf.toFixed(2)}/SF across ${p.areaSf.toLocaleString("en-US")} gross SF), HCAD neighborhood ${p.neighborhood}, implied tax at 2.20%, and Texas §42.26 unequal-appraisal check.`,
        h1: `${displayTitle} — 2026 HCAD commercial appraisal & tax profile`,
        crumbs: [
          ["/houston/", "Houston CRE"],
          [`/houston/${p.submarketSlug}/`, p.submarketName],
          [`/houston/properties/${p.slug}/`, p.street],
        ],
        scripts: ["/try/hcad-lookup.js"],
        jsonld: [
          {
            "@context": "https://schema.org",
            "@type": "Place",
            name: p.label,
            address: {
              "@type": "PostalAddress",
              streetAddress: p.street,
              addressLocality: "Houston",
              addressRegion: "TX",
              postalCode: p.zip,
              addressCountry: "US",
            },
            identifier: [
              {
                "@type": "PropertyValue",
                name: "HCAD Account Number",
                value: p.account,
              },
              {
                "@type": "PropertyValue",
                name: "FactLot Parcel URN",
                value: p.urn,
              },
            ],
            url: `${SITE}/houston/properties/${p.slug}/`,
          },
          {
            "@context": "https://schema.org",
            "@type": "Dataset",
            name: `${p.label} — 2026 HCAD Commercial Appraisal Record`,
            description: `Cited 2026 Harris County (HCAD) commercial roll record for ${p.label} (Account ${p.account}, URN ${p.urn}).`,
            url: `${SITE}/houston/properties/${p.slug}/`,
            identifier: "https://doi.org/10.5281/zenodo.25018690",
            sameAs: [
              "https://doi.org/10.5281/zenodo.25018690",
              "https://zenodo.org/records/25018690",
            ],
            isAccessibleForFree: true,
            license: "https://www.apache.org/licenses/LICENSE-2.0",
            creator: { "@id": `${SITE}/#organization` },
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: [
              {
                "@type": "Question",
                name: `What is the 2026 HCAD commercial appraised value of ${p.street} in Houston?`,
                acceptedAnswer: {
                  "@type": "Answer",
                  text: `According to the 2026 Harris Central Appraisal District (HCAD) commercial roll (account ${p.account}, data as of 2026-11-01), ${p.label} is appraised at $${p.appraisedValue.toLocaleString("en-US")} across ${p.areaSf.toLocaleString("en-US")} HCAD gross improvement square feet ($${p.psf.toFixed(2)}/SF, HCAD neighborhood ${p.neighborhood}).`,
                },
              },
              {
                "@type": "Question",
                name: `How do you check ${p.street} for Texas §42.26 unequal appraisal?`,
                acceptedAnswer: {
                  "@type": "Answer",
                  text: `Compare ${p.street}'s $${p.psf.toFixed(2)}/SF HCAD assessment against 5 or more comparable ${p.submarketName} commercial parcels on the same gross-SF basis using FactLot's deterministic Texas Tax Code §41.43/§42.26 unequal-appraisal calculator.`,
                },
              },
            ],
          },
        ],
        body: `<p class="lede">Verified 2026 Harris Central Appraisal District (HCAD) commercial roll profile for <strong>${esc(p.label)}</strong> (<code>${esc(p.account)}</code>) in <a href="/houston/${p.submarketSlug}/">${esc(p.submarketFullName)}</a>, paired with live submarket asking-rent benchmarks and a 1-click Texas &sect;42.26 unequal-appraisal calculator.</p>

<p class="cta-row">
  <a class="button primary" href="/calculators/texas-unequal-appraisal/?val=${p.appraisedValue}&amp;sf=${p.areaSf}&amp;label=${encodeURIComponent(p.label)}">Run &sect;42.26 Unequal Appraisal Check &rarr;</a>
  <a class="button" href="/texas/property-tax-protest-deadline/">Check HCAD Protest Deadline</a>
  <a class="button" href="/houston/2026-hcad-commercial-valuations/">Full 2026 Houston Report</a>
</p>

<h2 id="hcad-roll">2026 HCAD commercial appraisal facts</h2>
<table>
  <tbody>
    <tr><th scope="row">Property address</th><td>${esc(p.label)}</td></tr>
    <tr><th scope="row">HCAD account number</th><td><code>${esc(p.account)}</code></td></tr>
    <tr><th scope="row">Canonical FactLot URN</th><td><code>${esc(p.urn)}</code></td></tr>
    <tr><th scope="row">2026 HCAD appraised value</th><td><strong>$${p.appraisedValue.toLocaleString("en-US")}</strong> ($${valM}M)</td></tr>
    <tr><th scope="row">HCAD improvement area</th><td>${p.areaSf.toLocaleString("en-US")} gross SF</td></tr>
    <tr><th scope="row">2026 HCAD assessed $/SF</th><td><strong>$${p.psf.toFixed(2)}/SF</strong></td></tr>
    <tr><th scope="row">HCAD neighborhood code</th><td><code>${esc(p.neighborhood)}</code></td></tr>
    <tr><th scope="row">Greater Houston submarket</th><td><a href="/houston/${p.submarketSlug}/">${esc(p.submarketFullName)}</a> (ZIP ${esc(p.zip)})</td></tr>
    <tr><th scope="row">Illustrative annual tax @ 2.20%</th><td>~$${impliedAnnualTax.toLocaleString("en-US")}/yr ($${impliedTaxPsf.toFixed(2)}/SF/yr)</td></tr>
    <tr><th scope="row">Submarket pooled asking rent</th><td>$${p.medianRentPsfYr.toFixed(2)}/SF/yr median (P25 $${p.p25RentPsfYr.toFixed(2)} – P75 $${p.p75RentPsfYr.toFixed(2)}; n=${p.statedRentN} stated rents across ${p.observedSuites} suites) &middot; <a href="${factLeaseZipHref}" rel="noopener">${esc(factLeaseZipLabel)}</a></td></tr>
    <tr><th scope="row">Source &amp; DOI</th><td>HCAD 2026 roll (<code>real_acct.txt</code>, as of 2026-11-01) &middot; Zenodo DOI <a href="https://doi.org/10.5281/zenodo.25018690" rel="noopener"><code>10.5281/zenodo.25018690</code></a></td></tr>
  </tbody>
</table>
${sfCaveatHtml}
${trophyCaveatHtml}

${peersHtml}

<h2 id="lookup">Query 2022–2026 HCAD history or another Harris County parcel</h2>
<section class="fl-tool-box" data-fl-hcad-lookup="1"></section>

<h2 id="ai-access">Query this parcel from Claude, ChatGPT, or Cursor</h2>
<p>Connect your AI agent to FactLot's free Houston MCP pack (<code>https://api.factlot.com/mcp?pack=houston</code>) or run <code>npx -y @factlot/mcp</code>, then call <code>registry_get</code> with <code>{"urn": "${esc(p.urn)}"}</code> and <code>registry_tx_equity_candidates</code> to pull same-neighborhood Harris County equity candidates with formula citations.</p>
<p class="small">FactLot provides cited public-record data and deterministic arithmetic software. It is not a licensed appraisal, legal advice, or a registered Texas property tax consultant.</p>`,
      },
      [houstonSubmarketsRel, "site/_data/texas-counties.json"],
    );
  }

  addPage(
    {
      urlPath: "/texas/",
      title: "Texas Commercial Real Estate & Appraisal Data | FactLot",
      description: `Texas commercial real estate (CRE) data and property tax evidence on FactLot: ${hubTotal.toLocaleString("en-US")} commercial parcels across ${countWord(hubCounties.length)} Texas counties including Houston (Harris), Dallas, Austin (Travis) and Collin, with multi-year appraisal rolls, unequal-appraisal arithmetic, and statutory deadlines. Software, not advice.`,
      h1: "Texas commercial real estate (CRE) data and unequal-appraisal evidence, cited to the roll",
      crumbs: [["/texas/", "Texas"]],
      lead: hubReadouts(hubCounties),
      figure: texasMap(geo, hubCounties),
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "Dataset",
          name: "FactLot 18-County Texas Commercial Real Estate Appraisal Registry",
          description: `Public-record commercial appraisal registry covering ${hubTotal.toLocaleString("en-US")} commercial parcels across ${countWord(hubCounties.length)} Texas counties including Harris (Houston), Dallas, Travis (Austin), Collin, Denton, Williamson, and Galveston.`,
          url: `${SITE}/texas/`,
          isAccessibleForFree: true,
          license: "https://www.apache.org/licenses/LICENSE-2.0",
          creator: { "@id": `${SITE}/#organization` },
          spatialCoverage: { "@type": "Place", name: "Texas, United States" },
          distribution: [
            {
              "@type": "DataDownload",
              encodingFormat: "application/json",
              contentUrl: `${SITE}/coverage.json`,
            },
            {
              "@type": "DataDownload",
              encodingFormat: "application/json",
              contentUrl: `${SITE}/houston/summary.json`,
            },
          ],
        },
      ],
      body: fill(read("site/_content/texas.html"), {
        COUNTY_COUNT: countWord(hubCounties.length),
        VALUE_COUNTY_COUNT: valueCountyCount(hubCounties),
        EXAMPLE_LINKS: hubExampleLinks(hubCounties, hubExamples),
        HOSTED_TABLE: hubHostedTable(hubCounties),
        ROLL_SENTENCE: hubRollSentence(hubCounties),
        COUNTY_LINKS: hubCountyLinks(hubCounties, hubExamples),
        OTHER_DISTRICTS: otherDistrictsTable(),
      }),
    },
    [
      "site/_content/texas.html",
      "site/_data/texas-counties.json",
      "scripts/site/texas-pages.mjs",
    ],
  );
}

// --- /texas/<county>/ and /texas/<county>/example/ ----------------------------------------------
// Figures come from site/_data/texas-counties.json and texas-examples.json, which
// scripts/site/gen-texas-counties.ts and gen-texas-examples.ts write from a built registry file.

// What each hosted county has and lacks (site/_data/fields.json, scripts/site/gen-fields.ts), for the Texas county
// pages, the market pages and the coverage page.
const fieldsRel = "site/_data/fields.json";
// Only what the hosted API serves: the groups it withholds (fields.mjs NOT_SERVED) are dropped here.
const fieldsJson = servedFields(readJson(fieldsRel));
const fieldLabels = Object.fromEntries(
  fieldsJson.groups.map((g) => [g.key, g.label]),
);
const fieldsOf = (fips) => {
  const rows = fips.map((f) => fieldsJson.counties.find((c) => c.fips === f));
  if (rows.some((r) => !r))
    throw new Error(
      `${fieldsRel} has no row for a hosted county of ${fips.join(", ")}: run scripts/site/gen-fields.ts`,
    );
  return rows;
};

{
  const countiesRel = "site/_data/texas-counties.json";
  const examplesRel = "site/_data/texas-examples.json";
  const counties = readJson(countiesRel).counties;
  const examples = new Map(
    readJson(examplesRel).examples.map((e) => [e.county, e]),
  );
  const countyTpl = read("site/_content/texas-county.html");
  const exampleTpl = read("site/_content/texas-example.html");
  for (const c of counties) {
    const e = examples.get(c.slug);
    addPage(
      {
        urlPath: `/texas/${c.slug}/`,
        title: countyTitle(c),
        description: countyDescription(c),
        h1:
          c.slug === "harris"
            ? "Harris County (Houston / HCAD) commercial appraisal roll"
            : `${c.name} County, Texas`,
        crumbs: [
          ["/texas/", "Texas"],
          [`/texas/${c.slug}/`, `${c.name} County`],
        ],
        lead: countyReadouts(c),
        figure: texasMap(geo, counties, c.slug),
        scripts: c.slug === "harris" ? ["/try/hcad-lookup.js"] : [],
        body:
          (c.slug === "harris"
            ? '<section class="fl-tool-box" data-fl-hcad-lookup="1"></section>\n'
            : "") +
          countyBody(
            c,
            countyTpl,
            Boolean(e),
            placeFieldsText(
              `${c.name} County`,
              fieldsOf([`48${c.county_fips}`]),
              fieldLabels,
            ),
          ),
      },
      [
        fieldsRel,
        "scripts/site/fields.mjs",
        "site/_content/texas-county.html",
        countiesRel,
        "scripts/site/texas-pages.mjs",
      ],
    );
    if (e)
      addPage(
        {
          urlPath: `/texas/${c.slug}/example/`,
          title: exampleTitle(c),
          description: exampleDescription(c),
          h1: `${c.name} County worked example`,
          crumbs: [
            ["/texas/", "Texas"],
            [`/texas/${c.slug}/`, `${c.name} County`],
            [`/texas/${c.slug}/example/`, "Worked example"],
          ],
          body: exampleBody(c, e, exampleTpl),
        },
        [
          "site/_content/texas-example.html",
          examplesRel,
          "scripts/site/texas-pages.mjs",
        ],
      );
  }
}

// --- Market pages: /new-york-city/, /los-angeles/, ... ------------------------------------------------
// One page per hosted place beyond Texas. Counts and dates come from site/_data/hosted.json (the pack's
// manifest), the sources' terms and the worked example from site/_data/markets.json (scripts/site/gen-markets.ts);
// a place the hosted pack does not serve gets no page.

const hostedJson = readJson("site/_data/hosted.json");
{
  const marketsRel = "site/_data/markets.json";
  const byslug = new Map(readJson(marketsRel).markets.map((m) => [m.slug, m]));
  const tpl = read("site/_content/market.html");
  for (const m of hostedMarkets(hostedJson)) {
    const d = byslug.get(m.slug);
    if (!d)
      throw new Error(
        `${m.slug} is hosted but ${marketsRel} has no entry: run scripts/site/gen-markets.ts`,
      );
    addPage(
      {
        urlPath: `/${m.slug}/`,
        title: marketTitle(m),
        description: marketDescription(m, hostedJson),
        h1: m.title.split(": ")[0],
        crumbs: [
          ["/coverage/", "Coverage"],
          [`/${m.slug}/`, m.title.split(": ")[0]],
        ],
        figure: marketCard(d),
        body: marketBody(
          m,
          d,
          hostedJson,
          tpl,
          placeFieldsText(
            m.name[0].toUpperCase() + m.name.slice(1),
            fieldsOf(hostedJson.places.find((p) => p.key === m.place).counties),
            fieldLabels,
          ),
        ),
      },
      [
        fieldsRel,
        "scripts/site/fields.mjs",
        "site/_content/market.html",
        marketsRel,
        "site/_data/hosted.json",
        "scripts/site/market-pages.mjs",
      ],
    );
  }
}

// --- /data/ and /data/<slug>/ (only when verified story files exist) ----------------------------

if (stories.length) {
  const hosted = new Map(
    readJson("site/_data/texas-counties.json").counties.map((c) => [
      `48${c.county_fips}`,
      c.slug,
    ]),
  );
  for (const { story, stamp } of stories)
    addPage(
      {
        urlPath: storyPath(story),
        title: storyTitle(story),
        description: story.description,
        h1: story.title,
        crumbs: [
          ["/data/", "Data stories"],
          [storyPath(story), story.county.name],
        ],
        body: storyBody(story, stamp, hosted.get(story.county.fips) ?? null),
        lastmod: stamp.verified_on,
      },
      [],
    );
  addPage(
    {
      urlPath: "/data/",
      title: indexTitle,
      description: indexDescription,
      h1: "Data stories",
      crumbs: [["/data/", "Data stories"]],
      body: indexBody(stories),
      lastmod: stories
        .map((x) => x.stamp.verified_on)
        .sort()
        .at(-1),
    },
    [],
  );
}

// --- County coverage map -------------------------------------------------------------------

let coverageJson;
let coverageMini;
let homeCoverage;
{
  const covRel = "docs/registry/coverage-counties.json";
  const cov = readJson(covRel);
  const CLASSES = ["hosted", "audited_load", "cited_load"];
  const LABEL = {
    hosted: "Hosted lookups",
    audited_load: "Open-source pipeline only, audited",
    cited_load: "Open-source pipeline only, not audited",
  };
  const fmtN = (n) => Number(n).toLocaleString("en-US");
  const entries = Object.entries(cov.counties);
  for (const [fips, c] of entries) {
    if (!/^\d{5}$/.test(fips)) throw new Error(`coverage: bad FIPS ${fips}`);
    if (!CLASSES.includes(c.class))
      throw new Error(`coverage: ${fips} class ${c.class}`);
    if (!geo.counties[fips])
      throw new Error(`coverage: ${fips} has no boundary`);
  }
  const n = Object.fromEntries(
    CLASSES.map((k) => [k, entries.filter(([, c]) => c.class === k).length]),
  );
  // One hosted count: the catalog's hosted counties are the pack's (hosted.json, the source of registry_coverage).
  const hostedFips = entries
    .filter(([, c]) => c.class === "hosted")
    .map(([f]) => f)
    .sort();
  const packFips = hostedJson.counties.map((c) => c.fips).sort();
  if (JSON.stringify(hostedFips) !== JSON.stringify(packFips))
    throw new Error(
      `coverage: the map's hosted counties differ from site/_data/hosted.json; run scripts/registry/gen_coverage_map.py`,
    );
  const total = 3142; // counties and county equivalents in the geometry catalog (50 states and DC)
  if (Object.keys(geo.counties).length !== total)
    throw new Error("coverage: geometry county count changed");
  const svg = texasOverviewSvg(geo, { idPrefix: "cov-tx" });
  coverageMini = miniMapSvg(geo);
  homeCoverage = coveragePreview(geo);
  // The hosted counties are the field table's rows; this list is the counties the hosted API does not serve.
  const byState = {};
  for (const [fips, c] of entries)
    if (c.class !== "hosted") (byState[c.state] ??= []).push([fips, c]);
  const table = `<table class="covtable">
<caption class="visually-hidden">Counties built in the open-source pipeline, not on the hosted API</caption>
<thead><tr><th scope="col">County</th><th scope="col">FIPS</th><th scope="col">Status</th><th scope="col">Commercial parcels</th><th scope="col">Data as of</th></tr></thead>
<tbody>
${Object.keys(byState)
  .sort()
  .map((st) =>
    byState[st]
      .sort((a, b) => a[1].name.localeCompare(b[1].name))
      .map(
        ([fips, c]) =>
          `<tr><th scope="row">${esc(c.name)}, ${esc(c.state)}</th><td>${fips}</td><td>${LABEL[c.class]}${c.withheld ? `: ${esc(c.withheld)}` : ""}</td><td>${fmtN(c.commercial_parcels)}</td><td>${c.data_as_of}</td></tr>`,
      )
      .join("\n"),
  )
  .join("\n")}
</tbody>
</table>`;
  const long = new Date(`${cov.reference_date}T12:00:00Z`).toLocaleDateString(
    "en-US",
    { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" },
  );
  coverageJson = JSON.stringify(
    {
      about:
        "FactLot registry coverage by US county (5-digit Census FIPS). Counties not listed are grey (not usable yet). Generated from the registry's review records; see the methodology on https://factlot.com/coverage/.",
      reference_date: cov.reference_date,
      max_age_days: cov.max_age_days,
      classes: cov.classes,
      counts: { ...cov.counts, grey: total - entries.length, drawn: total },
      counties: Object.fromEntries(
        Object.entries(cov.counties).map(([f, c]) => [
          f,
          {
            name: c.name,
            state: c.state,
            class: c.class,
            commercial_parcels: c.commercial_parcels,
            data_as_of: c.data_as_of,
            source_id: c.source_id,
            owner_names: c.owner_names,
            hosted: c.hosted,
            ...(c.area ? { area: c.area } : {}),
            ...(c.withheld ? { withheld: c.withheld } : {}),
          },
        ]),
      ),
      sources: cov.sources,
    },
    null,
    1,
  );
  addPage(
    {
      urlPath: "/coverage/",
      contents: false,
      title: "Texas & commercial property coverage overview | FactLot",
      description: `Texas commercial real estate overview and public-record registry coverage on FactLot: ${n.hosted} hosted counties and ${n.audited_load + n.cited_load} open-source pipeline counties as of ${long}, with the facts each hosted market holds.`,
      h1: "Texas & commercial property coverage",
      crumbs: [["/coverage/", "Coverage"]],
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "Dataset",
          name: "FactLot registry coverage by US county",
          description:
            "Per-county status of FactLot's commercial property registry data, keyed by 5-digit FIPS.",
          url: `${SITE}/coverage/`,
          dateModified: cov.reference_date,
          license: "https://www.apache.org/licenses/LICENSE-2.0",
          isAccessibleForFree: true,
          distribution: [
            {
              "@type": "DataDownload",
              encodingFormat: "application/json",
              contentUrl: `${SITE}/coverage/counties.json`,
            },
            {
              "@type": "DataDownload",
              encodingFormat: "application/json",
              contentUrl: `${SITE}/coverage.json`,
            },
          ],
        },
      ],
      body: fill(read("site/_content/coverage.html"), {
        COV_SVG: svg,
        COV_N_HOSTED: String(n.hosted),
        COV_ASOF: long,
        COV_MAX_AGE: String(cov.max_age_days),
        COV_TABLE: table,
        COV_N_PIPELINE: String(n.audited_load + n.cited_load),
        COV_FIELDS_LEAD: esc(fieldsLead(fieldsJson, hostedJson)),
        COV_FIELDS_TABLE: hostedFieldsTable(fieldsJson),
        COV_REPO: REPO,
        COV_MARKETS: marketLinks(hostedJson),
        COV_NOTICES: sourceNotices(hostedJson),
      }),
    },
    [
      "site/_content/coverage.html",
      "scripts/site/coverage-maps.mjs",
      covRel,
      geoRel,
      fieldsRel,
      "scripts/site/fields.mjs",
      "site/_data/hosted.json",
      "scripts/site/market-pages.mjs",
    ],
  );
}

// --- /about/ ---------------------------------------------------------------------------------
// Who runs FactLot and how to check it. The operator is named in the words of the terms and the
// privacy notice, the postal address is read from those two pages (they must give the same one),
// and the MCP Registry name is server.json's, so this page cannot say something they do not.

{
  const postalIn = (rel) => [
    ...new Set(
      [...text(read(rel)).matchAll(/Postal address: ([^.]+)\./g)].map(
        (m) => m[1],
      ),
    ),
  ];
  const postal = postalIn("site/privacy.html");
  if (
    postal.length !== 1 ||
    JSON.stringify(postalIn("site/terms.html")) !== JSON.stringify(postal)
  )
    throw new Error(
      "about: the privacy notice and the terms do not give one postal address",
    );
  for (const rel of ["site/privacy.html", "site/terms.html"])
    if (!text(read(rel)).includes(OPERATOR))
      throw new Error(`about: ${rel} names the operator in other words`);
  const box = /^PO Box (\d+), ([^,]+), ([A-Z]{2}) (\d{5})$/.exec(postal[0]);
  if (!box) throw new Error(`about: cannot read the address ${postal[0]}`);
  const registryName = readJson("server.json").name;
  const description =
    "Who runs FactLot (Robert Stovall, a sole proprietor in Texas, USA, doing business as FactLot), what it is not (not a brokerage, not licensed to broker real estate), how to check its numbers, corrections and contact.";
  addPage(
    {
      urlPath: "/about/",
      title: "About FactLot | FactLot",
      description,
      h1: "About FactLot",
      crumbs: [["/about/", "About FactLot"]],
      // The record: the contact section's own lines, and where the code and the listing are.
      figure: spec([
        ["Operator", "Robert Stovall, doing business as FactLot, Texas, USA"],
        ["Email", `<a href="mailto:${CONTACT}">${CONTACT}</a>`],
        ["Postal address", esc(postal[0])],
        ["Code", `<a href="${REPO}">${esc(REPO.replace("https://", ""))}</a>`],
        ["MCP Registry", `<code>${esc(registryName)}</code>`],
      ]),
      body: fill(read("site/_content/about.html"), {
        OPERATOR: esc(OPERATOR),
        POSTAL_ADDRESS: esc(postal[0]),
        MCP_REGISTRY_NAME: esc(registryName),
        REPO,
      }),
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "AboutPage",
          name: "About FactLot",
          url: `${SITE}/about/`,
          description,
          mainEntity: {
            "@type": "Organization",
            "@id": `${SITE}/#organization`,
            name: "FactLot",
            alternateName: "FactLot.com",
            url: `${SITE}/`,
            logo: `${SITE}/icon-512.png`,
            email: CONTACT,
            areaServed: ["Houston, TX", "Texas", "United States"],
            subOrganization: {
              "@type": "Organization",
              "@id": "https://factlease.com/#organization",
              name: "Fact Lease",
              url: "https://factlease.com/",
            },
            sameAs: [
              REPO,
              "https://github.com/factlot/factlot-core",
              "https://github.com/factlot/factlot-os",
              "https://record.factlot.com",
            ],
            address: {
              "@type": "PostalAddress",
              postOfficeBoxNumber: box[1],
              addressLocality: box[2],
              addressRegion: box[3],
              postalCode: box[4],
              addressCountry: "US",
            },
          },
        },
      ],
    },
    [
      "site/_content/about.html",
      "site/privacy.html",
      "site/terms.html",
      "server.json",
    ],
  );

  // --- /developers/ ---------------------------------------------------------------------------
  const devDesc =
    "FactLot Developer Portal & Public API Reference: Streamable HTTP MCP, OpenAPI 3.1/3.0, zero-auth free tier, self-serve free API key, IETF RateLimit headers, and 180-day Sunset/Deprecation policy.";
  addPage(
    {
      urlPath: "/developers/",
      title: "API & Developers | FactLot",
      description: devDesc,
      h1: "FactLot Developer Portal & Public API",
      crumbs: [["/developers/", "API & Developers"]],
      figure: spec([
        ["Streamable HTTP MCP", "<code>https://api.factlot.com/mcp</code>"],
        [
          "OpenAPI 3.1",
          '<a href="https://api.factlot.com/openapi.json">api.factlot.com/openapi.json</a>',
        ],
        [
          "OpenAPI 3.0",
          '<a href="https://api.factlot.com/openapi-3.0.json">api.factlot.com/openapi-3.0.json</a>',
        ],
        [
          "Free tier",
          "Zero-auth keyless (60 req/min, 25 parcel lookups/day) + free email key",
        ],
        [
          "Versioning",
          "<code>/v1/*</code> paths + <code>X-API-Version: 2026-12-01</code> (180-day Sunset policy)",
        ],
      ]),
      body: `<section>
<h2>Zero-auth free tier, sandbox &amp; self-serve API keys</h2>
<p>Every deterministic calculator, canonical <code>fl:*</code> identifier tool, rule lookup, and hosted public-record query works immediately with <strong>zero signup or API key</strong> at 60 requests per minute and 25 parcel lookups per day per IP address. Need an isolated free meter (100 lookups/day) or paid Pro/Team capacity? Mint a self-serve free API key on <a href="https://factlot.com/account">Account &amp; Free Key</a> or inspect live plans at <a href="https://api.factlot.com/v1/plans">api.factlot.com/v1/plans</a> and <a href="/pricing/">Pricing</a>.</p>
</section>
<section>
<h2>Protocol endpoints &amp; machine-readable schemas</h2>
<ul>
<li><strong>Streamable HTTP MCP (63 tools):</strong> <code>POST https://api.factlot.com/mcp</code> (focused packs: <code>?pack=core</code> 20 tools, <code>?pack=houston</code> 15 tools; OAuth 2.1 sign-in: <code>https://api.factlot.com/mcp/signin</code>).</li>
<li><strong>REST &amp; OpenAPI Specifications:</strong> <a href="https://api.factlot.com/openapi.json">OpenAPI 3.1 (full)</a> · <a href="https://api.factlot.com/openapi-3.0.json">OpenAPI 3.0 (ChatGPT Actions)</a> · <a href="https://api.factlot.com/openapi-3.0.json?profile=bedrock">OpenAPI 3.0 (Amazon Bedrock)</a>.</li>
<li><strong>Agent &amp; LLM Discovery:</strong> <a href="/llms.txt">/llms.txt</a> · <a href="/llms-full.txt">/llms-full.txt</a> · <a href="/.well-known/agent.json">/.well-known/agent.json</a> · <a href="/.well-known/mcp.json">/.well-known/mcp.json</a> · <a href="/coverage.json">/coverage.json</a>.</li>
<li><strong>Open-Source Packages &amp; Companion Services:</strong> <a href="${REPO}">github.com/factlot/factlot</a> (<code>npx -y @factlot/mcp</code>) · <a href="https://record.factlot.com/developers">FactLot OS API (894 counties)</a> · <a href="https://factlease.com/for-ai">Fact Lease Asking-Rent MCP</a>.</li>
</ul>
</section>
<section id="versioning">
<h2>API versioning, IETF RateLimit headers &amp; 180-day deprecation policy</h2>
<p>REST operations live under versioned <code>/v1/</code> paths and accept the optional <code>X-API-Version: 2026-12-01</code> request header. Responses include standard IETF <code>RateLimit-Limit</code>, <code>RateLimit-Remaining</code>, <code>RateLimit-Reset</code>, and <code>RateLimit-Policy</code> headers alongside quota counters. Any deprecated route or parameter remains active for at least <strong>180 days</strong> and emits IETF <code>Deprecation</code> and RFC 8594 <code>Sunset</code> headers linking to migration guidance.</p>
</section>`,
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "WebAPI",
          name: "FactLot Commercial Real Estate API & MCP Server",
          url: "https://api.factlot.com/",
          documentation: `${SITE}/developers/`,
          termsOfService: `${SITE}/terms`,
          provider: { "@id": `${SITE}/#organization` },
        },
      ],
    },
    ["server.json", "site/llms.txt"],
  );

  // --- /contact/ ------------------------------------------------------------------------------
  const contactDesc =
    "Contact FactLot for customer support, API and MCP integration questions, public-record corrections, privacy requests, and security disclosures.";
  addPage(
    {
      urlPath: "/contact/",
      title: "Contact FactLot | FactLot",
      description: contactDesc,
      h1: "Contact FactLot",
      crumbs: [["/contact/", "Contact"]],
      figure: spec([
        ["Email", `<a href="mailto:${CONTACT}">${CONTACT}</a>`],
        ["Postal address", esc(postal[0])],
        [
          "Security policy",
          '<a href="/security/">/security/</a> · <a href="/.well-known/security.txt">/.well-known/security.txt</a>',
        ],
        [
          "Issues & discussions",
          `<a href="${REPO}/issues">${esc(REPO.replace("https://", ""))}/issues</a>`,
        ],
      ]),
      body: `<section>
<h2>Direct support, corrections &amp; API engineering</h2>
<p>Email <a href="mailto:${CONTACT}">${CONTACT}</a> for API key questions, brokerage or institutional onboarding, public-record source corrections, or privacy inquiries. Security researchers can also review <a href="/security/">Security</a> and <a href="/.well-known/security.txt">/.well-known/security.txt</a>.</p>
</section>
<section>
<h2>Operator &amp; mailing address</h2>
<p>FactLot is operated by ${esc(OPERATOR)}. Postal address: ${esc(postal[0])}.</p>
</section>`,
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "ContactPage",
          name: "Contact FactLot",
          url: `${SITE}/contact/`,
          description: contactDesc,
          mainEntity: { "@id": `${SITE}/#organization` },
        },
      ],
    },
    ["site/privacy.html", "site/terms.html"],
  );
}

// --- Trust package: /status/, /security/, /sla/, /assurance/ ----------------------------------
// The first three are prose. The assurance page quotes sizes (vectors, workbooks, tools, the
// verified rule), and every one of them is counted here from the repository, so the page cannot
// say a number the repository does not back. Run-time figures (differential cases, test counts,
// the live suite) are dated on the page, because they come from running something.

{
  const trustCrumb = (slug, name) => [[`/${slug}/`, name]];
  // `head`: a page's own figures beside or under its title ({ lead, figure }), from the same
  // values its text is filled with; a page with nothing to count has none.
  const trustPage = (
    slug,
    title,
    description,
    h1,
    fragment,
    vars = {},
    head = {},
  ) =>
    addPage(
      {
        urlPath: `/${slug}/`,
        title: `${title} | FactLot`,
        description,
        h1,
        ...head,
        crumbs: trustCrumb(slug, title),
        body: fill(read(`site/_content/${fragment}`), {
          VERSION,
          REPO,
          ...vars,
        }),
      },
      [`site/_content/${fragment}`],
    );

  trustPage(
    "status",
    "Service status",
    "How FactLot's hosted service is checked, the live health endpoint, the incident history and how to report a problem. No uptime percentage is shown because none is measured.",
    "Service status",
    "status.html",
    {},
    {
      // The check the page gives: the health endpoint and its answer for this version.
      figure: spec([
        ["Check", "<code>curl -s https://api.factlot.com/health</code>"],
        [
          "Answer",
          `<code>${esc(JSON.stringify({ ok: true, version: VERSION }))}</code>`,
        ],
      ]),
    },
  );
  trustPage(
    "security",
    "Security",
    "How FactLot's hosted service is run: where it runs, what it stores and does not store, how keys and secrets are handled, dependencies, disclosure, and what is not in place yet (no SOC 2).",
    "Security",
    "security.html",
  );
  trustPage(
    "sla",
    "Service levels",
    "What FactLot promises today (no service-level agreement), the draft service-level terms for paid plans, support targets, versioning and deprecation, and data refresh.",
    "Service levels",
    "sla.html",
  );

  // Conformance vectors: every JSON file under spec/vectors with a list of cases.
  const vectorsDir = path.join(root, "spec/vectors");
  let vectorFiles = 0;
  let vectorCases = 0;
  const calcVectorFiles = new Set();
  for (const rel of fs.readdirSync(vectorsDir, { recursive: true })) {
    if (!String(rel).endsWith(".json")) continue;
    const v = JSON.parse(fs.readFileSync(path.join(vectorsDir, rel), "utf8"));
    const cases = Array.isArray(v) ? v : v?.cases;
    if (!Array.isArray(cases)) continue; // lookup tables, not cases
    vectorFiles += 1;
    vectorCases += cases.length;
    if (String(rel).startsWith("calc/")) calcVectorFiles.add(String(rel));
  }
  for (const t of calcTools) {
    const f = `calc/${t.formula.id.replace(/^calc\./, "")}.json`;
    if (!calcVectorFiles.has(f))
      throw new Error(`assurance: ${t.name} has no vector file ${f}`);
  }

  // Excel reconciliation workbooks and the rows each one reconciles (from its README table).
  const reconDir = "examples/reconciliation";
  const workbooks = fs
    .readdirSync(path.join(root, reconDir))
    .filter((f) => f.endsWith(".xlsx"));
  const reconRows = [
    ...read(`${reconDir}/README.md`).matchAll(
      /^\| \[[^\]]+\.xlsx\]\([^)]*\)[^\n]*\| (\d+) +\|$/gm,
    ),
  ].map((m) => Number(m[1]));
  if (reconRows.length !== workbooks.length)
    throw new Error(
      `assurance: ${workbooks.length} workbooks but ${reconRows.length} rows in the reconciliation README`,
    );

  const draftPacks = fs
    .readdirSync(path.join(vectorsDir, "rules/drafts"))
    .filter((f) => f.endsWith(".json") && !f.endsWith(".tables.json")).length;
  const revised = tools.filter((t) => t.formula && t.formula.version > 1);
  if (txRule?.verification?.status !== "verified")
    throw new Error("assurance: the Texas rule is not verified");

  trustPage(
    "assurance",
    "How the numbers are proven",
    "How FactLot's numbers are checked: shared test vectors, a TypeScript and Python differential test, Excel reconciliation workbooks, a live suite against the hosted API, and what is not proven.",
    "How the numbers are proven",
    "assurance.html",
    {
      VECTOR_FILES: String(vectorFiles),
      VECTOR_CASES: String(vectorCases),
      CALC_COUNT: String(calcTools.length),
      TOOL_COUNT: String(tools.length),
      WORKBOOKS: String(workbooks.length),
      WORKBOOK_ROWS: String(reconRows.reduce((a, b) => a + b, 0)),
      RULE_ID: esc(`${txRule.id}@${txRule.version}`),
      RULE_VERIFIED: esc(txRule.verification.verified_at),
      RULE_LAWS: txRule.citations.map((c) => esc(c.law)).join("; "),
      DRAFT_PACKS: String(draftPacks),
      REVISED_COUNT: String(revised.length),
      REVISED_LIST: revised
        .map(
          (t) => `<code>${esc(`${t.formula.id}@${t.formula.version}`)}</code>`,
        )
        .join(", "),
    },
    {
      // The sizes the page says are counted at build, as it counts them.
      lead: `<dl class="stats">
<div><dt>Shared test cases</dt><dd>${vectorCases}</dd></div>
<div><dt>Vector files</dt><dd>${vectorFiles}</dd></div>
<div><dt>Calculators</dt><dd>${calcTools.length}</dd></div>
</dl>`,
    },
  );
}

// --- write, sitemap, checks ----------------------------------------------------------------

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, "site"), out, {
  recursive: true,
  filter: (src) => published(path.relative(path.join(root, "site"), src)),
});
// The hand-written pages name the shell where it goes; the same header, footer and head links as
// every generated page are put there. Nothing else in them is touched.
for (const [file, urlPath] of [
  ["privacy.html", "/privacy"],
  ["terms.html", "/terms"],
  ["404.html", ""],
]) {
  const at = path.join(out, file);
  fs.writeFileSync(
    at,
    fill(fs.readFileSync(at, "utf8"), {
      HEAD_LINKS: headLinks(),
      SITE_HEADER: siteHeader({ current: urlPath }),
      SITE_FOOTER: siteFooter({ stories: stories.length > 0 }),
    }),
  );
}

// The stylesheet is served without its comments and the white space between rules. esbuild parses
// it, so a comment marker inside a string or a url() is left alone; only white space is minified,
// and no rule or value is rewritten for an older browser.
{
  const file = path.join(out, "styles.css");
  const { code, warnings } = transformSync(fs.readFileSync(file, "utf8"), {
    loader: "css",
    minifyWhitespace: true,
    legalComments: "none",
  });
  if (warnings.length > 0)
    throw new Error(`styles.css: ${warnings.map((w) => w.text).join("; ")}`);
  const bytes = Buffer.byteLength(code);
  if (bytes > 60_000)
    throw new Error(
      `styles.css is ${bytes} bytes as served; the limit is 60,000`,
    );
  fs.writeFileSync(file, code);
}
// The home page states plan facts through the same placeholders as the generated pages, takes the
// shared shell, and its figures are drawn here from the data other pages are built from: the
// Harris County worked example, the coverage geometry, connect.json and plans.json.
{
  const harris = readJson("site/_data/texas-examples.json").examples.find(
    (e) => e.county === "harris",
  );
  if (!harris) throw new Error("home: no Harris County worked example");
  const connect = connectData(connectRaw, VERSION);
  fs.writeFileSync(
    path.join(out, "index.html"),
    fill(read("site/index.html"), {
      ...PLAN_VARS,
      HEAD_LINKS: headLinks(),
      SITE_HEADER: siteHeader({ current: "/", brandHref: "#top" }),
      SITE_FOOTER: siteFooter({ stories: stories.length > 0 }),
      PLAT: platSvg(),
      FACT_CARD: factCard(harris, "/texas/harris/example/"),
      FLOW: `${flowWide(harris)}\n${flowTall(harris)}`,
      COVERAGE_PREVIEW: homeCoverage,
      CALC_COUNT: String(calcTools.length),
      TEXAS_SOFTWARE_SENTENCE: esc(
        texasSoftwareSentence(read("site/_content/texas.html")),
      ),
      CONNECT_CLAUDE: connectTile(connect, HOME_CONNECT.claude),
      CONNECT_CHATGPT: connectTile(connect, HOME_CONNECT.chatgpt),
      CONNECT_GEMINI: connectTile(connect, HOME_CONNECT.gemini),
      CONNECT_MICROSOFT: connectTile(connect, HOME_CONNECT.microsoft),
      CONNECT_AMAZON: connectTile(connect, HOME_CONNECT.amazon),
      CONNECT_OTHERS: connectTile(connect, HOME_CONNECT.others),
    }),
  );
}
for (const p of pages) {
  const file = path.join(out, p.urlPath, "index.html");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, p.html);
}
fs.writeFileSync(path.join(out, "coverage", "counties.json"), coverageJson);
fs.writeFileSync(path.join(out, "coverage", "map-mini.svg"), coverageMini);
fs.writeFileSync(
  path.join(out, "connect.json"),
  connectJson(connectRaw, VERSION, restReferenceJson(restEntries)),
);
fs.writeFileSync(path.join(out, "houston", "summary.json"), houstonSummaryJson);
fs.writeFileSync(
  path.join(out, "houston", "submarkets.csv"),
  houstonSubmarketsCsv,
);
fs.writeFileSync(
  path.join(out, "houston", "flagship-hcad-2026.csv"),
  houstonFlagshipCsv,
);

// The catalog agents read: /coverage.json, from hosted.json, the source configs and the tool catalog.
fs.writeFileSync(
  path.join(out, "coverage.json"),
  `${JSON.stringify(
    buildCoverageCatalog({
      hosted: hostedJson,
      fields: fieldsJson,
      configs: loadSourceConfigs(root),
      toolNames: tools.map((t) => t.name),
      version: VERSION,
      idExampleUrn: (e) => {
        const r = runTool("id_parcel", {
          state_fips: e.state_fips,
          county_fips: e.county_fips,
          apn: e.apn,
        });
        if (!r.ok)
          throw new Error(`coverage.json: id_parcel failed for ${e.apn}`);
        return r.result.urn;
      },
    }),
    null,
    2,
  )}\n`,
);

const staticPages = [
  ["/", ["site/index.html", "site/_data/plans.json"]],
  ["/privacy", ["site/privacy.html"]],
  ["/terms", ["site/terms.html"]],
];
const entries = [
  ...staticPages,
  ...pages.map((p) => [p.urlPath, p.sources, p.lastmod]),
];
fs.writeFileSync(
  path.join(out, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map(([u, src, lm]) => `  <url><loc>${SITE}${u}</loc><lastmod>${lm ?? lastmod(src)}</lastmod></url>`).join("\n")}
</urlset>
`,
);

// Every internal link resolves, nothing loads from another origin, JSON-LD parses (link-check.mjs).
const problems = siteProblems(out);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(
  `site: ${pages.length} generated pages, ${entries.length} sitemap entries -> ${path.relative(root, out) || out}`,
);
