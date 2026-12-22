/**
 * The hosted FactLot front door (Cloudflare Worker), in front of the unchanged Node handler
 * from @factlot/server:
 *
 *   factlot.com, www.factlot.com   landing page (static assets), billing pages, /account
 *   api.factlot.com                API root (JSON for agents), /mcp, /v1/*, /openapi*.json
 *   API paths answer on every host, so factlot.com/mcp works too.
 *
 * Access: no key = free tier, rate-limited per client address (a salted hash of it; IPv6 per
 * /64). `Authorization: Bearer fl_live_...` = paid tier, rate-limited per key. A bearer token
 * that is not a FactLot key gets 401, and an address that sends many of them is refused before
 * the key store is read. A known key whose subscription lapsed gets 403 for tools but can still
 * read /v1/account and open the billing portal to fix its card.
 *
 * Registry lookups (calls of registry_* tools that find something; registry_coverage, input
 * errors, misses outside loaded coverage, unanswered calls and, up to an hourly limit, answers,
 * items or subjects that find nothing are given back; a batch tool reserves one per subject or
 * item and keeps what its answered subjects or items cost) are metered on top: per
 * address per UTC day without a key, per subscription per calendar month with one. A request
 * over the cap gets 429 RegistryQuotaExceeded (REST) or the same error as an MCP tool result
 * with isError; other tools keep working.
 */
import {
  ATTESTATION_KEYS_PATH,
  LOOKUP_BATCH_MAX_ITEMS,
  TX_EQUITY_BATCH_MAX_SUBJECTS,
  lookupItemStateFips,
  publishedAttestationKeys,
  runWithExchangeCaller,
  tools,
  type FreeDocumentHost,
  type LookupItem,
} from "@factlot/tools";

import { isCrossOriginFormPost, readTextCapped } from "./body.ts";
import { exchangeAccountId, exchangeTestReason } from "./exchange-account.ts";
import {
  callsDocumentTool,
  freeDocumentCovers,
  freeDocumentSubject,
  startFreeDocument,
} from "./free-document.ts";
import {
  CONTACT,
  DISCUSSIONS,
  accountSummary,
  apiError,
  billingDeps,
  checkoutOpen,
  checkoutRoute,
  handleWebhook,
  json,
  logStripeError,
  mintKey,
  portalUrl,
  receiptEmail,
  refreshIfStale,
  revokeKey,
  rotateKey,
  siteUrl,
  successRoute,
} from "./billing.ts";
import {
  bearer,
  deriveStatus,
  hashKey,
  isLiveKey,
  keyId,
  looksLikeKey,
  meterSubject,
  readKey,
  type KeyRecord,
} from "./keys.ts";
import {
  ACCOUNT_TOOLS,
  ACCOUNT_TOOL_NAMES,
  accountUsage,
  answerAccountCall,
  hostedRegions,
  regionOf,
} from "./account-tools.ts";
import { claimRoute, CLAIM_POLL_MS, CLAIM_TTL_SECONDS } from "./claim.ts";
import {
  MCP_SIGNIN_PATH,
  disconnect,
  isOAuthPath,
  isOAuthToken,
  listConnections,
  oauthRoute,
  resolveOAuthToken,
  resourceMetadataUrl,
  signInChallenge,
  signInResourceMetadataUrl,
  wwwAuthenticate,
  type OAuthCaller,
} from "./oauth.ts";
import { EMPTY_COUNTER, addressSubject } from "./limiter.ts";
import { modelEnabled, type ModelDeps } from "./model.ts";
import {
  MAX_MODEL_CALLS_PER_REQUEST,
  MODEL_MAX_BODY_BYTES,
  MODEL_PATHS,
  answerModelCall,
  isModelCall,
  modelRestRoute,
  modelToolsFor,
  type ModelCaller,
} from "./model-tools.ts";
import { withHostedOperations } from "./openapi-hosted.ts";
import { legacyRedirect } from "./legacy-paths.ts";
import {
  lifecycleEnabled,
  lifecycleRoute,
  onFreeKeyAnswer,
  onFreeKeyLimit,
} from "./lifecycle.ts";
import { propertyPagesRoute, type PagesEnv } from "./property-pages.ts";
import { withRouteHint } from "./route-hint.ts";
import { KEY_PLACEHOLDER, guideMarkdown, setupGuide } from "./onboarding.ts";
import {
  accountFormPage,
  accountPage,
  escapeHtml,
  messagePage,
  page,
} from "./pages.ts";
import {
  FREE_KEY_ADDRESS_LOOKUPS_PER_DAY,
  freeKeyEnabled,
  freeKeyDeleteLinkRoute,
  freeKeyDeleteRequestRoute,
  freeKeyDeleteWithKeyRoute,
  freeKeyLinkRoute,
  freeKeyRequestRoute,
  isFreeKeyToken,
  resolveFreeKey,
  type FreeKeyCaller,
} from "./freekey.ts";
import {
  recoverLinkRoute,
  recoverRequestRoute,
  recoveryState,
} from "./recovery.ts";
import {
  countCheckoutStart,
  countEvent,
  countHistoryWithheld,
  countToolCalls,
  callerKind,
  noteCaller,
  recordRequest,
  regionDim,
  runWithUsageWaitUntil,
  type CallerKind,
} from "./usage.ts";
import { telemetryRoute } from "./telemetry.ts";
import {
  isDatedGet,
  isPaidRegistryCall,
  isYearedCandidates,
  limitMcpResponse,
  planRequired,
  limitRestResponse,
} from "./gating.ts";
import {
  ANONYMOUS_REGISTRY_LOOKUPS_PER_DAY,
  MAX_REGISTRY_CALLS_PER_MCP_REQUEST,
  ANONYMOUS_REQUESTS_PER_MINUTE,
  EMPTY_ANSWERS_PER_HOUR,
  LOOKUP_RULE,
  PLANS,
  isPlanId,
  PRICING_URL,
  QUOTA_RULES,
  isMeteredRegistryTool,
  modelPlansInfo,
  publicPlans,
  gatingEnabled,
  GATING_INFO,
  reportLimits,
  watchPlansInfo,
  type Tier,
} from "./plans.ts";
import {
  DOWNLOAD_PATH,
  REPORT_QUOTA_HEADERS,
  REPORT_TOOL,
  answerReportCall,
  downloadLimitKey,
  isReportCall,
  reportDownload,
  reportsRest,
  type ReportCaller,
  reportsEnabled,
} from "./reports.ts";
import { asCaller, lookupForSheet } from "./property-sheet.ts";
import type {
  Env,
  Fetcher,
  HitResult,
  QuotaSpec,
  QuotaState,
} from "./types.ts";
import {
  CONFIRM_PATH,
  STOP_PATH,
  WATCH_PATHS,
  WATCH_TOOL_NAMES,
  answerWatchCall,
  isWatchCall,
  watchAccountAction,
  watchAccountSection,
  watchCaller,
  readsRegistry,
  MAX_WATCH_READ_CALLS_PER_REQUEST,
  watchConfirmRoute,
  watchEnabled,
  watchRestRoute,
  watchStopRoute,
  watchToolsFor,
} from "./watch.ts";
import { FONT_MONO, FONT_SANS } from "../../../scripts/site/shell.mjs";

/** What every page loads from the built site, whichever host serves the page. */
const PAGE_ASSETS = new Set([
  "/styles.css",
  "/favicon.svg",
  FONT_SANS,
  FONT_MONO,
]);

const API_EXACT = new Set([
  "/mcp",
  "/openapi.json",
  "/openapi-3.0.json",
  "/health",
]);

const API_ROBOTS = `# api.factlot.com serves FactLot's REST API, OpenAPI and MCP endpoint to programs. Docs: https://factlot.com/
# Its answers are answers to one caller's request, not pages to crawl, and nothing here may be
# used to train or fine-tune AI models. Content signals: https://contentsignals.org/
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /openapi.json
Allow: /openapi-3.0.json
Allow: /llms.txt
Allow: /llms-full.txt
Allow: /v1/plans
Allow: /v1/tools
Allow: /.well-known/
Disallow: /
`;

/**
 * The content signal API, MCP, and county-record responses carry (https://contentsignals.org/):
 * answers may be retrieved to answer a caller's question, never used to train AI models.
 */
export const CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=no";

/**
 * The content signal public factlot.com marketing, hub, calculator, and documentation pages carry:
 * open for search indexing, AI citation, and base model training so frontier models learn FactLot.
 */
export const SITE_CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=yes";

/** The withdrawn website lookup: /try/ (its page and script) and /lookup/ with anything under it. */
export const isRetiredLookupPath = (path: string): boolean =>
  path === "/try" ||
  path === "/try/index.html" ||
  path === "/try/try.js" ||
  path === "/lookup" ||
  path.startsWith("/lookup/");

/**
 * Where a withdrawn lookup address goes, permanently, without its query. An old address can carry
 * a property address in its query, so the answer is never stored, indexed or sent on as a referrer.
 */
export function retiredLookupRedirect(site: string, path: string): Response {
  const to =
    path === "/try" || path.startsWith("/try/") ? "/texas/" : "/coverage/";
  return new Response(null, {
    status: 301,
    headers: {
      location: `${site}${to}`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
      "content-signal": CONTENT_SIGNAL,
    },
  });
}

const HSTS_HEADER = "max-age=31536000; includeSubDomains";
const STATIC_HTML_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' https://api.factlot.com",
  "manifest-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

function withContentSignal(res: Response, request: Request): Response {
  if (res.status === 101) return res;
  const needSignal = !res.headers.has("content-signal");
  let signal = CONTENT_SIGNAL;
  let isHttps = false;
  try {
    const u = new URL(request.url);
    isHttps = u.protocol === "https:";
    const host = u.hostname.toLowerCase();
    const p = u.pathname;
    if (
      p === "/llms.txt" ||
      p === "/llms-full.txt" ||
      p.startsWith("/.well-known/") ||
      (!isApiHost(host) &&
        !isApiPath(p) &&
        !p.startsWith("/billing") &&
        !p.startsWith("/account") &&
        !p.startsWith("/property/") &&
        !isRetiredLookupPath(p))
    ) {
      signal = SITE_CONTENT_SIGNAL;
    }
  } catch {
    signal = CONTENT_SIGNAL;
  }
  const needHsts = isHttps && !res.headers.has("strict-transport-security");
  const isHtml = (res.headers.get("content-type") ?? "")
    .toLowerCase()
    .includes("text/html");
  const needCsp = isHtml && !res.headers.has("content-security-policy");
  const needNosniff = !res.headers.has("x-content-type-options");
  const needFrame = isHtml && !res.headers.has("x-frame-options");
  const needReferrer = isHtml && !res.headers.has("referrer-policy");
  if (
    !needSignal &&
    !needHsts &&
    !needCsp &&
    !needNosniff &&
    !needFrame &&
    !needReferrer
  ) {
    return res;
  }
  const apply = (headers: Headers) => {
    if (needSignal) headers.set("content-signal", signal);
    if (needHsts) headers.set("strict-transport-security", HSTS_HEADER);
    if (needCsp) headers.set("content-security-policy", STATIC_HTML_CSP);
    if (needNosniff) headers.set("x-content-type-options", "nosniff");
    if (needFrame) headers.set("x-frame-options", "DENY");
    if (needReferrer) {
      headers.set("referrer-policy", "strict-origin-when-cross-origin");
    }
  };
  try {
    apply(res.headers);
    return res;
  } catch {
    // Immutable headers (an asset or a fetched answer): copy them.
    const headers = new Headers(res.headers);
    apply(headers);
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  }
}

/** The catalog's registry tools, by name and by REST path. Unknown names are not metered. */
const REGISTRY_TOOLS = new Map(
  tools
    .filter((t) => t.name.startsWith("registry_"))
    .map((t) => [t.path, t.name]),
);
const REGISTRY_NAMES = new Set(REGISTRY_TOOLS.values());
/** Tool names the usage counters keep by name (anything else counts as "other"). */
const USAGE_TOOL_NAMES: ReadonlySet<string> = new Set([
  ...tools.map((t) => t.name),
  ...ACCOUNT_TOOL_NAMES,
  REPORT_TOOL.name,
  "doc_extract_lease",
  "report_narrative",
]);
/** The same, with the watch-list tools (only while WATCH_LISTS_ENABLED is on). */
const USAGE_TOOL_NAMES_WATCH: ReadonlySet<string> = new Set([
  ...USAGE_TOOL_NAMES,
  ...WATCH_TOOL_NAMES,
]);

/** The inner handler's limit on messages in one MCP batch (createHandler's maxMcpBatch). */
const MAX_MCP_BATCH = 20;

/** The inner handler refuses larger bodies; /mcp bodies are read here to count registry calls. */
const MAX_BODY_BYTES = 1024 * 1024;

export function isApiPath(path: string): boolean {
  return API_EXACT.has(path) || path.startsWith("/v1/") || path === "/v1";
}

function isApiHost(host: string): boolean {
  return (
    host.startsWith("api.") ||
    host.endsWith(".workers.dev") ||
    host.startsWith("localhost") ||
    host.startsWith("127.0.0.1")
  );
}

const UPGRADE_HINT = `Need more? Paid plans: ${PRICING_URL} (or POST /v1/billing/checkout).`;

const QUOTA_HEADERS = [
  "x-factlot-registry-quota-limit",
  "x-factlot-registry-quota-remaining",
  "x-factlot-registry-quota-reset",
];

/**
 * Request headers a browser-based MCP client may send: the 2025 Streamable HTTP ones and the
 * 2026-07-28 per-request ones (Mcp-Method, Mcp-Name), so a preflight never blocks a newer client.
 */
export const MCP_ALLOW_HEADERS =
  "content-type, authorization, accept, mcp-session-id, mcp-protocol-version, mcp-method, mcp-name, last-event-id, x-api-version";

function prefersMarkdown(request: Request): boolean {
  const raw = request.headers.get("accept");
  if (!raw) return false;
  let mdQ = 0;
  let htmlQ = 0;
  for (const part of raw.split(",")) {
    const segs = part.trim().toLowerCase().split(";");
    const media = segs[0]?.trim() ?? "";
    let q = 1;
    for (const p of segs.slice(1)) {
      const m = p.trim().match(/^q=([0-9.]+)$/);
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed)) q = parsed;
      }
    }
    if ((media === "text/markdown" || media === "text/x-markdown") && q > mdQ)
      mdQ = q;
    if (
      (media === "text/html" || media === "application/xhtml+xml") &&
      q > htmlQ
    )
      htmlQ = q;
  }
  return mdQ > 0 && mdQ >= htmlQ;
}

function prefersHtmlOverJson(request: Request): boolean {
  const raw = request.headers.get("accept");
  if (!raw) return false;
  let htmlQ = 0;
  let jsonQ = 0;
  for (const part of raw.split(",")) {
    const segs = part.trim().toLowerCase().split(";");
    const media = segs[0]?.trim() ?? "";
    let q = 1;
    for (const p of segs.slice(1)) {
      const m = p.trim().match(/^q=([0-9.]+)$/);
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed)) q = parsed;
      }
    }
    if (
      (media === "text/html" || media === "application/xhtml+xml") &&
      q > htmlQ
    )
      htmlQ = q;
    if (media === "application/json" && q > jsonQ) jsonQ = q;
  }
  return htmlQ > 0 && htmlQ > jsonQ;
}

function htmlToMarkdownTwin(
  html: string,
  pageUrl: string,
  siteOrigin: string,
): string {
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const strip = (s: string) =>
    s
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&mdash;/g, "—")
      .replace(/&middot;/g, "·")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  const heading = strip(h1Match?.[1] || titleMatch?.[1] || "FactLot");
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const chunk = mainMatch?.[1] ?? html;
  const blocks: string[] = [
    `# ${heading}`,
    "",
    `Canonical URL: ${pageUrl}`,
    "",
  ];
  for (const m of chunk.matchAll(/<(h2|h3|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const tag = (m[1] ?? "").toLowerCase();
    const txt = strip(m[2] ?? "");
    if (!txt) continue;
    if (tag === "h2") blocks.push("", `## ${txt}`, "");
    else if (tag === "h3") blocks.push("", `### ${txt}`, "");
    else if (tag === "li") blocks.push(`- ${txt}`);
    else blocks.push(txt, "");
    if (blocks.length > 140) break;
  }
  blocks.push(
    "",
    "## Machine-Readable Indexes",
    `- Agent Instructions: [${siteOrigin}/llms.txt](${siteOrigin}/llms.txt)`,
    `- Full Reference: [${siteOrigin}/llms-full.txt](${siteOrigin}/llms-full.txt)`,
    `- Developer Portal: [${siteOrigin}/developers/](${siteOrigin}/developers/)`,
    `- OpenAPI 3.1: [https://api.factlot.com/openapi.json](https://api.factlot.com/openapi.json)`,
    `- Sitemap: [${siteOrigin}/sitemap.xml](${siteOrigin}/sitemap.xml)`,
    "",
  );
  return blocks.join("\n").replace(/\n{3,}/g, "\n\n");
}

function markdownNotFoundResponse(
  origin: string,
  method: string,
  path: string,
  extraHeaders: Record<string, string> = {},
): Response {
  const body = [
    "# 404 Not Found — FactLot",
    "",
    `The requested resource \`${method} ${path}\` does not exist on \`${origin}\`.`,
    "",
    "## Helpful Documentation & Machine-Readable Indexes",
    `- Agent Instructions (llms.txt): [${origin}/llms.txt](${origin}/llms.txt)`,
    `- OpenAPI 3.1 Schema: [https://api.factlot.com/openapi.json](https://api.factlot.com/openapi.json)`,
    `- Developer Portal: [https://factlot.com/developers/](https://factlot.com/developers/)`,
    `- Sitemap: [${origin}/sitemap.xml](${origin}/sitemap.xml)`,
    "",
  ].join("\n");
  return new Response(body, {
    status: 404,
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      vary: "Accept",
      link: `<${origin}/llms.txt>; rel="describedby"; type="text/plain"`,
      ...extraHeaders,
    },
  });
}

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-allow-headers": MCP_ALLOW_HEADERS,
    "access-control-expose-headers": [
      "mcp-session-id",
      "www-authenticate",
      "mcp-protocol-version",
      "retry-after",
      "x-ratelimit-limit",
      "ratelimit-limit",
      "ratelimit-remaining",
      "ratelimit-reset",
      "ratelimit-policy",
      "x-api-version",
      "x-factlot-tier",
      ...QUOTA_HEADERS,
      ...REPORT_QUOTA_HEADERS,
      "content-disposition",
      "x-factlot-report-sha256",
    ].join(", "),
  };
}

