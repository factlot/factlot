/**
 * Minimal Stripe client over fetch (form-encoded REST), plus webhook signature verification.
 * No SDK: the Workers bundle stays small and every call is visible here.
 */
const API = "https://api.stripe.com/v1";
/**
 * Every call names its API version, so a dashboard upgrade cannot change the objects this code
 * reads. Webhook payloads follow the endpoint's own version (set when it is created).
 */
export const STRIPE_API_VERSION = "2026-07-29.dahlia";

export class StripeError extends Error {
  readonly status: number;
  /** Stripe's error `type` and `code` (fixed words, never caller input), when it sent them. */
  readonly type: string | undefined;
  readonly code: string | undefined;
  constructor(
    status: number,
    message: string,
    detail: { type?: string; code?: string } = {},
  ) {
    super(message);
    this.status = status;
    this.type = detail.type;
    this.code = detail.code;
  }
}

type Params = Record<string, string | number | boolean | undefined>;

export function formEncode(params: Params): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined) out.append(k, String(v));
  return out.toString();
}

export interface CallOptions {
  /** Abort the call after this long (default 10 s). */
  timeoutMs?: number;
}

export interface StripeClient {
  get(
    path: string,
    params?: Params,
    opts?: CallOptions,
  ): Promise<Record<string, unknown>>;
  post(
    path: string,
    params?: Params,
    opts?: CallOptions,
  ): Promise<Record<string, unknown>>;
}

export function stripeClient(
  secretKey: string,
  fetchImpl: typeof fetch = fetch,
): StripeClient {
  const call = async (
    method: "GET" | "POST",
    path: string,
    params: Params = {},
    opts: CallOptions = {},
  ) => {
    const query = method === "GET" ? formEncode(params) : "";
    const res = await fetchImpl(`${API}${path}${query ? `?${query}` : ""}`, {
      method,
      headers: {
        authorization: `Bearer ${secretKey}`,
        "content-type": "application/x-www-form-urlencoded",
        "stripe-version": STRIPE_API_VERSION,
      },
      body: method === "POST" ? formEncode(params) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
    });
    const body = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!res.ok) {
      const err = body.error as
        { message?: string; type?: string; code?: string } | undefined;
      // Stripe's message names the problem (bad price, portal not configured); it never echoes the key.
      throw new StripeError(
        res.status,
        err?.message ?? `Stripe ${res.status}`,
        {
          type: typeof err?.type === "string" ? err.type : undefined,
          code: typeof err?.code === "string" ? err.code : undefined,
        },
      );
    }
    return body;
  };
  return {
    get: (path, params, opts) => call("GET", path, params, opts),
    post: (path, params, opts) => call("POST", path, params, opts),
  };
}

import { timingSafeEqualStrings } from "./timing.ts";

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hmacSha256Hex(
  secret: string,
  payload: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)),
  );
}

/**
 * Verify a `Stripe-Signature` header (`t=<unix>,v1=<hex>[,v1=...]`) against the raw body.
 * Rejects timestamps more than `toleranceSeconds` from `nowSeconds` (replay protection).
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSeconds: number,
  toleranceSeconds = 300,
): Promise<boolean> {
  if (!header) return false;
  let t: number | undefined;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2);
    if (k?.trim() === "t") t = Number(v);
    else if (k?.trim() === "v1" && v) sigs.push(v.trim());
  }
  if (t === undefined || !Number.isFinite(t) || sigs.length === 0) return false;
  if (Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${payload}`);
  const results = await Promise.all(
    sigs.map((s) => timingSafeEqualStrings(s, expected)),
  );
  return results.some(Boolean);
}
