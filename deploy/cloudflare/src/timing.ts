/**
 * Constant-time byte and string comparison backed by Web Crypto `crypto.subtle.timingSafeEqual`
 * (Cloudflare Workers) with `node:crypto` `timingSafeEqual` fallback for plain Node test runs.
 *
 * Variable-length strings are hashed with SHA-256 into fixed 32-byte buffers first so neither
 * string contents nor secret lengths leak via JS control flow or JIT short-circuiting.
 */
import { timingSafeEqual as nodeTimingSafeEqual } from "node:crypto";

type SubtleWithTimingSafeEqual = typeof crypto.subtle & {
  timingSafeEqual?: (a: Uint8Array, b: Uint8Array) => boolean;
};

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const subtle = crypto.subtle as SubtleWithTimingSafeEqual;
  if (typeof subtle.timingSafeEqual === "function")
    return subtle.timingSafeEqual(a, b);
  return nodeTimingSafeEqual(a, b);
}

export async function timingSafeEqualStrings(
  a: string,
  b: string,
): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  return timingSafeEqualBytes(new Uint8Array(ha), new Uint8Array(hb));
}