function withHeaders(res: Response, headers: Record<string, string>): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
}

/** An error in the shape the path's callers read: JSON-RPC on /mcp, the REST object elsewhere. */
function errorResponse(
  path: string,
  status: number,
  rpcCode: number,
  raw: { error: string; message: string } & Record<string, unknown>,
  headers: Record<string, string> = {},
): Response {
  const body = { ...raw, code: raw.code ?? raw.error };
  const { message, ...data } = body;
  return withHeaders(
    json(
      status,
      path === "/mcp"
        ? { jsonrpc: "2.0", error: { code: rpcCode, message, data }, id: null }
        : body,
      headers,
    ),
    corsHeaders(),
  );
}

function rateLimited(
  path: string,
  limit: number,
  tier: Tier,
  connection = false,
  scopeText?: string,
): Response {
  const scope = scopeText
    ? scopeText
    : connection
      ? tier === "anonymous"
        ? "for the free connections started from one address"
        : "per connection"
      : tier === "anonymous"
        ? "per address"
        : "per key";
  const message =
    `rate limit of ${limit} requests per minute ${scope} exceeded for the ${tier} tier; retry in 60s. ${tier === "anonymous" ? UPGRADE_HINT : ""}`.trim();
  return errorResponse(
    path,
    429,
    -32000,
    {
      error: "RateLimited",
      message,
      retry_after_seconds: 60,
      next:
        tier === "anonymous"
          ? `retry after 60 seconds, or get a key: ${PRICING_URL}`
          : "retry after 60 seconds",
    },
    {
      "retry-after": "60",
      "x-ratelimit-limit": String(limit),
      "ratelimit-limit": String(limit),
      "ratelimit-remaining": "0",
      "ratelimit-reset": "60",
      "ratelimit-policy": `${limit};w=60`,
    },
  );
}

function unauthorized(path: string, env: Env, oauth = false): Response {
  const message = oauth
    ? path === "/mcp"
      ? "this sign-in has expired or was disconnected: connect again (sign in with your FactLot key, or continue on the free tier)."
      : "OAuth access tokens work only at /mcp; use a FactLot API key for the REST API."
    : `invalid or inactive FactLot API key. Free use needs no key; paid keys come from ${PRICING_URL}. Help: ${CONTACT} or ${DISCUSSIONS}`;
  // At /mcp the challenge also says where sign-in starts (RFC 9728), so a client can reconnect.
  const challenge =
    path === "/mcp"
      ? wwwAuthenticate(env, {
          code: "invalid_token",
          description: oauth
            ? "The access token is invalid, expired or revoked"
            : "Invalid or inactive FactLot API key",
        })
      : 'Bearer realm="factlot"';
  return errorResponse(
    path,
    401,
    -32001,
    {
      error: "Unauthorized",
      message,
      next: "send no Authorization header for the free tier, or a live key; lost it? https://factlot.com/account#recover",
    },
    { "www-authenticate": challenge },
  );
}

function inactive(path: string, record: KeyRecord, site: string): Response {
  const why = record.hold ?? (record.paused ? "paused" : record.stripe_status);
  return errorResponse(path, 403, -32003, {
    error: "SubscriptionInactive",
    message: `this FactLot key's subscription is not active (${why}). Paste the key at ${site}/account to fix billing, or email ${CONTACT}.`,
    stripe_status: record.stripe_status,
    next: `${site}/account`,
  });
}

/** A Durable Object call failed: refuse (fail closed) with a clean answer. */
class MeterUnavailable extends Error {}

async function metered<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch {
    throw new MeterUnavailable("meter");
  }
}

function serviceUnavailable(path: string): Response {
  return errorResponse(
    path,
    503,
    -32002,
    {
      error: "ServiceUnavailable",
      message:
        "the rate limiter is briefly unavailable, so the request was not run; retry in a few seconds.",
      retry_after_seconds: 5,
      next: "retry after 5 seconds",
    },
    { "retry-after": "5" },
  );
}

function clientAddress(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? "unknown";
}

export interface HandleOptions {
  /** Stripe's fetch (tests). */
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** ctx.waitUntil: work that runs after the response (emails). */
  waitUntil?: (work: Promise<unknown>) => void;
  /** The model-backed tools' transport, clock and document fetch (tests). */
  model?: ModelDeps;
}

/** Run `work` after the response when the runtime allows, never failing the request. */
function deferWith(opts: HandleOptions): (work: Promise<unknown>) => void {
  return (work) => {
    const safe = work.catch(() => {});
    if (opts.waitUntil) opts.waitUntil(safe);
  };
}

/** How an agent buys a key: the `checkout` object of the API root and /v1/plans. */
function checkoutInfo(apiBase: string) {
  return {
    method: "POST",
    url: `${apiBase}/v1/billing/checkout`,
    body: { plan: "pro | team" },
    returns: {
      url: "Stripe Checkout link: give it to your human to pay",
      claim_url: `${apiBase}/v1/billing/claim/<token>: GET it every ${CLAIM_POLL_MS / 1000} seconds or slower`,
      expires_at: `ISO time; the checkout and the claim last ${CLAIM_TTL_SECONDS / 60} minutes`,
    },
    claim: {
      pending: '202 {"status":"pending"} until the checkout is paid',
      paid: "200 {key, plan, plan_name, requests_per_minute, registry_lookups_per_month, account, mcp}, exactly once: store the key at once",
      claimed:
        '410 {"status":"claimed","by":"agent"|"page"} afterwards (the success page may have shown it first)',
      unknown: "404 when the token is unknown or expired",
    },
    onboarding: `${apiBase}/v1/onboarding`,
  };
}

/** A paid caller: a live key (it may be inactive for billing reasons). */
export interface PaidCaller {
  hash: string;
  record: KeyRecord;
  active: boolean;
}

/**
 * Look up a bearer token. Undefined for anything that is not a live FactLot key (unknown,
 * malformed, rotated away, revoked); an inactive subscription still resolves.
 */
export async function resolveKey(
  env: Env,
  token: string,
  opts: HandleOptions = {},
): Promise<PaidCaller | undefined> {
  if (!looksLikeKey(token)) return undefined;
  const hash = await hashKey(token);
  let record = await readKey(env.KEYS, hash);
  if (!record || !isLiveKey(record)) return undefined;
  const d = billingDeps(env, opts.fetchImpl, opts.now);
  if (d) record = await refreshIfStale(d, hash, record);
  return { hash, record, active: deriveStatus(record) === "active" };
}

// --- Registry metering ------------------------------------------------------------------------

/** Whether two requests of a batch share an id (notifications, with no id, are left out). */
export function hasDuplicateIds(items: unknown[]): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== "object" || item === null) continue;
    const id = (item as { id?: unknown }).id;
    if (id === undefined || id === null) continue;
    // 1 and "1" are different JSON-RPC ids.
    const k = `${typeof id}:${String(id)}`;
    if (seen.has(k)) return true;
    seen.add(k);
  }
  return false;
}

/** A JSON-RPC message that calls a metered registry tool and expects an answer. */
function isMeteredCall(item: unknown): item is { id: string | number } {
  if (typeof item !== "object" || item === null) return false;
  const { id, method, params } = item as {
    id?: unknown;
    method?: unknown;
    params?: { name?: unknown } | null;
  };
  return (
    method === "tools/call" &&
    id !== undefined &&
    id !== null &&
    isMeteredRegistryTool(params?.name, REGISTRY_NAMES)
  );
}

function callsRegistry(item: unknown): boolean {
  if (typeof item !== "object" || item === null) return false;
  const { method, params } = item as {
    method?: unknown;
    params?: { name?: unknown } | null;
  };
  return (
    method === "tools/call" &&
    typeof params?.name === "string" &&
    REGISTRY_NAMES.has(params.name)
  );
}

/**
 * Registry tools that answer many subjects in one call, by the input field that lists them: a
 * call reserves one lookup per subject (or item) before it runs and keeps what its answered
 * subjects cost (batchCharges).
 */
const BATCH_REGISTRY_TOOLS: ReadonlyMap<
  string,
  { field: string; max: number }
> = new Map([
  [
    "registry_tx_equity_candidates_batch",
    { field: "subjects", max: TX_EQUITY_BATCH_MAX_SUBJECTS },
  ],
  ["registry_lookup_batch", { field: "items", max: LOOKUP_BATCH_MAX_ITEMS }],
]);

/** The subjects of a batch registry call, when its list is valid in length (else undefined). */
function batchSubjects(tool: string, args: unknown): unknown[] | undefined {
  const batch = BATCH_REGISTRY_TOOLS.get(tool);
  if (!batch || typeof args !== "object" || args === null) return undefined;
  const list = (args as Record<string, unknown>)[batch.field];
  return Array.isArray(list) && list.length >= 1 && list.length <= batch.max
    ? list
    : undefined;
}

/**
 * The lookups a metered registry call reserves: one per subject of a batch tool, otherwise one
 * (a batch with an invalid subject list is an input error, which is given back).
 */
export function lookupsReserved(tool: string, args: unknown): number {
  return batchSubjects(tool, args)?.length ?? 1;
}

/** The lookups a metered MCP call reserves. */
function callReserves(item: unknown): number {
  const params = (item as { params?: { name?: unknown; arguments?: unknown } })
    .params;
  return lookupsReserved(String(params?.name), params?.arguments);
}

/**
 * The metered calls of an MCP request that the `granted` lookups cover, in order, each with what
 * it reserves: a call runs only when all of its reservation fits; a call that does not fit is
 * refused and later, smaller calls may still run.
 */
function admittedCalls(
  items: unknown[],
  granted: number,
): Map<unknown, number> {
  const admitted = new Map<unknown, number>();
  let budget = granted;
  for (const item of items) {
    if (!isMeteredCall(item)) continue;
    const n = callReserves(item);
    if (n <= budget) {
      admitted.set(item, n);
      budget -= n;
    }
  }
  return admitted;
}

/**
 * What isChargedAnswer reads of the single call a registry_lookup_batch item stands for
 * (registry_get, registry_resolve_parcel or registry_search_address): a miss is that call's
 * answer with no results and the coverage it gave (the entry keeps it verbatim); a found or
 * ambiguous item is a call that answered with a record, a URN or matches, and no coverage.
 */
export function lookupItemAnswer(entry: unknown): unknown {
  const e = (entry ?? {}) as { status?: unknown; coverage?: unknown };
  return e.status === "not_found"
    ? { results: [], coverage: e.coverage }
    : { results: [entry] };
}

/**
 * Whether one registry_lookup_batch entry is inside loaded coverage and not an error, so not
 * given back outright (batchClassify): an entry with status error (an input error, or an item
 * the registry could not answer) is free; a not_found entry is judged by isChargedAnswer on its
 * miss and coverage, whether the miss came as a result (registry_resolve_parcel,
 * registry_search_address) or as registry_get's NotFound kept in `error` (a URN not in the
 * registry); a found or ambiguous entry is charged (lookupItemAnswer). A not_found entry inside
 * loaded coverage is an answer that found nothing: free within the hourly guard.
 */
export function lookupEntryCharged(entry: unknown): boolean {
  if (typeof entry !== "object" || entry === null) return false;
  if (
    "error" in entry &&
    (entry as { status?: unknown }).status !== "not_found"
  )
    return false;
  return isChargedAnswer(lookupItemAnswer(entry));
}

type Charge = { tool: string; args: unknown };

/**
 * One answer the meter decides on: `key` names it for marking (markAnswers): "r" for the REST
 * answer, `<type>:<id>` for an MCP call, and `<key>#<index>` for an entry of a batch's `results`.
 */
interface Answered extends Charge {
  key: string;
}

/** What a registry answer costs: charged calls, answers that found nothing, coverage misses. */
interface Classified {
  charged: Charge[];
  /** Inside loaded coverage, found nothing: free within the hourly guard, in order. */
  empty: Answered[];
  /** Coverage misses, given back (and marked counted: false). */
  missed: Answered[];
}

const NONE = (): Classified => ({ charged: [], empty: [], missed: [] });

/**
 * A batch registry answer, entry by entry (never more entries than the subjects or items it
 * reserved). registry_lookup_batch: an entry with status error is free; a found or ambiguous
 * entry is charged; a not_found entry is an answer that found nothing when its single call would
 * be inside loaded coverage (lookupEntryCharged; a URN not in the registry included), else a
 * coverage miss. Each is counted with the parcel's URN when one was found, else with the state
 * the item names, for usage by region. The Texas batch: an entry without an `error` is charged
 * with that subject's own arguments (subjects given by county and APN are in state 48, the tool's
 * default, which names their region); a NotFound inside loaded coverage found nothing; any other
 * error is free.
 */
function batchClassify(
  tool: string,
  args: unknown,
  answer: unknown,
  base: string,
): Classified {
  const out = NONE();
  const subjects = batchSubjects(tool, args) ?? [];
  const results = (answer as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return out;
  const room = () => out.charged.length + out.empty.length < subjects.length;
  if (tool === "registry_lookup_batch") {
    results.slice(0, subjects.length).forEach((r, k) => {
      if (typeof r !== "object" || r === null) return;
      const urn = (r as { parcel?: { urn?: unknown } }).parcel?.urn;
      const state = lookupItemStateFips((subjects[k] ?? {}) as LookupItem);
      const c: Charge = {
        tool,
        args:
          typeof urn === "string"
            ? { urn }
            : state === null
              ? {}
              : { state_fips: state },
      };
      const notFound = (r as { status?: unknown }).status === "not_found";
      if (!lookupEntryCharged(r)) {
        if (notFound) out.missed.push({ ...c, key: `${base}#${k}` });
      } else if (notFound) out.empty.push({ ...c, key: `${base}#${k}` });
      else out.charged.push(c);
    });
    return out;
  }
  const byId = new Map(
    subjects.map((s) => [(s as { id?: unknown } | null)?.id, s]),
  );
  results.forEach((r, k) => {
    if (typeof r !== "object" || r === null || !room()) return;
    const { id: _id, ...subject } = (byId.get((r as { id?: unknown }).id) ??
      {}) as Record<string, unknown>;
    void _id;
    const c: Charge = {
      tool,
      args:
        tool === "registry_tx_equity_candidates_batch" &&
        subject.urn === undefined
          ? { state_fips: "48", ...subject }
          : subject,
    };
    if (!("error" in r)) {
      out.charged.push(c);
      return;
    }
    const err = (r as { error?: { error?: unknown; coverage?: unknown } })
      .error;
    if (
      err?.error === "NotFound" &&
      typeof err.coverage === "object" &&
      err.coverage !== null &&
      isChargedAnswer({ results: [], coverage: err.coverage })
    )
      out.empty.push({ ...c, key: `${base}#${k}` });
  });
  return out;
}

/** The charged part of a batch registry answer (batchClassify). */
function batchCharges(
  tool: string,
  args: unknown,
  answer: unknown,
): { tool: string; args: unknown }[] {
  return batchClassify(tool, args, answer, "").charged;
}

/**
 * The registry service calls a call may make (an estimate, for the per-request ceiling): two per
 * registry_lookup_batch item (the identifying call and registry_get), one per Texas batch subject,
 * one for any other registry call; a batch whose list is invalid makes none and counts one.
 */
function serviceCalls(item: unknown): number {
  const params = (item as { params?: { name?: unknown; arguments?: unknown } })
    .params;
  const tool = String(params?.name);
  const list = batchSubjects(tool, params?.arguments);
  if (!list) return 1;
  return tool === "registry_lookup_batch" ? 2 * list.length : list.length;
}

/**
 * The batch registry calls of an MCP request that would take its estimated registry service calls
 * past MAX_REGISTRY_CALLS_PER_MCP_REQUEST, in order: each is refused whole (unmetered, nothing
 * reserved); the calls before it, and smaller ones after it that still fit, run. `skip`: calls
 * already refused for another reason, which make no service call.
 */
function fanoutRefusals(
  items: unknown[],
  skip: (m: unknown) => boolean,
): Set<unknown> {
  const refused = new Set<unknown>();
  let used = 0;
  for (const m of items) {
    if (!isMeteredCall(m) || skip(m)) continue;
    const n = serviceCalls(m);
    const tool = String(
      (m as unknown as { params: { name: string } }).params.name,
    );
    if (
      BATCH_REGISTRY_TOOLS.has(tool) &&
      used + n > MAX_REGISTRY_CALLS_PER_MCP_REQUEST
    ) {
      refused.add(m);
      continue;
    }
    used += n;
  }
  return refused;
}

/** The JSON-RPC answer to a batch call refused by the per-request ceiling (a tool error, nothing counted). */
function fanoutRefusalAnswer(m: AccountCall): unknown {
  const body = {
    error: "RequestTooLarge",
    code: "RequestTooLarge",
    message: `This ${m.params.name} call was not run and nothing was counted: one MCP request may make at most ${MAX_REGISTRY_CALLS_PER_MCP_REQUEST} registry service calls (a registry_lookup_batch item counts 2, a registry_tx_equity_candidates_batch subject 1, any other registry call 1), and with the calls before it in this request this one would pass that.`,
    next: "send this batch call in a request of its own, or split it",
    limit: MAX_REGISTRY_CALLS_PER_MCP_REQUEST,
  };
  return {
    jsonrpc: "2.0",
    id: m.id,
    result: {
      content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
      structuredContent: body,
      isError: true,
    },
  };
}

function quotaHeaders(q: QuotaState): Record<string, string> {
  return {
    "x-factlot-registry-quota-limit": String(q.limit),
    "x-factlot-registry-quota-remaining": String(q.remaining),
    "x-factlot-registry-quota-reset": q.resets_at,
  };
}

/**
 * The RegistryQuotaExceeded error object (REST body and MCP tool error alike). `needed`: the
 * lookups the refused call reserves (one per subject for a per-subject tool); when some are
 * left but fewer than that, the message names the shortfall instead of saying they are used up.
 * `connection`: the free lookups are counted per OAuth connection, not per IP address.
 */
export function quotaError(
  q: QuotaState,
  tier: Tier,
  now: number,
  opts: { needed?: number; connection?: boolean; per?: string } = {},
) {
  const { needed = 1, connection = false } = opts;
  const per =
    opts.per ??
    (connection
      ? "sign-in address (shared by its free connections)"
      : "IP address");
  const resets = q.resets_at;
  const limit = q.limit.toLocaleString("en-US");
  const free = LOOKUP_RULE;
  const short = q.remaining > 0 && needed > q.remaining;
  const left = q.remaining.toLocaleString("en-US");
  const shortfall = (whose: string) =>
    `This call needs ${needed.toLocaleString("en-US")} registry lookups (one per subject) but only ${left} of ${whose} are left, so it was not run and nothing was counted. Send ${left} subjects or fewer, or wait until ${resets}.`;
  const message =
    tier === "anonymous"
      ? `${short ? shortfall(`today's ${limit} free lookups for this ${per}`) : `The free registry lookups for today are used up: ${limit} a day per ${per}. They reset at ${resets}.`} A Pro key (${PLANS.pro.registryLookupsPerMonth.toLocaleString("en-US")} a month) or Team key (${PLANS.team.registryLookupsPerMonth.toLocaleString("en-US")} a month) lifts the cap: ${PRICING_URL}. Other tools keep working. ${free}`
      : `${short ? shortfall(`this subscription's ${limit} for the month`) : `This subscription's ${limit} registry lookups for the month are used up. They reset at ${resets}.`} ${
          tier === "pro"
            ? `Team (${PLANS.team.registryLookupsPerMonth.toLocaleString("en-US")} a month) lifts the cap: ${PRICING_URL}.`
            : `Team is the largest plan; for more, email ${CONTACT} (${PRICING_URL}).`
        } Other tools keep working. ${free}`;
  return {
    error: "RegistryQuotaExceeded",
    code: "RegistryQuotaExceeded",
    message,
    next: short
      ? `send ${left} subjects or fewer, wait until ${resets}, or ${tier === "team" ? `email ${CONTACT}` : `upgrade: ${PRICING_URL}`}`
      : tier === "team"
        ? `wait until ${resets}, or email ${CONTACT}`
        : `wait until ${resets}, or upgrade: ${PRICING_URL}`,
    limit: q.limit,
    used: q.used,
    ...(needed > 1 ? { needed, available: q.remaining } : {}),
    resets_at: resets,
    retry_after_seconds: retryAfter(q, now),
    upgrade: PRICING_URL,
    issues: [] as unknown[],
  };
}

function retryAfter(q: QuotaState, now: number): number {
  return Math.max(1, Math.ceil((Date.parse(q.resets_at) - now) / 1000));
}

/** Read a request body, at most `max` bytes; undefined when it is longer. */
async function readBody(
  request: Request,
  max: number,
): Promise<string | undefined> {
  const text = await readTextCapped(request, max);
  return text === null ? undefined : text;
}

// --- Routes -------------------------------------------------------------------------------------

/** What a browser sees at the MCP URL: it is an endpoint for AI clients, not a web page. */
function mcpBrowserPage(siteBase: string, apiBase: string): Response {
  const site = escapeHtml(siteBase.replace(/\/$/, ""));
  const url = escapeHtml(`${apiBase}/mcp`);
  return page(
    "MCP endpoint",
    `<h1>This is the FactLot MCP endpoint</h1>
<p class="lead">It is the address an AI client connects to, not a page to read. Instructions for each client are at <a href="${site}/mcp-server/">${site.replace(/^https?:\/\//, "")}/mcp-server/</a>.</p>
<ol>
<li>Claude (web, Desktop, mobile): Customize, then Connectors, then + Add, then Add custom connector, and enter <code>${url}/signin</code> and sign in.</li>
<li>ChatGPT: Settings, Apps, Advanced settings, Developer mode; create an app with <code>${url}/signin</code>.</li>
<li>Claude Code and other clients that send headers: <code>claude mcp add --transport http factlot ${url}</code>.</li>
</ol>
<div class="buttons"><a class="button primary" href="${site}/mcp-server/">Connect a client</a><a class="button" href="${site}/">factlot.com</a></div>`,
    { site: siteBase },
  );
}

/**
 * POST /mcp from a client whose Accept header does not list both JSON and SSE (only
 * application/json, a wildcard, or none). The server always answers a POST with one JSON object,
 * which such a client reads, so the request is passed on as if it had listed both instead of
 * failing with 406. A client that lists both is unchanged.
 */
function acceptingJson(request: Request): Request {
  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  if (
    accept.includes("application/json") &&
    accept.includes("text/event-stream")
  )
    return request;
  if (
    accept !== "" &&
    !accept.includes("application/json") &&
    !accept.includes("*/*") &&
    !accept.includes("application/*")
  )
    return request;
  const headers = new Headers(request.headers);
  headers.set("accept", "application/json, text/event-stream");
  return new Request(request, { headers });
}

export async function handle(
  request: Request,
  env: Env,
  api: Fetcher,
  opts: HandleOptions = {},
): Promise<Response> {
  const res = await runWithUsageWaitUntil(opts.waitUntil, () =>
    handleRequest(request, env, api, opts),
  );
  return withContentSignal(res, request);
}

async function handleRequest(
  request: Request,
  env: Env,
  api: Fetcher,
  opts: HandleOptions = {},
): Promise<Response> {
  const url = new URL(request.url);
  let path = url.pathname.replace(/\/+$/, "") || "/";
  // /mcp/signin is /mcp for a header-less client that should sign in: without credentials it
  // gets the 401 challenge that starts OAuth (bare /mcp stays open for the free tier). Like
  // /mcp it answers on every host; the challenge names the API host's metadata.
  const signIn = path === MCP_SIGNIN_PATH;
  if (signIn) {
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: corsHeaders() });
    if (!request.headers.get("authorization")) return signInChallenge(env);
    request = new Request(`${url.origin}/mcp${url.search}`, request);
    path = "/mcp";
  }
  if (path === "/mcp" && request.method === "POST")
    request = acceptingJson(request);
  const seen = (status: number) =>
    recordRequest(env, { host: url.host, path: url.pathname, status });
  try {
    // Uptime monitors probe with HEAD: answer it as the GET (same limits, same status), no body.
    if (request.method === "HEAD" && path === "/health") {
      const res = await route(
        new Request(request.url, { method: "GET", headers: request.headers }),
        env,
        api,
        opts,
      );
      seen(res.status);
      return new Response(null, { status: res.status, headers: res.headers });
    }
    const res = await route(request, env, api, opts);
    seen(res.status);
    // A rejected token at /mcp/signin points back at the sign-in URL's own metadata.
    if (signIn && res.status === 401) {
      const h = res.headers.get("www-authenticate");
      if (h?.includes(resourceMetadataUrl(env) + '"')) {
        const out = new Response(res.body, res);
        out.headers.set(
          "www-authenticate",
          h.replace(
            `"${resourceMetadataUrl(env)}"`,
            `"${signInResourceMetadataUrl(env)}"`,
          ),
        );
        return out;
      }
    }
    return res;
  } catch (err) {
    if (err instanceof MeterUnavailable) {
      console.error(JSON.stringify({ msg: "meter unavailable" }));
      seen(503);
      return serviceUnavailable(path);
    }
    throw err;
  }
}

async function route(
  request: Request,
  env: Env,
  api: Fetcher,
  opts: HandleOptions,
): Promise<Response> {
  const now = opts.now ?? Date.now;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const host = url.host.toLowerCase();
  const apiBase = (env.API_URL ?? "https://api.factlot.com").replace(/\/$/, "");
  const site = siteUrl(env);
  let subject: string | undefined;
  const addressKey = async () =>
    (subject ??= await addressSubject(
      clientAddress(request),
      now(),
      env.IP_HASH_SALT,
    ));

  if (request.method === "OPTIONS" && (isApiPath(path) || isApiHost(host)))
    return new Response(null, { status: 204, headers: corsHeaders() });

  if (host === "mta-sts.factlot.com") {
    if (
      path === "/.well-known/mta-sts.txt" &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      const policy =
        "version: STSv1\r\nmode: enforce\r\nmx: smtp.google.com\r\nmax_age: 604800\r\n";
      return new Response(request.method === "HEAD" ? null : policy, {
        status: 200,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "public, max-age=3600",
        },
      });
    }
    return new Response("Not Found", { status: 404 });
  }

  if (host === "www.factlot.com")
    return Response.redirect(
      `https://factlot.com${url.pathname}${url.search}`,
      301,
    );

  // A person who opens the MCP URL in a browser gets directions; every other GET keeps the
  // JSON-RPC 405 an MCP client expects.
  if (
    path === "/mcp" &&
    request.method === "GET" &&
    (request.headers.get("accept") ?? "").toLowerCase().includes("text/html")
  )
    return mcpBrowserPage(site, apiBase);

  // The pages' stylesheet, its two font files and the icon, on every host (billing and account
  // pages can be served on the API host too). Each by its exact path: anything else under /fonts/
  // is the host's own to answer.
  if (PAGE_ASSETS.has(path) && env.ASSETS) return env.ASSETS.fetch(request);

  // Billing pages for people (any host). Both reach Stripe, so both count against the
  // per-address free-tier budget: a crawler following "Start Pro" cannot open sessions in bulk.
  if (path === "/billing/checkout" || path === "/billing/success") {
    // Both browser billing pages are GET-only: POST checkout lives at /v1/billing/checkout, and
    // HEAD on /billing/success from a link prefetcher must not redeem the one-time key.
    if (request.method !== "GET")
      return apiError(
        405,
        "MethodNotAllowed",
        "GET this page",
        `GET ${path}`,
        {},
        { allow: "GET" },
      );
    const ok = await metered(
      env.RL_ANON.limit({ key: `billing:${await addressKey()}` }),
    );
    if (!ok.success)
      return rateLimited(path, ANONYMOUS_REQUESTS_PER_MINUTE, "anonymous");
    if (path === "/billing/checkout") {
      const res = await checkoutRoute(env, request, url, opts.fetchImpl, now);
      await countCheckoutStart(env, request, url, res);
      return res;
    }
    return successRoute(env, url, opts.fetchImpl, deferWith(opts));
  }
  // Dark unless FREE_KEY_ENABLED is exactly "true": the paths then fall through to 404.
  if (
    freeKeyEnabled(env) &&
    (path === "/v1/keys/free" ||
      path === "/v1/keys/free/delete" ||
      path === "/account/free-key" ||
      path.startsWith("/account/free-key/") ||
      path === "/account/free-key-delete" ||
      path.startsWith("/account/free-key-delete/"))
  )
    return freeKeyRoute(request, env, url, path, opts, await addressKey());
  // Dark unless LIFECYCLE_EMAILS_ENABLED is exactly "true": the paths then fall through to 404.
  if (
    lifecycleEnabled(env) &&
    (path === "/account/stop" ||
      path.startsWith("/account/stop/") ||
      path === "/account/lifecycle")
  ) {
    // The two form posts are limited per address and their bodies capped, like the recovery form.
    let body: string | undefined;
    if (
      request.method === "POST" &&
      (path === "/account/stop" || path === "/account/lifecycle")
    ) {
      const address = await addressSubject(
        clientAddress(request),
        now(),
        env.IP_HASH_SALT,
      );
      if (
        !(await metered(env.RL_ANON.limit({ key: `lifecycle:${address}` })))
          .success
      )
        return messagePage(
          429,
          "Optional emails",
          "Too many tries from this address. Wait a minute.",
        );
      body = await readBody(request, 4 * 1024);
      if (body === undefined)
        return messagePage(413, "Optional emails", "The form is too large.");
    }
    const res = await lifecycleRoute(request, env, url, path, {
      now,
      body,
      fetchImpl: opts.fetchImpl,
      defer: deferWith(opts),
    });
    if (res) return res;
  }
  if (path === "/account/recover" || path.startsWith("/account/recover/"))
    return recoverRoute(request, env, url, path, opts);
  if (path === "/account") return accountRoute(request, env, url, api, opts);
  // Watch-list alert stop and confirmation links (watch.ts); dark unless WATCH_LISTS_ENABLED is "true".
  if (
    watchEnabled(env) &&
    (path.startsWith(STOP_PATH) || path.startsWith(CONFIRM_PATH))
  ) {
    const ok = await metered(
      env.RL_ANON.limit({ key: `watchstop:${await addressKey()}` }),
    );
    if (!ok.success)
      return rateLimited(path, ANONYMOUS_REQUESTS_PER_MINUTE, "anonymous");
    return path.startsWith(STOP_PATH)
      ? watchStopRoute(request, env, path)
      : watchConfirmRoute(request, env, path, { now });
  }
  if (path === "/v1/billing/webhook") {
    if (request.method !== "POST")
      return apiError(
        405,
        "MethodNotAllowed",
        `use POST for ${path}`,
        `POST ${path}`,
        {},
        { allow: "POST" },
      );
    return handleWebhook(env, request, now, opts.fetchImpl);
  }

  // OAuth 2.1 for header-less MCP clients (oauth.ts), on the API host.
  if (isApiHost(host) && isOAuthPath(path))
    return (await oauthRoute(request, env, url, path, {
      resolveKey,
      fetchImpl: opts.fetchImpl,
      now,
      defer: deferWith(opts),
      waitUntil: opts.waitUntil,
    }))!;

  // The website's lookup by address (/try/ and /lookup/) was withdrawn on 14 November 2026: the
  // hosted registry holds 18 of Texas's 254 counties and a few other regions, commercial parcels
  // only, so a form that accepts any address answered most of them with nothing or with a parcel
  // somewhere else. Old addresses (sent in email, so kept for good) go to the Texas page (/try/,
  // whose audience was Texas tax staff) or the coverage page (/lookup/), on both hosts, with the
  // query dropped; nothing is looked up. The registry tools themselves (REST and MCP) are unchanged.
  if (isRetiredLookupPath(path))
    return request.method === "GET" || request.method === "HEAD"
      ? retiredLookupRedirect(site, path)
      : apiError(
          405,
          "MethodNotAllowed",
          "GET this page",
          `GET ${site}/coverage/`,
          {},
          { allow: "GET, HEAD" },
        );

  // Public property pages and their sitemaps (property-pages.ts; off unless PROPERTY_PAGES_ENABLED).
  if (!isApiHost(host)) {
    const property = await propertyPagesRoute(request, env, path, opts);
    if (property) return property;
  }

  // Retired site addresses (/buildings/…, /markets/…, /questions/…, /search, /for-ai) go where
  // legacy-paths.ts sends them: the sister site's page when it has one, else the nearest live page.
  if (
    !isApiHost(host) &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    const moved = legacyRedirect(url.pathname);
    if (moved) return Response.redirect(new URL(moved, url), 301);
  }

  // The public keys that verify attestations of computed results (attestation.ts). Public, no key
  // needed, cached for five minutes. `keys` is empty while the service has no signing key.
  if (
    path === ATTESTATION_KEYS_PATH &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    const keys = await publishedAttestationKeys();
    return withHeaders(
      json(200, {
        format: "factlot.attestation_keys",
        version: 1,
        keys,
      }),
      {
        ...corsHeaders(),
        "cache-control": "public, max-age=300",
      },
    );
  }

  // First-party visitor & conversion funnel telemetry on both factlot.com and api.factlot.com.
  if (path === "/v1/telemetry") {
    if (request.method === "POST") {
      const ok = await metered(
        env.RL_ANON.limit({ key: `telemetry:${await addressKey()}` }),
      );
      if (!ok.success)
        return new Response(null, {
          status: 429,
          headers: { ...corsHeaders(), "retry-after": "60" },
        });
    }
    return telemetryRoute(request, env, corsHeaders());
  }

  // Serve agent, MCP, and LLM discovery documents on BOTH factlot.com and api.factlot.com with CORS & preflight.
  if (
    path === "/.well-known/agent.json" ||
    path === "/.well-known/agent-card.json" ||
    path === "/.well-known/mcp.json" ||
    path === "/.well-known/mcp/server-card.json" ||
    path === "/.well-known/mcp-registry-auth" ||
    path === "/llms.txt" ||
    path === "/llms-full.txt"
  ) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if ((request.method === "GET" || request.method === "HEAD") && env.ASSETS) {
      const asset = await env.ASSETS.fetch(
        new Request(new URL(path, `${site}/`), { method: request.method }),
      );
      if (asset.ok) {
        const extra =
          path === "/.well-known/mcp-registry-auth"
            ? { ...corsHeaders(), "content-type": "text/plain; charset=utf-8" }
            : corsHeaders();
        return withHeaders(asset, extra);
      }
    }
  }

  // Landing page on the apex and www hosts (with Accept: text/markdown negotiation & Markdown 404s).
  if (!isApiHost(host) && !isApiPath(path) && env.ASSETS) {
    const assetRes = await env.ASSETS.fetch(request);
    if (request.method === "GET" || request.method === "HEAD") {
      if (assetRes.status === 404 && prefersMarkdown(request)) {
        return markdownNotFoundResponse(site, request.method, path);
      }
      const ct = (assetRes.headers.get("content-type") ?? "").toLowerCase();
      if (assetRes.ok && ct.includes("text/html")) {
        if (prefersMarkdown(request)) {
          if (path === "/" || path === "/index.html") {
            const llmsAsset = await env.ASSETS.fetch(
              new Request(new URL("/llms.txt", `${site}/`), { method: "GET" }),
            );
            if (llmsAsset.ok) {
              const llmsBody = await llmsAsset.text();
              return new Response(request.method === "HEAD" ? null : llmsBody, {
                status: 200,
                headers: {
                  "content-type": "text/markdown; charset=utf-8",
                  vary: "Accept",
                  link: `<${site}/llms.txt>; rel="describedby"; type="text/plain"`,
                },
              });
            }
          }
          const htmlText = await assetRes.text();
          const mdTwin = htmlToMarkdownTwin(htmlText, `${site}${path}`, site);
          return new Response(request.method === "HEAD" ? null : mdTwin, {
            status: 200,
            headers: {
              "content-type": "text/markdown; charset=utf-8",
              vary: "Accept",
              link: `<${site}/llms.txt>; rel="describedby"; type="text/plain"`,
            },
          });
        }
        return withHeaders(assetRes, {
          vary: "Accept",
          link: `<${site}/llms.txt>; rel="describedby"; type="text/plain"`,
        });
      }
      if (assetRes.status === 404) {
        return withHeaders(assetRes, { vary: "Accept" });
      }
    }
    return assetRes;
  }

  // The API host's own robots.txt, sitemap.xml, and shared static styles/trust/developer pages.
  if (path === "/robots.txt")
    return new Response(
      `${API_ROBOTS.trimEnd()}\nSitemap: ${apiBase}/sitemap.xml\n`,
      {
        headers: { "content-type": "text/plain; charset=utf-8" },
      },
    );
  if (
    path === "/sitemap.xml" &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    const apiUrls = [
      `${apiBase}/`,
      `${apiBase}/developers/`,
      `${apiBase}/about/`,
      `${apiBase}/contact/`,
      `${apiBase}/privacy`,
      `${apiBase}/terms`,
      `${apiBase}/llms.txt`,
      `${apiBase}/openapi.json`,
      `${apiBase}/openapi-3.0.json`,
      `${apiBase}/.well-known/agent.json`,
      `${apiBase}/.well-known/mcp.json`,
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${apiUrls
      .map((u) => `  <url><loc>${u}</loc></url>`)
      .join("\n")}\n</urlset>\n`;
    return new Response(request.method === "HEAD" ? null : xml, {
      status: 200,
      headers: { "content-type": "application/xml; charset=utf-8" },
    });
  }
  if (
    env.ASSETS &&
    (request.method === "GET" || request.method === "HEAD") &&
    (PAGE_ASSETS.has(path) ||
      path === "/favicon.ico" ||
      path === "/icon-48.png" ||
      path === "/icon-192.png" ||
      path === "/icon-512.png" ||
      path === "/apple-touch-icon.png" ||
      path === "/site.webmanifest" ||
      path === "/social-preview.png" ||
      path === "/developers" ||
      path === "/developers/" ||
      path === "/about" ||
      path === "/about/" ||
      path === "/contact" ||
      path === "/contact/" ||
      path === "/privacy" ||
      path === "/terms")
  ) {
    const assetPath =
      path === "/developers"
        ? "/developers/"
        : path === "/about"
          ? "/about/"
          : path === "/contact"
            ? "/contact/"
            : path;
    const assetRes = await env.ASSETS.fetch(
      new Request(new URL(assetPath, `${site}/`), { method: "GET" }),
    );
    if (assetRes.ok) {
      const ct = (assetRes.headers.get("content-type") ?? "").toLowerCase();
      if (ct.includes("text/html")) {
        if (prefersMarkdown(request)) {
          const htmlText = await assetRes.text();
          const mdTwin = htmlToMarkdownTwin(
            htmlText,
            `${apiBase}${assetPath}`,
            apiBase,
          );
          return new Response(request.method === "HEAD" ? null : mdTwin, {
            status: 200,
            headers: {
              ...corsHeaders(),
              "content-type": "text/markdown; charset=utf-8",
              vary: "Accept",
              link: `<${apiBase}/llms.txt>; rel="describedby"; type="text/plain"`,
            },
          });
        }
        return withHeaders(
          request.method === "HEAD"
            ? new Response(null, { status: 200, headers: assetRes.headers })
            : assetRes,
          {
            vary: "Accept",
            link: `<${apiBase}/llms.txt>; rel="describedby"; type="text/plain"`,
          },
        );
      }
      return request.method === "HEAD"
        ? new Response(null, { status: 200, headers: assetRes.headers })
        : assetRes;
    }
  }

  // --- API ---------------------------------------------------------------------------------
  if (path === "/v1/plans" || (path === "/" && request.method === "GET")) {
    const gating = gatingEnabled(env);
    const plans = publicPlans(
      apiBase.replace("://api.", "://"),
      gating,
      freeKeyEnabled(env),
    );
    const checkout_open = checkoutOpen(env);
    const checkout = checkoutInfo(apiBase);
    if (path === "/v1/plans")
      return withHeaders(
        json(200, {
          plans,
          quotas: QUOTA_RULES,
          ...(gating ? { gating: GATING_INFO } : {}),
          model_tools: modelPlansInfo(modelEnabled(env)),
          reports: { available: reportsEnabled(env), ...reportLimits() },
          ...(watchEnabled(env) ? { watch_lists: watchPlansInfo() } : {}),
          checkout_open,
          checkout,
        }),
        {
          ...corsHeaders(),
          "ratelimit-limit": String(ANONYMOUS_REQUESTS_PER_MINUTE),
          "ratelimit-remaining": String(ANONYMOUS_REQUESTS_PER_MINUTE - 1),
          "ratelimit-reset": "60",
          "ratelimit-policy": `${ANONYMOUS_REQUESTS_PER_MINUTE};w=60`,
          "x-api-version": "2026-12-01",
        },
      );
    if (prefersMarkdown(request)) {
      const apiMd = [
        "# FactLot Hosted Commercial Real Estate API & MCP Server",
        "",
        `> Keyless free tier and paid Pro/Team API serving 1,099,275 commercial parcels across 87 U.S. counties (87,717 Harris County HCAD 2022–2026), 26 deterministic CRE calculators, and 63 Streamable HTTP MCP tools at \`${apiBase}/mcp\`.`,
        "",
        "## When to use this",
        `- Call \`POST ${apiBase}/mcp\` (or REST \`${apiBase}/v1/...\`) when an AI agent needs deterministic CRE calculations (IRR, NPV, DCF, DSCR, WALT, NER, CAM reconciliation, 1031 exchange, TX §42.26 unequal-appraisal math) or cited county commercial parcel records.`,
        "- Pair with FactLot OS (`https://record.factlot.com/mcp`) for 894-county Layer 1 records and Sealed FactLot Packets, and Fact Lease (`https://factlease.com/mcp`) for live Houston & San Antonio asking rents.",
        "",
        "## Protocol & Documentation Links",
        `- Streamable HTTP MCP: [${apiBase}/mcp](${apiBase}/mcp) · Core pack: [${apiBase}/mcp?pack=core](${apiBase}/mcp?pack=core) · Houston pack: [${apiBase}/mcp?pack=houston](${apiBase}/mcp?pack=houston)`,
        `- OAuth 2.1 MCP Sign-In: [${apiBase}/mcp/signin](${apiBase}/mcp/signin)`,
        `- OpenAPI 3.1: [${apiBase}/openapi.json](${apiBase}/openapi.json) · OpenAPI 3.0: [${apiBase}/openapi-3.0.json](${apiBase}/openapi-3.0.json)`,
        `- Developer Portal: [${apiBase}/developers/](${apiBase}/developers/)`,
        `- Agent Instructions: [${apiBase}/llms.txt](${apiBase}/llms.txt) · Sitemap: [${apiBase}/sitemap.xml](${apiBase}/sitemap.xml)`,
        `- Trust & Governance: [About](${apiBase}/about/) · [Contact](${apiBase}/contact/) · [Privacy](${apiBase}/privacy) · [Terms](${apiBase}/terms)`,
        "",
      ].join("\n");
      return new Response(apiMd, {
        status: 200,
        headers: {
          ...corsHeaders(),
          "content-type": "text/markdown; charset=utf-8",
          vary: "Accept",
          link: `<${apiBase}/llms.txt>; rel="describedby"; type="text/plain"`,
          "ratelimit-limit": String(ANONYMOUS_REQUESTS_PER_MINUTE),
          "ratelimit-remaining": String(ANONYMOUS_REQUESTS_PER_MINUTE - 1),
          "ratelimit-reset": "60",
          "ratelimit-policy": `${ANONYMOUS_REQUESTS_PER_MINUTE};w=60`,
          "x-api-version": "2026-12-01",
        },
      });
    }
    if (host.startsWith("api.") && prefersHtmlOverJson(request)) {
      const jsonLd = JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Organization",
            "@id": "https://factlot.com/#organization",
            name: "FactLot",
            url: "https://factlot.com/",
            logo: "https://factlot.com/icon-512.png",
            email: CONTACT,
            address: {
              "@type": "PostalAddress",
              postOfficeBoxNumber: "12488",
              addressLocality: "San Antonio",
              addressRegion: "TX",
              postalCode: "78212",
              addressCountry: "US",
            },
            contactPoint: [
              {
                "@type": "ContactPoint",
                contactType: "developer support",
                email: CONTACT,
                url: `${apiBase}/contact/`,
                availableLanguage: ["en"],
              },
            ],
            sameAs: [
              "https://github.com/factlot/factlot",
              "https://factlot.com/",
              "https://record.factlot.com/",
            ],
          },
          {
            "@type": "WebAPI",
            "@id": `${apiBase}/#webapi`,
            name: "FactLot Hosted Commercial Real Estate API & MCP Server",
            url: `${apiBase}/`,
            documentation: `${apiBase}/developers/`,
            termsOfService: `${apiBase}/terms`,
            provider: { "@id": "https://factlot.com/#organization" },
          },
        ],
      });
      const apiHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>FactLot Hosted CRE API &amp; MCP Server — api.factlot.com</title>
  <meta name="description" content="FactLot Hosted Commercial Real Estate API and Streamable HTTP MCP Server: 1,099,275 cited U.S. parcels (87,717 Harris County HCAD 2022–2026), 26 deterministic CRE calculators, OpenAPI 3.1/3.0, and zero-auth free tier." />
  <link rel="canonical" href="${apiBase}/" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="FactLot API" />
  <meta property="og:url" content="${apiBase}/" />
  <meta property="og:title" content="FactLot Hosted CRE API &amp; MCP Server" />
  <meta property="og:description" content="63 Streamable HTTP MCP tools, OpenAPI 3.1/3.0, 26 deterministic CRE calculators, and 1,099,275 cited commercial parcels with a zero-auth free tier." />
  <meta property="og:image" content="https://factlot.com/social-preview.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="icon" href="/favicon.ico" sizes="32x32" />
  <link rel="alternate" type="text/markdown" href="/llms.txt" title="FactLot LLMs.txt" />
  <link rel="stylesheet" href="/styles.css" />
  <script type="application/ld+json">${jsonLd}</script>
</head>
<body>
  <header class="site-header">
    <div class="wrap row">
      <a class="brand" href="${site}/">FactLot API</a>
      <nav aria-label="API navigation">
        <ul>
          <li><a href="/developers/">Developers</a></li>
          <li><a href="/openapi.json">OpenAPI 3.1</a></li>
          <li><a href="/openapi-3.0.json">OpenAPI 3.0</a></li>
          <li><a href="/llms.txt">llms.txt</a></li>
          <li><a href="/about/">About</a></li>
          <li><a href="/contact/">Contact</a></li>
          <li><a href="/privacy">Privacy</a></li>
        </ul>
      </nav>
    </div>
  </header>
  <main class="wrap">
    <h1>FactLot Hosted Commercial Real Estate API &amp; MCP Server</h1>
    <p>Keyless free tier and production REST + Streamable HTTP MCP server providing 26 deterministic commercial real estate calculators with audit trails, canonical <code>fl:*</code> identifiers, Texas Tax Code §42.26 unequal-appraisal analysis, and 1,099,275 cited public-record parcels across 87 U.S. counties (including 87,717 Harris County HCAD commercial parcels for 2022–2026).</p>
    <section>
      <h2>Protocol Endpoints &amp; Machine-Readable Schemas</h2>
      <ul>
        <li><strong>Streamable HTTP MCP (63 tools):</strong> <code>POST ${apiBase}/mcp</code> · <a href="/.well-known/mcp.json">/.well-known/mcp.json</a> · Focused packs: <code>?pack=core</code> (20 tools) &amp; <code>?pack=houston</code> (15 tools) · OAuth 2.1: <code>${apiBase}/mcp/signin</code></li>
        <li><strong>OpenAPI Specifications:</strong> <a href="/openapi.json">${apiBase}/openapi.json</a> (OpenAPI 3.1) · <a href="/openapi-3.0.json">${apiBase}/openapi-3.0.json</a> (OpenAPI 3.0) · <a href="/openapi-3.0.json?profile=bedrock">Bedrock Agents Profile</a></li>
        <li><strong>Google A2A &amp; Agent Instructions:</strong> <a href="/.well-known/agent.json">/.well-known/agent.json</a> · <a href="/llms.txt">/llms.txt</a> · <a href="/llms-full.txt">/llms-full.txt</a> · <a href="/v1/plans">/v1/plans</a></li>
      </ul>
    </section>
    <section>
      <h2>Zero-Auth Free Tier, API Versioning &amp; Trust Governance</h2>
      <p>Call calculators and public-record lookups immediately without an API key (60 requests/min, 25 lookups/day per IP), or mint a self-serve free key at <a href="${site}/account">${site}/account</a>. REST routes are versioned under <code>/v1/</code> and <code>X-API-Version: 2026-12-01</code> with IETF <code>RateLimit-*</code> headers and a 180-day <code>Sunset</code>/<code>Deprecation</code> policy documented in the <a href="/developers/">Developer Portal</a>.</p>
      <p>Companion platforms: <a href="https://record.factlot.com/">FactLot OS (894-county Layer 1 Registry)</a> and <a href="https://factlease.com/">Fact Lease (Houston &amp; San Antonio Asking Rents)</a>. Operator &amp; legal: <a href="/about/">About FactLot</a> · <a href="/contact/">Contact</a> · <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a>.</p>
    </section>
  </main>
</body>
</html>`;
      return new Response(apiHtml, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          vary: "Accept",
          link: `<${apiBase}/llms.txt>; rel="describedby"; type="text/plain"`,
          "ratelimit-limit": String(ANONYMOUS_REQUESTS_PER_MINUTE),
          "ratelimit-remaining": String(ANONYMOUS_REQUESTS_PER_MINUTE - 1),
          "ratelimit-reset": "60",
          "ratelimit-policy": `${ANONYMOUS_REQUESTS_PER_MINUTE};w=60`,
          "x-api-version": "2026-12-01",
        },
      });
    }
    return withHeaders(
      json(200, {
        name: "FactLot",
        description:
          "FactLot — Houston & US Commercial Real Estate (CRE) MCP Server & Open Fact Layer: 87,717 Harris County (HCAD) commercial parcels (2022–2026), 1,099,275 US parcels, 26 deterministic CRE calculators, and Texas §42.26 tax protest tools.",
        mcp: `${apiBase}/mcp`,
        mcp_core: `${apiBase}/mcp?pack=core`,
        mcp_houston: `${apiBase}/mcp?pack=houston`,
        mcp_signin: `${apiBase}/mcp/signin`,
        openapi: `${apiBase}/openapi.json`,
        openapi_3_0: `${apiBase}/openapi-3.0.json`,
        openapi_3_0_bedrock: `${apiBase}/openapi-3.0.json?profile=bedrock`,
        agent_card: `${apiBase}/.well-known/agent.json`,
        agent_card_v03: `${apiBase}/.well-known/agent-card.json`,
        mcp_card: `${apiBase}/.well-known/mcp.json`,
        mcp_server_card: `${apiBase}/.well-known/mcp/server-card.json`,
        tools: `${apiBase}/v1/tools`,
        auth: "none for the free tier; Authorization: Bearer <FactLot key> for paid plans",
        plans,
        quotas: QUOTA_RULES,
        checkout_open,
        checkout,
        onboarding: `${apiBase}/v1/onboarding`,
        account: `${site}/account`,
        source: "https://github.com/factlot/factlot",
        docs: "https://factlot.com/llms.txt",
        docs_full: "https://factlot.com/llms-full.txt",
        houston_cre: "https://factlot.com/houston/",
        houston_benchmark_report:
          "https://factlot.com/houston/2026-hcad-commercial-valuations/",
        platform_os: "https://record.factlot.com/",
        contact: CONTACT,
      }),
      {
        ...corsHeaders(),
        vary: "Accept",
        link: `<${apiBase}/llms.txt>; rel="describedby"; type="text/plain"`,
        "ratelimit-limit": String(ANONYMOUS_REQUESTS_PER_MINUTE),
        "ratelimit-remaining": String(ANONYMOUS_REQUESTS_PER_MINUTE - 1),
        "ratelimit-reset": "60",
        "ratelimit-policy": `${ANONYMOUS_REQUESTS_PER_MINUTE};w=60`,
        "x-api-version": "2026-12-01",
      },
    );
  }
  if (path === "/v1/billing/checkout") {
    if (request.method !== "POST")
      return apiError(
        405,
        "MethodNotAllowed",
        `use POST for ${path}`,
        `POST ${path}`,
        {},
        { allow: "POST" },
      );
    const ok = await metered(
      env.RL_ANON.limit({ key: `checkout:${await addressKey()}` }),
    );
    if (!ok.success)
      return rateLimited(path, ANONYMOUS_REQUESTS_PER_MINUTE, "anonymous");
    const checkout = await checkoutRoute(
      env,
      request,
      url,
      opts.fetchImpl,
      now,
    );
    await countCheckoutStart(env, request, url, checkout);
    return withHeaders(checkout, corsHeaders());
  }
  if (path.startsWith("/v1/billing/claim/")) {
    // GET only. HEAD also reaches this branch in a Worker, and redeeming on it would discard the
    // one-time key into a response with no body (link prefetchers and uptime probes send HEAD).
    if (request.method !== "GET")
      return withHeaders(
        json(
          405,
          {
            error: "MethodNotAllowed",
            code: "MethodNotAllowed",
            message: "GET this URL",
            next: "GET",
          },
          { allow: "GET" },
        ),
        corsHeaders(),
      );
    const ok = await metered(
      env.RL_ANON.limit({ key: `claim:${await addressKey()}` }),
    );
    if (!ok.success)
      return rateLimited(path, ANONYMOUS_REQUESTS_PER_MINUTE, "anonymous");
    const token = path.slice("/v1/billing/claim/".length);
    // One poll per token every 2 seconds (named by the token's hash, never the token).
    const perToken = await metered(
      env.RL_CLAIM.limit({ key: await hashKey(token) }),
    );
    if (!perToken.success)
      return errorResponse(
        path,
        429,
        -32000,
        {
          error: "RateLimited",
          code: "RateLimited",
          message: `poll a claim URL at most once every ${CLAIM_POLL_MS / 1000} seconds`,
          retry_after_seconds: CLAIM_POLL_MS / 1000,
          next: "wait, then GET this URL again",
        },
        { "retry-after": String(CLAIM_POLL_MS / 1000) },
      );
    return withHeaders(
      await claimRoute(env, token, {
        fetchImpl: opts.fetchImpl,
        now,
        defer: deferWith(opts),
      }),
      corsHeaders(),
    );
  }
  if (path === "/v1/onboarding") {
    const planParam = url.searchParams.get("plan");
    const guide = setupGuide({
      api: apiBase,
      site,
      plan: isPlanId(planParam) ? PLANS[planParam] : undefined,
      placeholder: KEY_PLACEHOLDER,
      model: modelEnabled(env),
    });
    const markdown =
      (request.headers.get("accept") ?? "").includes("text/markdown") ||
      url.searchParams.get("format") === "md";
    return new Response(
      markdown ? guideMarkdown(guide) : JSON.stringify(guide, null, 2),
      {
        headers: {
          ...corsHeaders(),
          "content-type": markdown
            ? "text/markdown; charset=utf-8"
            : "application/json; charset=utf-8",
          "cache-control": "public, max-age=300",
          vary: "accept",
        },
      },
    );
  }

  // Report downloads: the link is the credential (a 256-bit token), so no key is read. Limited
  // per address and per token (named by the token's hash).
  if (path.startsWith(DOWNLOAD_PATH)) {
    const token = path.slice(DOWNLOAD_PATH.length);
    const byAddress = await metered(
      env.RL_ANON.limit({ key: `reportdl-ip:${await addressKey()}` }),
    );
    const byToken =
      byAddress.success &&
      (await metered(
        env.RL_ANON.limit({ key: await downloadLimitKey(token) }),
      ));
    if (!byAddress.success || !byToken || !byToken.success)
      return rateLimited(path, ANONYMOUS_REQUESTS_PER_MINUTE, "anonymous");
    return withHeaders(
      await reportDownload(request, env, token, now()),
      corsHeaders(),
    );
  }

  // Who is calling. Rejected tokens spend a per-address budget, checked before the key store
  // is read, so a flood of made-up keys is refused cheaply.
  const authHeader = request.headers.get("authorization");
  const token = bearer(authHeader);
  // A header that is present but not "Bearer <token>" (a "Token ..." scheme, a bare key, "Bearer"
  // alone) used to fall through to the free tier, hiding the mistake. Refuse it with 401 (with
  // RFC 9728 WWW-Authenticate on /mcp, and the OAuth sign-in message when an OAuth-shaped token
  // was sent without "Bearer "). This answer does not spend the rejected-key budget (authfail):
  // the caller has not tried a key yet, and fixing the header must not meet a lockout.
  if (token === undefined && authHeader !== null && authHeader.trim() !== "") {
    if (path === "/mcp" && isOAuthToken(authHeader.trim().split(/\s+/).pop()!))
      return unauthorized(path, env, true);
    const challenge =
      path === "/mcp"
        ? wwwAuthenticate(env, {
            code: "invalid_request",
            description: "The Authorization header must use the Bearer scheme",
          })
        : 'Bearer realm="factlot"';
    return errorResponse(
      path,
      401,
      -32001,
      {
        error: "Unauthorized",
        code: "MalformedAuthorization",
        message:
          'the Authorization header must be "Bearer <your FactLot key>" (one space, no other scheme). Free use needs no header at all.',
        next: "send Authorization: Bearer <key>, or remove the header for the free tier",
      },
      { "www-authenticate": challenge },
    );
  }
  let paid: PaidCaller | undefined;
  // An OAuth access token (header-less clients, /mcp only): a subscription or a free connection.
  let oauth: OAuthCaller | undefined;
  // A free key (fl_free_..., issued by email): anonymous-tier limits on its own meter.
  let freeKey: FreeKeyCaller | undefined;
  if (token !== undefined) {
    const failKey = `authfail:${await addressKey()}`;
    if (!(await metered(env.RL_ANON.peek({ key: failKey }))).success)
      return errorResponse(
        path,
        429,
        -32000,
        {
          error: "RateLimited",
          message:
            "too many rejected API keys from this address; retry in 60s.",
          retry_after_seconds: 60,
          next: "check the key, then retry after 60 seconds",
        },
        { "retry-after": "60" },
      );
    if (isOAuthToken(token)) {
      oauth =
        path === "/mcp"
          ? await resolveOAuthToken(env, token, {
              fetchImpl: opts.fetchImpl,
              now: opts.now,
              defer: deferWith(opts),
            })
          : undefined;
      if (!oauth) {
        await metered(env.RL_ANON.limit({ key: failKey }));
        return unauthorized(path, env, true);
      }
      if (oauth.tier === "paid") paid = oauth.paid;
    } else if (isFreeKeyToken(token)) {
      freeKey = await resolveFreeKey(env, token);
      if (!freeKey) {
        await metered(env.RL_ANON.limit({ key: failKey }));
        return unauthorized(path, env);
      }
    } else {
      paid = await resolveKey(env, token, opts);
      if (!paid) {
        await metered(env.RL_ANON.limit({ key: failKey }));
        return unauthorized(path, env);
      }
    }
  }

  const accountPath =
    path === "/v1/account" ||
    path === "/v1/account/usage" ||
    path === "/v1/billing/portal" ||
    path === "/v1/billing/rotate" ||
    path === "/v1/billing/keys" ||
    path.startsWith("/v1/billing/keys/") ||
    path.startsWith("/v1/account/connections/");
  if (accountPath) {
    if (!paid)
      return withHeaders(
        apiError(
          401,
          "Unauthorized",
          "send your FactLot key as a bearer token",
          "Authorization: Bearer <key>; lost it? " + `${site}/account#recover`,
        ),
        corsHeaders(),
      );
    return withHeaders(await accountApi(request, env, path, paid, opts), {
      ...corsHeaders(),
    });
  }

  if (paid && !paid.active) return inactive(path, paid.record, site);
  const tier: Tier = paid ? paid.record.plan : "anonymous";
  // The model-backed tools (doc_extract_lease, report_narrative): paid callers only.
  const modelCaller: ModelCaller | undefined = paid
    ? {
        plan: paid.record.plan,
        subject: meterSubject(paid.record, paid.hash),
      }
    : undefined;
  const perMinute = paid
    ? PLANS[paid.record.plan].requestsPerMinute
    : ANONYMOUS_REQUESTS_PER_MINUTE;

  // Usage counters (usage.ts): the caller's kind, for counts and the distinct-caller sketch.
  const kind: CallerKind = callerKind(
    paid?.record.plan ?? (freeKey ? "free" : undefined),
    oauth !== undefined && !paid,
  );
  const noteRefusal = (tool: unknown, args: unknown) =>
    countEvent(env, "plan_required", [
      isDatedGet(tool, args)
        ? "dated"
        : isYearedCandidates(tool, args)
          ? "tax_year"
          : "batch",
      kind,
    ]);
  // What the request asks of the registry.
  let mcpBody: unknown;
  let mcpText: string | undefined;
  let restText: string | undefined;
  let registryRequest = false;
  let wanted = 0;
  // Hosted tools, answered here, never by the inner handler: the account tools (with a key) and
  // report_create (everyone).
  let accountCalls: AccountCall[] = [];
  let reportCalls: AccountCall[] = [];
  let listIds: unknown[] = [];
  let mcpBatch = false;
  let onlyAccount = false;
  // Paid gating: a free caller's registry batch calls and dated registry_get calls (as_of) are
  // refused here, never metered.
  const gating = gatingEnabled(env);
  const refusedBatch = (m: unknown): m is AccountCall =>
    gating &&
    !paid &&
    typeof m === "object" &&
    m !== null &&
    (m as { method?: unknown }).method === "tools/call" &&
    (typeof (m as { id?: unknown }).id === "string" ||
      typeof (m as { id?: unknown }).id === "number") &&
    isPaidRegistryCall(
      (m as { params?: { name?: unknown } }).params?.name,
      (m as { params?: { arguments?: unknown } }).params?.arguments,
    ) &&
    REGISTRY_NAMES.has(String((m as { params: { name: string } }).params.name));
  let refuseRestBatch: ReturnType<typeof planRequired> | undefined;
  let overCap: ReadonlySet<unknown> = new Set();
  const isOverCap = (m: unknown): m is AccountCall => overCap.has(m);
  if (path === "/mcp" && request.method === "POST") {
    // A paid caller may send a PDF to doc_extract_lease; that call is answered here, and what
    // goes on to the inner handler must still fit its 1 MB.
    const bodyLimit =
      paid && modelEnabled(env) ? MODEL_MAX_BODY_BYTES : MAX_BODY_BYTES;
    mcpText = await readBody(request, bodyLimit);
    if (mcpText === undefined)
      return errorResponse(path, 413, -32600, {
        error: "PayloadTooLarge",
        message: `request body over ${bodyLimit / 1024 / 1024} MB`,
      });
    try {
      mcpBody = JSON.parse(mcpText);
    } catch {
      mcpBody = undefined; // the inner handler answers the parse error
    }
    // The inner handler refuses these too; refusing here first means nothing is metered.
    if (Array.isArray(mcpBody) && mcpBody.length > MAX_MCP_BATCH)
      return errorResponse(path, 400, -32600, {
        error: "BadRequest",
        message: `invalid request: a batch may hold at most ${MAX_MCP_BATCH} messages`,
      });
    mcpBatch = Array.isArray(mcpBody);
    const items: unknown[] = Array.isArray(mcpBody) ? mcpBody : [mcpBody];
    countToolCalls(
      env,
      items,
      kind,
      watchEnabled(env) ? USAGE_TOOL_NAMES_WATCH : USAGE_TOOL_NAMES,
    );
    // Answers are matched to calls by id when lookups are charged, so two requests with one id
    // would let an error answer stand for a real one. JSON-RPC ids must be unique in a batch.
    if (mcpBatch && hasDuplicateIds(items))
      return errorResponse(path, 400, -32600, {
        error: "BadRequest",
        message:
          "invalid request: every request in a batch needs its own id (two or more share one)",
      });
    // Batch calls past the request's ceiling on registry service calls: refused here, unmetered.
    overCap = fanoutRefusals(items, refusedBatch);
    registryRequest = items.some(
      (m) => callsRegistry(m) && !refusedBatch(m) && !overCap.has(m),
    );
    wanted = items
      .filter(
        (m): m is { id: string | number } =>
          isMeteredCall(m) && !refusedBatch(m) && !overCap.has(m),
      )
      .reduce((n, m) => n + callReserves(m), 0);
    // Hosted tools answered here: account tools (with a key), the model-backed tools (any
    // caller: without a key they answer PlanRequired, without the model ModelUnavailable) and
    // report_create (any caller).
    const hosted = (m: unknown) =>
      (paid && isAccountCall(m)) ||
      isModelCall(m) ||
      refusedBatch(m) ||
      isOverCap(m) ||
      isWatchCall(env, m);
    if (mcpBody !== undefined) {
      accountCalls = items.filter(hosted);
      reportCalls = reportsEnabled(env) ? items.filter(isReportCall) : [];
      // tools/list, and resources/read of the tool index, get the hosted tools added.
      listIds = items
        .filter(
          (m) =>
            (isToolList(m) || isToolIndexRead(m)) &&
            (m as { id?: unknown }).id !== undefined,
        )
        .map((m) => (m as { id: unknown }).id);
      if (accountCalls.length > 0 || reportCalls.length > 0) {
        const kept = items.filter(
          (m) => !hosted(m) && !(reportsEnabled(env) && isReportCall(m)),
        );
        onlyAccount = kept.length === 0;
        mcpBody = mcpBatch ? kept : kept[0];
        mcpText = onlyAccount ? undefined : JSON.stringify(mcpBody);
      }
    }
    if (mcpText !== undefined && mcpText.length > MAX_BODY_BYTES)
      return errorResponse(path, 413, -32600, {
        error: "PayloadTooLarge",
        message:
          "request body over 1 MB (only doc_extract_lease calls may be larger)",
      });
  } else if (REGISTRY_TOOLS.has(path) && request.method === "POST") {
    registryRequest = true;
    restText = await readBody(request, MAX_BODY_BYTES);
    if (restText === undefined)
      return errorResponse(path, 413, -32600, {
        error: "PayloadTooLarge",
        message: "request body over 1 MB",
      });
    const tool = REGISTRY_TOOLS.get(path)!;
    if (gating && !paid && isPaidRegistryCall(tool, parseArgs(restText))) {
      refuseRestBatch = planRequired(tool, parseArgs(restText));
      registryRequest = false;
    }
    wanted =
      isMeteredRegistryTool(tool) && !refuseRestBatch
        ? lookupsReserved(tool, parseArgs(restText))
        : 0;
  }

  // Minute limit (per address, key or connection), then registry quota (per address, free
  // connection or subscription).
  const freeSubject = async () =>
    oauth?.subject ?? freeKey?.subject ?? (await addressKey());
  // A free key's lookups also count against its address's shared daily cap (`freeaddr:`).
  const freeAddrSubject = async () => `freeaddr:${await addressKey()}`;
  // Give back `n` lookups taken in the window that ends at `resetsAt`; how many were given back
  // (fewer when the window ended in between, none when the meter failed). A free key's lookups
  // count as given back only when its address's were too.
  const giveBack = async (n: number, resetsAt: string): Promise<number> => {
    const back = (r: number | void) => (typeof r === "number" ? r : n);
    try {
      let returned = back(
        await env.METER.refund(
          paid ? meterSubject(paid.record, paid.hash) : await freeSubject(),
          paid ? "month" : "day",
          n,
          resetsAt,
        ),
      );
      if (freeKey)
        returned = Math.min(
          returned,
          back(
            await env.METER.refund(await freeAddrSubject(), "day", n, resetsAt),
          ),
        );
      return returned;
    } catch {
      console.error(JSON.stringify({ msg: "quota refund failed" }));
      return 0;
    }
  };
  // The hourly guard on answers that find nothing: up to `n` more of them are not counted while it
  // allows. Keyed like the lookup quotas: per subscription with a paid key; the free keys of one
  // address together (`freeaddr:`); a free sign-in connection on its own subject; else the address.
  // Undefined when the meter could not be asked: such answers then stay counted.
  const emptyGuard = async (n: number) => {
    const limit = EMPTY_ANSWERS_PER_HOUR[paid ? paid.record.plan : "anonymous"];
    try {
      const g = await env.METER.consume(
        paid
          ? meterSubject(paid.record, paid.hash)
          : freeKey
            ? await freeAddrSubject()
            : await freeSubject(),
        { ...EMPTY_COUNTER, limit, n },
      );
      return {
        granted: g.granted,
        note: `This answer found nothing but counts as a registry lookup: ${limit.toLocaleString("en-US")} answers that found nothing were already not counted this hour for this ${paid ? "subscription" : "IP address"}. From ${g.quota?.resets_at ?? "the next hour (UTC)"}, answers that find nothing are again not counted.`,
      };
    } catch {
      console.error(JSON.stringify({ msg: "empty-answer guard failed" }));
      return undefined;
    }
  };
  let hit: HitResult;
  let addressCapped = false;
  if (!paid) {
    const quota: QuotaSpec | undefined = registryRequest
      ? {
          kind: "day",
          limit: ANONYMOUS_REGISTRY_LOOKUPS_PER_DAY,
          n: wanted,
        }
      : undefined;
    if (freeKey) {
      // The stricter of the two: the address's minute limit and daily cap first (rotating keys
      // from one address multiplies neither), then the key's own allowance for what was granted.
      const addr = await metered(
        env.METER.hit(
          await freeAddrSubject(),
          perMinute,
          quota && { ...quota, limit: FREE_KEY_ADDRESS_LOOKUPS_PER_DAY },
        ),
      );
      if (!addr.ok) hit = addr;
      else {
        const own = await metered(
          env.METER.hit(
            freeKey.subject,
            perMinute,
            quota && addr.granted > 0
              ? { ...quota, n: addr.granted }
              : undefined,
          ),
        );
        if (!own.ok) {
          if (addr.quota && addr.granted > 0)
            await env.METER.refund(
              await freeAddrSubject(),
              "day",
              addr.granted,
              addr.quota.resets_at,
            ).catch(() => {});
          hit = own;
        } else if (!quota || addr.granted === 0) {
          hit = { ok: true, granted: 0, quota: addr.quota };
          addressCapped = quota !== undefined && wanted > 0;
        } else {
          if (addr.quota && own.granted < addr.granted)
            await env.METER.refund(
              await freeAddrSubject(),
              "day",
              addr.granted - own.granted,
              addr.quota.resets_at,
            ).catch(() => {});
          // Whichever cap ran short is the one the answer reports.
          hit = {
            ok: true,
            granted: own.granted,
            quota: addr.granted < wanted || !own.quota ? addr.quota : own.quota,
          };
          addressCapped = addr.granted < wanted;
        }
      }
    } else
      hit = await metered(env.METER.hit(await freeSubject(), perMinute, quota));
  } else {
    hit = await metered(
      env.METER.hit(oauth?.subject ?? `key:${keyId(paid.hash)}`, perMinute),
    );
    if (hit.ok && registryRequest)
      hit = await metered(
        env.METER.consume(meterSubject(paid.record, paid.hash), {
          kind: "month",
          limit: PLANS[paid.record.plan].registryLookupsPerMonth,
          n: wanted,
        }),
      );
  }
  noteCaller(env, kind, paid ? `key:${keyId(paid.hash)}` : await freeSubject());
  if (!hit.ok)
    return rateLimited(
      path,
      perMinute,
      tier,
      oauth !== undefined,
      freeKey ? "per free key and per address" : undefined,
    );

  // Reports: metered per month against reports_per_month (reports.ts).
  const reportAddressSubject = () =>
    addressSubject(clientAddress(request), now(), env.IP_HASH_SALT, "month");
  // The free document (free-document.ts): a free, email-verified account (a free key, nothing else)
  // gets its one whole document when gating would otherwise give it the summary.
  const freeDocSubject =
    gating && freeKey && !paid && !oauth
      ? await freeDocumentSubject(freeKey.email_hash)
      : undefined;
  const reportCaller: ReportCaller = {
    tier,
    // expense_audit is part of the paid plans when gating is on (reports.ts refuses it otherwise).
    auditFull: !gating || paid !== undefined,
    // The free account's one full document also covers that document's report.
    ...(freeDocSubject !== undefined
      ? {
          freeDocumentCovers: (tool: string, documentId: string) =>
            freeDocumentCovers(env, freeDocSubject, tool, documentId, now()),
        }
      : {}),
    per: freeKey ? "email address behind a free key" : undefined,
    subject: async () =>
      paid
        ? meterSubject(paid.record, paid.hash)
        : (oauth?.subject ??
          (freeKey
            ? `freemail:${freeKey.email_hash.slice(0, 32)}`
            : undefined) ??
          reportAddressSubject()),
    // property_sheet: registry_get as this caller's own call (property-sheet.ts).
    sheet: (urn) =>
      lookupForSheet(urn, {
        plan: paid ? paid.record.plan : "free",
        registry: env.REGISTRY,
        extraSources: (env as PagesEnv).PROPERTY_PAGES_EXTRA_SOURCES,
        callMcp: (body) => route(asCaller(request, url, body), env, api, opts),
        // The same give-back the router uses for an unanswered lookup of this caller.
        giveBack: async (resetsAt) => (await giveBack(1, resetsAt)) > 0,
      }),
    // A free key's reports also count against its address's month, the meter keyless reports use.
    ...(freeKey && !paid && !oauth
      ? {
          also: {
            subject: reportAddressSubject,
            per: "IP address (keyless and free-key reports together)",
          },
        }
      : {}),
  };
  const reportOpts = { apiBase, now };
  if (path === "/v1/reports" && !reportsEnabled(env))
    return withHeaders(
      json(503, {
        error: "ReportsUnavailable",
        code: "ReportsUnavailable",
        message: "Reports are not open on the hosted API yet.",
        next: "https://factlot.com/pricing/",
      }),
      { ...corsHeaders(), "x-factlot-tier": tier },
    );
  if (path === "/v1/reports")
    return withHeaders(
      await reportsRest(request, env, reportCaller, {
        ...reportOpts,
        maxBodyBytes: MAX_BODY_BYTES,
      }),
      { ...corsHeaders(), "x-factlot-tier": tier },
    );

  const headers: Record<string, string> = {
    "x-factlot-tier": tier,
    "x-ratelimit-limit": String(perMinute),
    "ratelimit-limit": String(perMinute),
    "ratelimit-remaining": String(Math.max(0, perMinute - 1)),
    "ratelimit-reset": "60",
    "ratelimit-policy": `${perMinute};w=60`,
    "x-api-version": "2026-12-01",
  };
  if (refuseRestBatch) {
    noteRefusal(REGISTRY_TOOLS.get(path), parseArgs(restText));
    return withHeaders(json(refuseRestBatch.status, refuseRestBatch.body), {
      ...corsHeaders(),
      ...headers,
    });
  }
  let deniedError: ReturnType<typeof quotaError> | undefined;
  if (hit.quota) {
    Object.assign(headers, quotaHeaders(hit.quota));
    if (hit.granted < wanted) {
      deniedError = quotaError(hit.quota, tier, now(), {
        connection: oauth !== undefined,
        per: freeKey
          ? addressCapped
            ? "IP address (all free keys used from it together)"
            : "free key"
          : undefined,
      });
      countEvent(env, "quota_exhausted", [kind, paid ? "month" : "day"]);
      if (freeKey && !addressCapped)
        onFreeKeyLimit(env, freeKey, hit.quota, deferWith(opts), now());
      headers["retry-after"] = String(deniedError.retry_after_seconds);
    }
  }
  // The error of a refused call that reserves `needed` lookups when `left` were free for it.
  const denial = (needed: number, left: number) =>
    hit.quota && needed > 1
      ? quotaError(
          { ...hit.quota, remaining: left, used: hit.quota.limit - left },
          tier,
          now(),
          {
            needed,
            connection: oauth !== undefined,
            per: freeKey
              ? addressCapped
                ? "IP address (all free keys used from it together)"
                : "free key"
              : undefined,
          },
        )
      : deniedError!;
  if (deniedError && path !== "/mcp") {
    // A batch call that does not fit runs not at all: give back what was taken for it.
    if (hit.granted > 0 && hit.quota) {
      const returned = await giveBack(hit.granted, hit.quota.resets_at);
      headers["x-factlot-registry-quota-remaining"] = String(
        Math.min(hit.quota.limit, hit.quota.remaining + returned),
      );
    }
    return withHeaders(json(429, denial(wanted, hit.granted)), {
      ...corsHeaders(),
      ...headers,
    });
  }

  // The inner handler runs open (no keys of its own): this layer already decided access.
  // It trusts forwarding headers (worker.ts sets trustProxy), so this layer replaces anything
  // the client sent: the public scheme is always https, the host is the one Cloudflare routed,
  // and the client address is Cloudflare's.
  const exchangeAccount = await exchangeAccountId(paid, freeKey);
  const forward = async (body?: string): Promise<Response> => {
    const mayRunFreeDoc =
      freeDocSubject !== undefined && callsDocumentTool(path, body);
    // The request may have to run twice (see below): cap and keep its body to run it again.
    if (mayRunFreeDoc && body === undefined && request.method === "POST") {
      body = await readBody(request, MAX_BODY_BYTES);
      if (body === undefined)
        return errorResponse(path, 413, -32600, {
          error: "PayloadTooLarge",
          message: "request body over 1 MB",
        });
    }
    const run = mayRunFreeDoc
      ? await startFreeDocument(env, freeDocSubject, now)
      : undefined;
    const res = await forwardOnce(body, run?.host);
    if (!run) return res;
    const done = await run.finish(res.status < 400);
    // The whole answer is returned only once it is on record; else the summary, as without it.
    if (done.consumed && !done.committed) {
      await res.body?.cancel();
      return forwardOnce(body, undefined);
    }
    return res;
  };
  const forwardOnce = (body?: string, freeDocument?: FreeDocumentHost) => {
    const inner =
      body === undefined
        ? new Request(request)
        : new Request(request.url, {
            method: request.method,
            headers: request.headers,
            body,
          });
    inner.headers.delete("authorization");
    for (const h of [
      "x-forwarded-for",
      "x-forwarded-proto",
      "x-forwarded-host",
    ])
      inner.headers.delete(h);
    inner.headers.set("x-forwarded-proto", "https");
    inner.headers.set("x-forwarded-host", host);
    inner.headers.set("x-forwarded-for", clientAddress(request));
    // fact_package_send reads which account is calling from here; the key itself never passes.
    // audit_expense_statement reads the plan rule: with gating on, only a Pro or Team caller gets
    // the whole answer (a free key or no key gets the summary).
    return runWithExchangeCaller(
      {
        accountId: exchangeAccount,
        testReason: exchangeTestReason(paid),
        fullAudit: !gating || paid !== undefined,
        hosted: true,
        ...(freeDocument ? { freeDocument } : {}),
      },
      () => api.fetch(inner),
    );
  };
  const meterUsage = (status: number) =>
    env.USAGE?.writeDataPoint({
      indexes: [
        oauth
          ? `oauth-${oauth.tier}`
          : paid
            ? keyId(paid.hash)
            : freeKey
              ? "free-key"
              : "anonymous",
      ],
      blobs: [tier, path.slice(0, 96), request.method],
      doubles: [status, 1],
    });

  // Watch lists (watch.ts): answered here; dark unless WATCH_LISTS_ENABLED is "true".
  if (watchEnabled(env) && WATCH_PATHS.has(path)) {
    const res = await watchRestRoute(
      request,
      env,
      path,
      watchCaller(paid),
      kind,
      { now },
    );
    meterUsage(res.status);
    return withHeaders(res, { ...corsHeaders(), ...headers });
  }

  // REST routes of the model-backed tools, answered here (never by the inner handler).
  if (MODEL_PATHS.has(path)) {
    const res = await modelRestRoute(
      request,
      env,
      path,
      modelCaller,
      opts.model,
    );
    meterUsage(res.status);
    return withHeaders(res, { ...corsHeaders(), ...headers });
  }

  let res: Response;
  if (onlyAccount) res = new Response(null, { status: 202 });
  else if (deniedError) {
    res = await mcpWithDenials(mcpBody, hit.granted, denial, forward);
  } else res = await forward(mcpText ?? restText);
  // Reports and the model-backed tools are answered here, so their operations are added here.
  if (
    request.method === "GET" &&
    res.status === 200 &&
    (path === "/openapi.json" ||
      (path === "/openapi-3.0.json" &&
        url.searchParams.get("operations") === "all"))
  )
    res = await withHostedOperations(
      res,
      path === "/openapi.json"
        ? "3.1"
        : url.searchParams.get("profile") === "bedrock"
          ? "bedrock"
          : "3.0",
      modelEnabled(env),
    );
  else if (
    request.method === "GET" &&
    res.status === 200 &&
    path === "/openapi-3.0.json" &&
    url.searchParams.get("profile") !== "bedrock"
  ) {
    try {
      const doc = (await res.clone().json()) as {
        info?: Record<string, unknown>;
      };
      if (doc.info) {
        const curDesc =
          typeof doc.info.description === "string" ? doc.info.description : "";
        if (!curDesc.includes("180 days")) {
          doc.info.description =
            `${curDesc} Versioning & Deprecation Policy: versioned via /v1/ paths and X-API-Version (2026-12-01); deprecated operations emit Deprecation and RFC 8594 Sunset headers at least 180 days before retirement (https://factlot.com/developers/#versioning).`.trim();
        }
        doc.info["x-deprecation-policy"] = {
          header_versioning: "X-API-Version",
          current_version: "2026-12-01",
          sunset_notice_days: 180,
          headers: ["Deprecation", "Sunset", "Link"],
          policy_url: "https://factlot.com/developers/#versioning",
        };
        const h = new Headers(res.headers);
        h.delete("content-length");
        res = new Response(JSON.stringify(doc), {
          status: res.status,
          headers: h,
        });
      }
    } catch {
      // leave res as-is
    }
  }
  meterUsage(res.status);
  // Return a Markdown 404 body when an agent explicitly negotiates Accept: text/markdown on an unknown non-API path.
  if (
    res.status === 404 &&
    !path.startsWith("/v1/") &&
    !path.startsWith("/mcp") &&
    prefersMarkdown(request)
  ) {
    return markdownNotFoundResponse(apiBase, request.method, path, {
      ...corsHeaders(),
      ...headers,
    });
  }
  // An unknown path under /v1/ that is a near miss of a real route names the right one.
  if (res.status === 404 && path.startsWith("/v1/"))
    res = await withRouteHint(res, path, apiBase, {
      reports: reportsEnabled(env),
      model: modelEnabled(env),
    });

  // Only answers that find something are charged: a lookup that was refused as invalid, missed
  // outside the loaded coverage, could not be answered (RegistryUnavailable) or, within the hourly
  // guard, found nothing (a batch item or subject included) is given back, and an answer that
  // found nothing says whether it counted.
  if (hit.quota && hit.granted > 0) {
    const counted =
      path === "/mcp"
        ? await mcpCharges(res, mcpBody, hit.granted)
        : await restCharge(
            res,
            REGISTRY_TOOLS.get(path) ?? "",
            restText,
            hit.granted,
          );
    const guard =
      counted.empty.length > 0
        ? await emptyGuard(counted.empty.length)
        : undefined;
    const given = guard?.granted ?? 0;
    const marks = new Map<string, Record<string, unknown>>();
    const outcome = new Map<Answered, string>();
    for (const m of counted.missed) outcome.set(m, "not_loaded");
    counted.empty.forEach((m, i) => {
      if (i < given) outcome.set(m, "free");
      else {
        outcome.set(m, "charged");
        counted.charged.push(m);
        marks.set(m.key, {
          counted: true,
          counted_note: guard?.note ?? NOT_GIVEN_BACK,
        });
      }
    });
    // Give back first, then say so: an answer says counted: false only when its lookup was given
    // back. Answers that found nothing take the returned lookups before errors and unanswered calls.
    const toGive = counted.free + given;
    const returned =
      toGive > 0 ? await giveBack(toGive, hit.quota.resets_at) : 0;
    let left = returned;
    for (const [m, o] of outcome) {
      if (o === "charged") continue;
      if (left > 0) {
        left--;
        marks.set(m.key, { counted: false });
      } else {
        outcome.set(m, "charged");
        counted.charged.push(m);
        marks.set(m.key, { counted: true, counted_note: NOT_GIVEN_BACK });
      }
    }
    for (const [m, o] of outcome)
      countEvent(env, "lookup_empty", [m.tool, o, kind]);
    if (returned > 0)
      headers["x-factlot-registry-quota-remaining"] = String(
        Math.min(hit.quota.limit, hit.quota.remaining + returned),
      );
    res =
      marks.size > 0
        ? await markAnswers(counted.res, path === "/mcp", marks)
        : counted.res;
    for (const c of counted.charged)
      countEvent(env, "lookup", [
        c.tool,
        regionDim(regionOf(c.tool, c.args)),
        kind,
      ]);
    // The subscription's daily usage (by tool and region) for /account and account_usage.
    if (paid && counted.charged.length > 0)
      deferWith(opts)(
        env.METER.record(
          meterSubject(paid.record, paid.hash),
          counted.charged.map((c) => ({
            tool: c.tool,
            region: regionOf(c.tool, c.args),
          })),
        ),
      );
    // With lifecycle emails on, a free key's lookups are tallied like a plan's (by tool and
    // region, no address or parcel) so the optional summary notes can state them.
    if (freeKey && lifecycleEnabled(env) && counted.charged.length > 0)
      deferWith(opts)(
        env.METER.record(
          freeKey.subject,
          counted.charged.map((c) => ({
            tool: c.tool,
            region: regionOf(c.tool, c.args),
          })),
        ),
      );
  }
  // Paid gating: a free caller sees the current roll year's values only, and the first parcels
  // of an owner's portfolio.
  if (gating && !paid && res.status === 200) {
    if (path === "/mcp") res = await limitMcpResponse(res, mcpBody);
    else if (
      path === "/v1/registry/get" ||
      path === "/v1/registry/tx_equity_candidates" ||
      path === "/v1/registry/owned_by"
    )
      res = await limitRestResponse(res, REGISTRY_TOOLS.get(path));
    await countHistoryWithheld(
      env,
      res,
      path === "/mcp" ? "mcp" : "rest",
      kind,
    );
    if (freeKey)
      await onFreeKeyAnswer(
        env,
        freeKey,
        res,
        path === "/mcp" ? "mcp" : "rest",
        path === "/mcp" ? mcpBody : restText,
        deferWith(opts),
        now(),
      );
  }
  if (accountCalls.length > 0 || reportCalls.length > 0 || listIds.length > 0) {
    let modelCalls = 0;
    let watchReads = 0;
    res = await withAccountTools(
      res,
      [
        ...(await Promise.all(
          accountCalls.map((m) =>
            refusedBatch(m)
              ? refusedBatchAnswer(m, noteRefusal)
              : isOverCap(m)
                ? fanoutRefusalAnswer(m)
                : isWatchCall(env, m)
                  ? answerWatchCall(
                      env,
                      watchCaller(paid),
                      kind,
                      m,
                      { now },
                      readsRegistry(m) &&
                        ++watchReads > MAX_WATCH_READ_CALLS_PER_REQUEST,
                    )
                  : isModelCall(m)
                    ? answerModelCall(
                        env,
                        modelCaller,
                        m,
                        opts.model,
                        ++modelCalls > MAX_MODEL_CALLS_PER_REQUEST,
                      )
                    : metered(
                        answerAccountCall(env, paid!.hash, paid!.record, m),
                      ),
          ),
        )),
        ...(await Promise.all(
          reportCalls.map((m) =>
            answerReportCall(env, reportCaller, m, reportOpts),
          ),
        )),
      ],
      listIds,
      mcpBatch,
      [
        ...(paid ? ACCOUNT_TOOLS : []),
        ...(reportsEnabled(env) ? [REPORT_TOOL] : []),
        ...modelToolsFor(env, modelCaller),
        ...watchToolsFor(env, watchCaller(paid)),
      ],
      url.searchParams.get("pack"),
    );
  }
  // Browsers read only the headers listed here: add this layer's to the inner handler's list.
  const expose = new Set(
    [
      res.headers.get("access-control-expose-headers") ?? "",
      corsHeaders()["access-control-expose-headers"]!,
    ]
      .join(",")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
  return withHeaders(res, {
    ...headers,
    "access-control-expose-headers": [...expose].join(", "),
  });
}

/**
 * Run an MCP request of which only the metered registry calls that `granted` covers fit the quota:
 * the rest are answered here as tool errors (isError, the same error object REST returns), the
 * remaining messages go to the inner handler, and the answers are merged.
 */
async function mcpWithDenials(
  body: unknown,
  granted: number,
  error: (needed: number, left: number) => ReturnType<typeof quotaError>,
  forward: (body?: string) => Promise<Response>,
): Promise<Response> {
  const batch = Array.isArray(body);
  const items: unknown[] = batch ? body : [body];
  const kept: unknown[] = [];
  const denied: { id: string | number }[] = [];
  const admitted = admittedCalls(items, granted);
  let left = granted;
  for (const n of admitted.values()) left -= n;
  for (const item of items) {
    if (!isMeteredCall(item) || admitted.has(item)) kept.push(item);
    else denied.push(item);
  }
  const answers = denied.map((m) => ({
    jsonrpc: "2.0",
    id: m.id,
    result: {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(error(callReserves(m), left), null, 2),
        },
      ],
    },
  }));
  const answer = (body: unknown) => withHeaders(json(200, body), corsHeaders());
  if (kept.length === 0) return answer(batch ? answers : answers[0]);
  const res = await forward(JSON.stringify(batch ? kept : kept[0]));
  if (res.status === 202) return answer(answers);
  if (
    res.status !== 200 ||
    !(res.headers.get("content-type") ?? "").includes("application/json")
  )
    return res;
  const inner = (await res.json()) as unknown;
  return answer([...(Array.isArray(inner) ? inner : [inner]), ...answers]);
}

/**
 * Whether a registry tool's answer is inside loaded coverage. Free: a miss whose `coverage` says
 * the county, state, entity registry or ID system asked about is not loaded. Everything else is
 * charged unless it found nothing (`foundNothing`, free within the hourly guard).
 */
export function isChargedAnswer(answer: unknown): boolean {
  if (typeof answer !== "object" || answer === null) return true;
  const { coverage, results } = answer as {
    coverage?: Record<string, unknown> | null;
    results?: unknown;
  };
  if (typeof coverage !== "object" || coverage === null) return true;
  if (
    coverage.county_loaded === false ||
    coverage.system_loaded === false ||
    coverage.loaded === false
  )
    return false;
  if (
    coverage.state_loaded === false &&
    (!Array.isArray(results) || results.length === 0)
  )
    return false;
  return true;
}

/** How a registry tool's answer says it found nothing, by tool (other tools always find something). */
const FOUND_NOTHING: ReadonlyMap<
  string,
  (a: Record<string, unknown>) => boolean
> = new Map([
  ["registry_search_address", noResults],
  ["registry_search_entities", noResults],
  ["registry_owned_by", noResults],
  ["registry_resolve_parcel", (a) => a.urn === null],
  ["registry_resolve_external", (a) => a.urn === null],
]);

function noResults(a: Record<string, unknown>): boolean {
  return Array.isArray(a.results) && a.results.length === 0;
}

/**
 * Whether a registry answer found nothing: an empty `results` list (registry_search_address,
 * registry_search_entities, registry_owned_by) or `urn: null` (registry_resolve_parcel,
 * registry_resolve_external). A NotFound of registry_get or registry_tx_equity_candidates is
 * judged on its error (notFoundInside).
 */
export function foundNothing(tool: string, answer: unknown): boolean {
  const test = FOUND_NOTHING.get(tool);
  return (
    test !== undefined &&
    typeof answer === "object" &&
    answer !== null &&
    !Array.isArray(answer) &&
    test(answer as Record<string, unknown>)
  );
}

/**
 * Single tools whose NotFound (a tool error, REST 404) is an answer that found nothing when its
 * `coverage` says the county, entity registry or ID system is loaded (county_loaded, loaded or
 * system_loaded true): a URN or parcel the registry does not hold where it holds the county. Any
 * other NotFound stays a free miss.
 */
const NOT_FOUND_EMPTY: ReadonlySet<string> = new Set([
  "registry_get",
  "registry_tx_equity_candidates",
]);

function notFoundInside(tool: string, error: unknown): boolean {
  if (!NOT_FOUND_EMPTY.has(tool)) return false;
  const e = error as { error?: unknown; coverage?: unknown } | null;
  if (e?.error !== "NotFound" || typeof e.coverage !== "object" || !e.coverage)
    return false;
  const c = e.coverage as Record<string, unknown>;
  // A positive flag only: a miss for a record kind the registry never holds (a document URN, a
  // malformed building URN) carries a message and no flag, and stays a free miss.
  return (
    (c.county_loaded === true ||
      c.loaded === true ||
      c.system_loaded === true) &&
    isChargedAnswer({ results: [], coverage: c })
  );
}

/** The note on an answer that found nothing whose lookup could not be given back. */
const NOT_GIVEN_BACK =
  "This answer found nothing, but its lookup could not be given back (the quota window ended or the meter was unavailable), so it counts as a registry lookup.";

interface Charges extends Classified {
  res: Response;
  /** Lookups to give back (not counting `empty`, which the hourly guard decides). */
  free: number;
}

/** Classify one registry answer (a batch entry by entry) into `c`, under the key `key`. */
function classify(
  c: Classified,
  tool: string,
  args: unknown,
  key: string,
  answer: unknown,
): void {
  if (BATCH_REGISTRY_TOOLS.has(tool)) {
    const b = batchClassify(tool, args, answer, key);
    c.charged.push(...b.charged);
    c.empty.push(...b.empty);
    c.missed.push(...b.missed);
  } else if (!isChargedAnswer(answer)) {
    if (FOUND_NOTHING.has(tool)) c.missed.push({ tool, args, key });
  } else if (foundNothing(tool, answer)) c.empty.push({ tool, args, key });
  else c.charged.push({ tool, args });
}

/** `fields` merged into one answer object, and `<key>#<index>` marks into its `results` entries. */
function markObject(
  value: unknown,
  key: string,
  marks: ReadonlyMap<string, Record<string, unknown>>,
): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return value;
  let out = value as Record<string, unknown>;
  const own = marks.get(key);
  if (own) out = { ...out, ...own };
  if (Array.isArray(out.results)) {
    const results = out.results as unknown[];
    if (results.some((_, k) => marks.has(`${key}#${k}`)))
      out = {
        ...out,
        results: results.map((r, k) => {
          const f = marks.get(`${key}#${k}`);
          return f && typeof r === "object" && r !== null
            ? { ...(r as object), ...f }
            : r;
        }),
      };
  }
  return out;
}

/** `marks` applied to a JSON text, keeping its indentation. */
function markText(
  text: string,
  key: string,
  marks: ReadonlyMap<string, Record<string, unknown>>,
): string {
  const value = JSON.parse(text) as unknown;
  const out = markObject(value, key, marks);
  return out === value
    ? text
    : JSON.stringify(out, null, /^\{\s*\n/.test(text) ? 2 : undefined);
}

/** The MCP key of a call's answer (ids 1 and "1" differ). */
const mcpKey = (id: unknown) => `${typeof id}:${String(id)}`;

/**
 * The answers named in `marks` with its fields added (`counted`, and `counted_note` when an
 * answer that found nothing was counted): the REST body, or each MCP call's result (its text
 * item and structuredContent), a batch's entries included. Anything that cannot be read is left
 * as it is.
 */
async function markAnswers(
  res: Response,
  mcp: boolean,
  marks: ReadonlyMap<string, Record<string, unknown>>,
): Promise<Response> {
  const text = await res.text();
  const rebuilt = (body: string) => {
    const out = new Response(body, res);
    out.headers.delete("content-length");
    return out;
  };
  try {
    if (!mcp) return rebuilt(markText(text, "r", marks));
    const parsed = JSON.parse(text) as unknown;
    for (const m of Array.isArray(parsed) ? parsed : [parsed]) {
      const msg = m as {
        id?: unknown;
        result?: {
          content?: { type?: unknown; text?: unknown }[];
          structuredContent?: unknown;
        };
      } | null;
      if (!msg?.result || msg.id === undefined) continue;
      const key = mcpKey(msg.id);
      const item = msg.result.content?.[0];
      if (item && typeof item.text === "string")
        item.text = markText(item.text, key, marks);
      if (msg.result.structuredContent !== undefined)
        msg.result.structuredContent = markObject(
          msg.result.structuredContent,
          key,
          marks,
        );
    }
    return rebuilt(JSON.stringify(parsed));
  } catch {
    return rebuilt(text);
  }
}

/** The JSON-RPC answer to a refused registry call, a batch tool or a dated registry_get (a tool error, like the model-backed tools'). */
function refusedBatchAnswer(
  m: AccountCall,
  note: (tool: unknown, args: unknown) => void,
): unknown {
  note(m.params.name, m.params.arguments);
  const a = planRequired(m.params.name, m.params.arguments);
  return {
    jsonrpc: "2.0",
    id: m.id,
    result: {
      content: [{ type: "text", text: JSON.stringify(a.body, null, 2) }],
      structuredContent: a.body,
      isError: true,
    },
  };
}

function parseArgs(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? "{}");
  } catch {
    return {};
  }
}

/**
 * A REST registry answer: charged only for a 200 with a real answer (a batch: one per answered
 * subject), and `granted` minus what is charged is given back. Returns a readable copy.
 */
async function restCharge(
  res: Response,
  tool: string,
  body: string | undefined,
  granted: number,
): Promise<Charges> {
  const args = parseArgs(body);
  const outcome = (res: Response, c: Classified = NONE()): Charges => {
    // Never more than was granted, charged and found-nothing together.
    const charged = c.charged.slice(0, granted);
    const empty = c.empty.slice(0, granted - charged.length);
    return {
      res,
      charged,
      empty,
      missed: c.missed,
      free: Math.max(0, granted - charged.length - empty.length),
    };
  };
  if (res.status === 404 && NOT_FOUND_EMPTY.has(tool)) {
    const text = await res.text();
    const copy = new Response(text, res);
    const c = NONE();
    if (notFoundInside(tool, parseArgs(text)))
      c.empty.push({ tool, args, key: "r" });
    return outcome(copy, c);
  }
  if (res.status !== 200) return outcome(res);
  const text = await res.text();
  const copy = new Response(text, res);
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    // Not JSON: an answer all the same.
    return outcome(copy, {
      ...NONE(),
      charged: Array(granted).fill({ tool, args }),
    });
  }
  const c = NONE();
  classify(c, tool, args, "r", answer);
  return outcome(copy, c);
}

/**
 * Which of the metered registry calls of an MCP request that `granted` covers were real answers:
 * not a JSON-RPC error (invalid params), a tool error (isError: bad input, malformed URN,
 * RegistryUnavailable), a coverage miss, or no answer at all; a batch call counts its answered
 * subjects. Everything else of `granted` is given back. Reads the answer, so it returns a fresh
 * copy of the response.
 */
async function mcpCharges(
  res: Response,
  body: unknown,
  granted: number,
): Promise<Charges> {
  const admitted = admittedCalls(Array.isArray(body) ? body : [body], granted);
  const calls = [...admitted.keys()] as {
    id: string | number;
    params: { name: string; arguments?: unknown };
  }[];
  // Every reserved lookup of every admitted call, as charged when the answer cannot be read.
  const all = calls.flatMap((m) => {
    const tool = m.params.name;
    const args = m.params.arguments;
    const subjects = batchSubjects(tool, args);
    return subjects
      ? batchCharges(tool, args, {
          results: subjects.map((s) => ({ id: (s as { id?: unknown })?.id })),
        })
      : [{ tool, args }];
  });
  // What was read from the answers; `outcome(res, charged)` when they could not be read.
  const c = NONE();
  const outcome = (res: Response, charged?: Charges["charged"]): Charges => {
    const read = charged ? { ...NONE(), charged } : c;
    const kept = read.charged.slice(0, granted);
    const empty = read.empty.slice(0, granted - kept.length);
    return {
      res,
      charged: kept,
      empty,
      missed: read.missed,
      free: Math.max(0, granted - kept.length - empty.length),
    };
  };
  if (
    res.status !== 200 ||
    !(res.headers.get("content-type") ?? "").includes("application/json")
  )
    return outcome(res, res.status >= 400 ? [] : all);
  const text = await res.text();
  const copy = new Response(text, res);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return outcome(copy, all);
  }
  const answers = new Map<unknown, unknown>();
  for (const m of Array.isArray(parsed) ? parsed : [parsed]) {
    const id = (m as { id?: unknown } | null)?.id;
    if (id !== undefined) answers.set(id, m);
  }
  const charged = c.charged;
  for (const call of calls) {
    const m = answers.get(call.id) as
      | {
          error?: unknown;
          result?: { isError?: boolean; content?: { text?: unknown }[] };
        }
      | undefined;
    if (!m || m.error !== undefined || !m.result) continue;
    if (m.result.isError === true) {
      // A NotFound of registry_get or registry_tx_equity_candidates inside loaded coverage found
      // nothing; any other tool error is free.
      let error: unknown;
      try {
        error = JSON.parse(String(m.result.content?.[0]?.text));
      } catch {
        error = undefined;
      }
      if (notFoundInside(call.params.name, error))
        c.empty.push({
          tool: call.params.name,
          args: call.params.arguments,
          key: mcpKey(call.id),
        });
      continue;
    }
    const tool = call.params.name;
    const args = call.params.arguments;
    let answer: unknown;
    try {
      answer = JSON.parse(String(m.result.content?.[0]?.text));
    } catch {
      // Not JSON: an answer all the same.
      charged.push({ tool, args });
      continue;
    }
    classify(c, tool, args, mcpKey(call.id), answer);
  }
  return outcome(copy);
}

type AccountCall = {
  id: string | number;
  params: { name: string; arguments?: unknown };
};

function isAccountCall(item: unknown): item is AccountCall {
  if (typeof item !== "object" || item === null) return false;
  const { id, method, params } = item as {
    id?: unknown;
    method?: unknown;
    params?: { name?: unknown } | null;
  };
  return (
    method === "tools/call" &&
    (typeof id === "string" || typeof id === "number") &&
    typeof params?.name === "string" &&
    ACCOUNT_TOOL_NAMES.has(params.name)
  );
}

const TOOL_INDEX_URI = "factlot://schemas/tools";

function isToolList(m: unknown): boolean {
  return (m as { method?: unknown } | null)?.method === "tools/list";
}

function isToolIndexRead(m: unknown): boolean {
  const { method, params } = (m ?? {}) as {
    method?: unknown;
    params?: { uri?: unknown } | null;
  };
  return method === "resources/read" && params?.uri === TOOL_INDEX_URI;
}

/**
 * The factlot://schemas/tools index lists what tools/list shows: add the hosted tools this
 * caller is listed, each with its input schema (no per-tool resource serves them).
 */
function withHostedIndexEntries(
  content: { uri?: unknown; text?: unknown } | undefined,
  listed: unknown[],
): void {
  if (content?.uri !== TOOL_INDEX_URI || typeof content.text !== "string")
    return;
  try {
    const index = JSON.parse(content.text) as { tools?: unknown[] };
    if (!Array.isArray(index.tools)) return;
    for (const t of listed as {
      name: string;
      title?: string;
      inputSchema?: unknown;
    }[])
      index.tools.push({
        name: t.name,
        title: t.title ?? t.name,
        rest_path: null,
        formula: null,
        requires: null,
        hosted_extra: true,
        input_schema: t.inputSchema ?? null,
      });
    content.text = JSON.stringify(index, null, 2);
  } catch {
    // Not the index's JSON: leave the answer as the inner server gave it.
  }
}

/**
 * Merge the hosted tools into an MCP answer: their calls' answers, and the definitions in
 * `listed` at the end of a tools/list result (the last page, when the list is paged).
 */
/**
 * Format listed MCP tools so tools/list stays comfortably under the Claude Connectors Directory
 * 250 KB payload cap while keeping 100% of every calculator, statutory rule, and comparable
 * tool's full description and full nested inputSchema intact (zero description truncation and
 * zero stripped nested properties). Non-calculator document/package/report tools summarize long
 * multi-paragraph descriptions at clean sentence boundaries without trailing ellipses.
 */
function firstSentences(s: string, limit: number): string {
  const clean = s.replace(/(?:…|\.\.\.)\s*$/, ".").trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit);
  for (const sep of [". ", "; "]) {
    const idx = cut.lastIndexOf(sep);
    if (idx >= 40) return `${cut.slice(0, idx).replace(/[,;:\s.…]+$/, "")}.`;
  }
  const firstDot = clean.indexOf(". ");
  if (firstDot > 0 && firstDot <= limit + 80) {
    return `${clean.slice(0, firstDot).replace(/[,;:\s.…]+$/, "")}.`;
  }
  const space = cut.lastIndexOf(" ");
  return `${(space > 30 ? cut.slice(0, space) : cut).replace(/[,;:\s.…]+$/, "")}.`;
}

function cleanFullMcpSchema(node: unknown): unknown {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(cleanFullMcpSchema);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === "$schema" || k === "propertyNames") continue;
    if (k === "additionalProperties" && v === false) continue;
    out[k] = cleanFullMcpSchema(v);
  }
  return out;
}

function compactMcpSchema(node: unknown, depth = 0, maxDepth = 2): unknown {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node))
    return node.map((x) => compactMcpSchema(x, depth, maxDepth));
  const rec = node as Record<string, unknown>;
  if (
    depth >= maxDepth &&
    (rec.properties || rec.oneOf || rec.anyOf || rec.allOf || rec.items)
  ) {
    const out: Record<string, unknown> = {};
    if (typeof rec.type === "string") out.type = rec.type;
    else if (rec.properties) out.type = "object";
    else if (rec.items) out.type = "array";
    else out.type = "object";
    if (typeof rec.description === "string") {
      out.description = firstSentences(rec.description, 90);
    }
    if (out.type === "array") {
      const itemType =
        rec.items &&
        typeof rec.items === "object" &&
        typeof (rec.items as Record<string, unknown>).type === "string"
          ? (rec.items as Record<string, unknown>).type
          : "object";
      out.items = { type: itemType };
    }
    return out;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (k === "$schema" || k === "propertyNames") continue;
    if (k === "additionalProperties" && v === false) continue;
    if (k === "description" && typeof v === "string") {
      out[k] = firstSentences(v, 95);
      continue;
    }
    if (k === "properties" && v && typeof v === "object") {
      out[k] = Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [
          pk,
          compactMcpSchema(pv, depth + 1, maxDepth),
        ]),
      );
    } else if (
      k === "items" ||
      k === "oneOf" ||
      k === "anyOf" ||
      k === "allOf" ||
      (k === "additionalProperties" && typeof v === "object")
    ) {
      out[k] = compactMcpSchema(v, depth + 1, maxDepth);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function isFullSchemaTool(name: string): boolean {
  return (
    name.startsWith("calc_") ||
    name.startsWith("rules_") ||
    name.startsWith("lease_comp_")
  );
}

function compactListedTool(tool: unknown, scoped = false): unknown {
  if (!tool || typeof tool !== "object") return tool;
  const t = tool as Record<string, unknown>;
  const name = typeof t.name === "string" ? t.name : "";
  if (scoped || isFullSchemaTool(name)) {
    return {
      ...t,
      ...(t.inputSchema !== undefined
        ? { inputSchema: cleanFullMcpSchema(t.inputSchema) }
        : {}),
    };
  }
  const desc =
    typeof t.description === "string"
      ? firstSentences(t.description, 220)
      : t.description;
  return {
    ...t,
    ...(desc !== undefined ? { description: desc } : {}),
    ...(t.inputSchema !== undefined
      ? { inputSchema: compactMcpSchema(t.inputSchema, 0, 2) }
      : {}),
  };
}

/** Scoped MCP tool packs (?pack=houston, ?pack=core, or ?pack=calculators) for clients with tool ceilings or deferred tool loading (claude.ai, Cursor 40-tool cap, Copilot Studio). */
const CALCULATORS_TOOL_SET: ReadonlySet<string> = new Set([
  "calc_rent_schedule",
  "calc_net_effective_rent",
  "calc_compare_proposals",
  "calc_multifamily_rent_roll",
  "calc_percentage_rent",
  "calc_cam_reconciliation",
  "calc_cam_reconciliation_batch",
  "calc_capex_recovery",
  "calc_debt_sizing",
  "calc_lease_remeasurement_asc842",
  "calc_prepayment_and_defeasance",
  "calc_walt",
  "calc_npv",
  "calc_irr",
  "calc_lease_vs_own",
  "calc_renew_vs_relocate",
  "calc_hotel_metrics",
  "calc_dcf_pro_forma",
  "calc_direct_cap",
  "calc_amortization_schedule",
  "calc_equity_waterfall",
  "calc_exchange_1031",
  "calc_critical_dates",
  "calc_reconcile_dcf",
  "calc_reconcile_cam",
  "calc_tx_unequal_appraisal",
  "rules_tx_property_tax_protest_deadline",
  "rules_tx_property_tax_protest_deadline_batch",
  "report_create",
]);

const MCP_TOOL_PACKS: Record<string, ReadonlySet<string>> = {
  calculators: CALCULATORS_TOOL_SET,
  calc: CALCULATORS_TOOL_SET,
  houston: new Set([
    "registry_search_address",
    "registry_resolve_parcel",
    "registry_get",
    "registry_resolve_external",
    "registry_tx_equity_candidates",
    "registry_coverage",
    "calc_tx_unequal_appraisal",
    "rules_tx_property_tax_protest_deadline",
    "report_create",
    "calc_net_effective_rent",
    "calc_cam_reconciliation",
    "calc_direct_cap",
    "calc_debt_sizing",
    "search",
    "fetch",
  ]),
  core: new Set([
    "registry_search_address",
    "registry_resolve_parcel",
    "registry_get",
    "registry_tx_equity_candidates",
    "registry_coverage",
    "calc_tx_unequal_appraisal",
    "rules_tx_property_tax_protest_deadline",
    "report_create",
    "calc_net_effective_rent",
    "calc_cam_reconciliation",
    "calc_direct_cap",
    "calc_debt_sizing",
    "calc_compare_proposals",
    "calc_dcf_pro_forma",
    "calc_irr",
    "calc_equity_waterfall",
    "calc_lease_remeasurement_asc842",
    "calc_walt",
    "search",
    "fetch",
  ]),
};

async function withAccountTools(
  res: Response,
  answers: unknown[],
  listIds: unknown[],
  batch: boolean,
  listed: unknown[],
  pack?: string | null,
): Promise<Response> {
  const answer = (body: unknown, compact = false) =>
    compact
      ? new Response(JSON.stringify(body), {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
            ...corsHeaders(),
          },
        })
      : withHeaders(json(200, body), corsHeaders());
  if (res.status === 202 && answers.length > 0)
    return answer(batch ? answers : answers[0]);
  if (
    res.status !== 200 ||
    !(res.headers.get("content-type") ?? "").includes("application/json")
  )
    return res;
  let parsed: unknown;
  try {
    parsed = await res.clone().json();
  } catch {
    return res;
  }
  const allowedPack = pack ? MCP_TOOL_PACKS[pack.toLowerCase()] : undefined;
  const inner = Array.isArray(parsed) ? parsed : [parsed];
  let compactedList = false;
  for (const m of inner as {
    id?: unknown;
    result?: {
      tools?: unknown[];
      nextCursor?: unknown;
      contents?: { uri?: unknown; text?: unknown }[];
    };
  }[]) {
    if (!listIds.includes(m?.id)) continue;
    if (Array.isArray(m.result?.tools) && !m.result.nextCursor) {
      compactedList = true;
      m.result.tools.push(...listed);
      const filtered = allowedPack
        ? m.result.tools.filter(
            (t) =>
              t &&
              typeof t === "object" &&
              typeof (t as { name?: unknown }).name === "string" &&
              allowedPack.has((t as { name: string }).name),
          )
        : m.result.tools;
      m.result.tools = filtered.map((t) =>
        compactListedTool(t, Boolean(allowedPack)),
      );
    } else withHostedIndexEntries(m.result?.contents?.[0], listed);
  }
  const all = [...inner, ...answers];
  return answer(batch ? all : all[0], compactedList);
}

/** /v1/account, /v1/account/usage and the key-management endpoints, for a live key. */
async function accountApi(
  request: Request,
  env: Env,
  path: string,
  paid: PaidCaller,
  opts: HandleOptions,
): Promise<Response> {
  const { hash, record } = paid;
  const now = opts.now ?? Date.now;
  const site = siteUrl(env);
  const wrongMethod = (allow: string) =>
    apiError(
      405,
      "MethodNotAllowed",
      `use ${allow} for ${path}`,
      `${allow} ${path}`,
      {},
      { allow },
    );
  // A guest key (keys.ts) reads its own plan and usage; everything that manages the
  // subscription belongs to the subscription's own keys.
  if (record.guest && path !== "/v1/account" && path !== "/v1/account/usage")
    return apiError(
      403,
      "GuestKey",
      `This is a guest key: it calls every tool on its own allowance, and cannot open billing or change keys or connected apps. Its plan and usage: GET /v1/account. Questions: ${CONTACT}.`,
      "GET /v1/account",
    );
  if (path === "/v1/account") {
    if (request.method !== "GET" && request.method !== "POST")
      return wrongMethod("GET");
    const [summary, connections] = await Promise.all([
      metered(accountSummary(env, hash, record)),
      record.guest ? undefined : listConnections(env, record.subscription),
    ]);
    return json(200, record.guest ? summary : { ...summary, connections });
  }
  // DELETE /v1/account/connections/{id}: disconnect an app signed in with OAuth.
  if (path.startsWith("/v1/account/connections/")) {
    if (request.method !== "DELETE") return wrongMethod("DELETE");
    const id = path.slice("/v1/account/connections/".length);
    if (!(await disconnect(env, record.subscription, id)))
      return apiError(
        404,
        "NotFound",
        "no connected app with that id on this subscription (ids are in GET /v1/account, connections)",
        "GET /v1/account",
      );
    return json(200, {
      disconnected: id,
      note: "The app's access ends at once (allow up to a minute everywhere); it can connect again by signing in.",
    });
  }
  if (path === "/v1/account/usage") {
    if (request.method !== "GET") return wrongMethod("GET");
    const days = Number(new URL(request.url).searchParams.get("days") ?? "30");
    return json(
      200,
      await metered(
        accountUsage(
          env,
          hash,
          record,
          Number.isInteger(days) ? Math.min(90, Math.max(1, days)) : 30,
        ),
      ),
    );
  }
  if (path === "/v1/billing/portal") {
    if (request.method !== "POST") return wrongMethod("POST");
    const d = billingDeps(env, opts.fetchImpl, now);
    if (!d)
      return apiError(
        503,
        "BillingNotOpen",
        `Billing is not configured. Email ${CONTACT}.`,
        `mailto:${CONTACT}`,
      );
    try {
      return json(200, { url: await portalUrl(d, record) });
    } catch (err) {
      logStripeError("portal session", err);
      return apiError(
        502,
        "BillingFailed",
        `Stripe did not answer. Try again in a minute, or email ${CONTACT}.`,
        "POST /v1/billing/portal again in a minute",
      );
    }
  }
  // Changing keys needs an active subscription.
  if (!paid.active) return inactive(path, record, site);
  const deps = { env, now };
  if (path === "/v1/billing/rotate") {
    if (request.method !== "POST") return wrongMethod("POST");
    const key = await rotateKey(deps, hash, record);
    return json(200, {
      key,
      id: keyId(await hashKey(key)),
      note: "Your previous key no longer works (allow up to a minute everywhere). This key is shown once.",
    });
  }
  if (path === "/v1/billing/keys") {
    if (request.method !== "POST") return wrongMethod("POST");
    const minted = await mintKey(deps, record);
    if (!minted.ok)
      return apiError(
        409,
        "KeyLimitReached",
        `${PLANS[record.plan].name} includes ${minted.limit} key${minted.limit === 1 ? "" : "s"}. Revoke one (DELETE /v1/billing/keys/{id}), replace this one (POST /v1/billing/rotate), or switch plans at ${site}/account.`,
        "POST /v1/billing/rotate",
        { limit: minted.limit },
      );
    return json(201, {
      key: minted.key,
      id: minted.id,
      note: "This key is shown once. It can take up to a minute to activate everywhere. Keys share the subscription's registry lookups.",
    });
  }
  // DELETE /v1/billing/keys/{id}
  if (request.method !== "DELETE") return wrongMethod("DELETE");
  const id = path.slice("/v1/billing/keys/".length);
  const outcome = /^[0-9a-f]{16}$/.test(id)
    ? await revokeKey(deps, record, id)
    : "not_found";
  if (outcome === "not_found")
    return apiError(
      404,
      "NotFound",
      "no live key with that id on this subscription (ids are in GET /v1/account)",
      "GET /v1/account",
    );
  if (outcome === "last_key")
    return apiError(
      409,
      "LastKey",
      "this is the subscription's only key; replace it with POST /v1/billing/rotate, or cancel the subscription in the billing portal",
      "POST /v1/billing/rotate",
    );
  return json(200, { revoked: id });
}

/**
 * /account, the customer's page: a form for the key (POSTed, never in the URL), then plan,
 * usage, keys and buttons that POST back here to open the billing portal or change keys.
 */
async function accountRoute(
  request: Request,
  env: Env,
  url: URL,
  api: Fetcher,
  opts: HandleOptions,
): Promise<Response> {
  const now = opts.now ?? Date.now;
  const formPage = (status?: number, notice?: string) =>
    accountFormPage(status, notice, recoveryState(env), freeKeyEnabled(env), {
      lifecycle: lifecycleEnabled(env),
    });
  if (request.method === "GET" || request.method === "HEAD") return formPage();
  if (request.method !== "POST")
    return apiError(
      405,
      "MethodNotAllowed",
      "use GET or POST",
      "GET this page in a browser",
      {},
      { allow: "GET, POST" },
    );
  // A form on another site (including sandboxed Origin: null) cannot drive this page.
  if (isCrossOriginFormPost(request, url))
    return formPage(403, "This form only works on its own page.");
  const address = await addressSubject(
    clientAddress(request),
    now(),
    env.IP_HASH_SALT,
  );
  if (
    !(await metered(env.RL_ANON.limit({ key: `account:${address}` }))).success
  )
    return formPage(429, "Too many tries from this address. Wait a minute.");
  const failKey = `authfail:${address}`;
  if (!(await metered(env.RL_ANON.peek({ key: failKey }))).success)
    return formPage(429, "Too many keys that did not match. Wait a minute.");
  const text = await readBody(request, 16 * 1024);
  if (text === undefined) return formPage(413, "The form is too large.");
  const form = new URLSearchParams(text);
  const key = (form.get("key") ?? "").trim();
  const action = form.get("action") ?? "view";
  const paid = await resolveKey(env, key, opts);
  if (!paid) {
    await metered(env.RL_ANON.limit({ key: failKey }));
    return formPage(
      401,
      `That key was not found. Check it and try again, or email ${CONTACT} from the address you paid with.`,
    );
  }
  const { hash, record } = paid;
  if (record.guest)
    return formPage(
      403,
      `This is a guest key: it calls every tool on its own allowance and has no account page. Its plan and usage: GET ${(env.API_URL ?? "https://api.factlot.com").replace(/\/$/, "")}/v1/account with the key. Questions: ${CONTACT}.`,
    );
  const show = async (
    k: string,
    h: string,
    r: KeyRecord,
    o: Parameters<typeof accountPage>[2] = {},
  ) => {
    const apiBase = (env.API_URL ?? "https://api.factlot.com").replace(
      /\/$/,
      "",
    );
    const [summary, receipts, usage, regions, connections] = await Promise.all([
      metered(accountSummary(env, h, r)),
      receiptEmail(billingDeps(env, opts.fetchImpl, now), r.customer),
      env.METER.usage(meterSubject(r, h), 30).catch(() => undefined),
      hostedRegions(api, apiBase, now()),
      listConnections(env, r.subscription).catch(() => undefined),
    ]);
    return accountPage(summary, k, {
      receipts,
      usage,
      regions,
      connections,
      api: apiBase,
      lifecycle: lifecycleEnabled(env),
      watch: await watchAccountSection(
        env,
        k,
        deriveStatus(r) === "active"
          ? watchCaller({ hash: h, record: r })
          : undefined,
        { now },
      ),
      ...o,
    });
  };

  if (action === "portal") {
    const d = billingDeps(env, opts.fetchImpl, now);
    if (!d)
      return show(key, hash, record, {
        status: 503,
        notice: `Billing is not configured. Email ${CONTACT}.`,
      });
    try {
      const portal = await portalUrl(d, record);
      return new Response(null, {
        status: 303,
        headers: { location: portal, "cache-control": "no-store" },
      });
    } catch (err) {
      logStripeError("portal session", err);
      return show(key, hash, record, {
        status: 502,
        notice: `Stripe did not answer. Try again in a minute, or email ${CONTACT}.`,
      });
    }
  }
  if (watchEnabled(env) && action.startsWith("watch_"))
    return show(key, hash, record, {
      notice: paid.active
        ? await watchAccountAction(
            env,
            watchCaller(paid),
            paid.record.plan,
            action,
            form,
            { now },
          )
        : "Watch lists can be changed only while the subscription is active.",
    });
  if (action === "disconnect") {
    const id = form.get("id") ?? "";
    const ok = await disconnect(env, record.subscription, id);
    return show(key, hash, record, {
      notice: ok
        ? "The app is disconnected (allow up to a minute everywhere). It can connect again by signing in."
        : "No connected app with that id.",
    });
  }
  if (action === "rotate" || action === "mint" || action === "revoke") {
    if (!paid.active)
      return show(key, hash, record, {
        status: 403,
        notice: "Keys can be changed only while the subscription is active.",
      });
    const deps = { env, now };
    if (action === "rotate") {
      const fresh = await rotateKey(deps, hash, record);
      const freshHash = await hashKey(fresh);
      const freshRecord = (await readKey(env.KEYS, freshHash)) ?? record;
      return show(fresh, freshHash, freshRecord, {
        newKey: fresh,
        notice: "Your previous key no longer works.",
      });
    }
    if (action === "mint") {
      const minted = await mintKey(deps, record);
      if (!minted.ok)
        return show(key, hash, record, {
          status: 409,
          notice: `Your plan includes ${minted.limit} key${minted.limit === 1 ? "" : "s"}.`,
        });
      return show(key, hash, record, { newKey: minted.key });
    }
    const id = form.get("id") ?? "";
    const outcome = await revokeKey(deps, record, id);
    if (outcome === "revoked" && id === keyId(hash))
      return formPage(200, "That key is revoked. Sign in with another key.");
    return show(key, hash, record, {
      notice:
        outcome === "revoked"
          ? `Key ${id} is revoked (allow up to a minute everywhere).`
          : outcome === "last_key"
            ? "The only key cannot be revoked; replace it instead."
            : "No key with that id.",
    });
  }
  return show(key, hash, record);
}

/** /account/recover and /account/recover/<token>: lost-key recovery by email (recovery.ts). */
async function recoverRoute(
  request: Request,
  env: Env,
  url: URL,
  path: string,
  opts: HandleOptions,
): Promise<Response> {
  const now = opts.now ?? Date.now;
  const token =
    path === "/account/recover"
      ? undefined
      : path.slice("/account/recover/".length);
  if (token === undefined && request.method !== "POST")
    return Response.redirect(`${url.origin}/account#recover`, 303);
  if (
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    request.method !== "POST"
  )
    return apiError(
      405,
      "MethodNotAllowed",
      "use GET or POST",
      "GET this page in a browser",
      {},
      { allow: "GET, POST" },
    );
  const ropts = { fetchImpl: opts.fetchImpl, now, defer: deferWith(opts) };
  if (request.method === "POST" && isCrossOriginFormPost(request, url))
    return accountFormPage(
      403,
      "This form only works on its own page.",
      recoveryState(env),
      freeKeyEnabled(env),
      { lifecycle: lifecycleEnabled(env) },
    );
  const address = await addressSubject(
    clientAddress(request),
    now(),
    env.IP_HASH_SALT,
  );
  if (
    !(await metered(env.RL_ANON.limit({ key: `recover:${address}` }))).success
  )
    return accountFormPage(
      429,
      "Too many tries from this address. Wait a minute.",
      recoveryState(env),
      freeKeyEnabled(env),
      { lifecycle: lifecycleEnabled(env) },
    );
  let body: string | undefined;
  if (request.method === "POST") {
    body = await readBody(request, 4 * 1024);
    if (body === undefined)
      return accountFormPage(
        413,
        "The form is too large.",
        recoveryState(env),
        freeKeyEnabled(env),
        { lifecycle: lifecycleEnabled(env) },
      );
  }
  if (token === undefined)
    return recoverRequestRoute(env, request, body ?? "", ropts);
  return recoverLinkRoute(env, request, token, body, ropts);
}

/**
 * /v1/keys/free, /account/free-key and /account/free-key/<token>: the free API key issued by
 * email (freekey.ts), and its deletion (/v1/keys/free/delete, DELETE /v1/keys/free,
 * /account/free-key-delete and /account/free-key-delete/<token>). Requests and redemptions count
 * against a per-address minute budget.
 */
async function freeKeyRoute(
  request: Request,
  env: Env,
  url: URL,
  path: string,
  opts: HandleOptions,
  address: string,
): Promise<Response> {
  const now = opts.now ?? Date.now;
  const isApi = path === "/v1/keys/free" || path === "/v1/keys/free/delete";
  // Deletion (freekey.ts): its own paths, and DELETE /v1/keys/free with the key as bearer.
  const del =
    path === "/v1/keys/free/delete" ||
    path.startsWith("/account/free-key-delete");
  const linkPrefix = del ? "/account/free-key-delete/" : "/account/free-key/";
  const token = path.startsWith(linkPrefix)
    ? path.slice(linkPrefix.length)
    : undefined;
  const cors = isApi ? corsHeaders() : undefined;
  const fopts = { now, defer: deferWith(opts), address, cors };
  const asJsonApi = (res: Response) => (cors ? withHeaders(res, cors) : res);
  const allowed =
    token !== undefined
      ? ["GET", "HEAD", "POST"]
      : path === "/v1/keys/free"
        ? ["POST", "DELETE"]
        : ["POST"];
  if (!allowed.includes(request.method)) {
    if (token === undefined && !isApi && request.method === "GET")
      return Response.redirect(`${url.origin}/account#free-key`, 303);
    return asJsonApi(
      apiError(
        405,
        "MethodNotAllowed",
        `use ${allowed.join(" or ")}`,
        "POST /v1/keys/free",
        {},
        { allow: allowed.join(", ") },
      ),
    );
  }
  const formPage = (status: number, notice: string) =>
    accountFormPage(status, notice, recoveryState(env), freeKeyEnabled(env), {
      lifecycle: lifecycleEnabled(env),
    });
  if (request.method === "POST" || request.method === "DELETE") {
    const jsonBody = (request.headers.get("content-type") ?? "").includes(
      "application/json",
    );
    // The site pages (/account/free-key*) check Origin for every body; only the JSON API
    // paths (/v1/keys/free*), meant for programs, skip it for JSON.
    if ((!jsonBody || !isApi) && isCrossOriginFormPost(request, url))
      return formPage(403, "This form only works on its own page.");
  }
  if (
    !(await metered(env.RL_ANON.limit({ key: `freekey:${address}` }))).success
  )
    return isApi
      ? rateLimited(path, ANONYMOUS_REQUESTS_PER_MINUTE, "anonymous")
      : formPage(429, "Too many tries from this address. Wait a minute.");
  if (request.method === "POST" || request.method === "DELETE") {
    if (request.method === "DELETE")
      return freeKeyDeleteWithKeyRoute(env, request, fopts);
    if (token === undefined) {
      const body = await readBody(request, 4 * 1024);
      if (body === undefined)
        return isApi
          ? errorResponse(path, 413, -32600, {
              error: "PayloadTooLarge",
              message: "request body over 4 KB",
            })
          : formPage(413, "The form is too large.");
      return del
        ? freeKeyDeleteRequestRoute(env, request, body, fopts)
        : freeKeyRequestRoute(env, request, body, fopts);
    }
  }
  return del
    ? freeKeyDeleteLinkRoute(env, request, token!, fopts)
    : freeKeyLinkRoute(env, request, token!, fopts);
}
