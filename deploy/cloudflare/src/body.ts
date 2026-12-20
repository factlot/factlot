/**
 * Streaming byte-capped request body reading and browser form-POST CSRF origin validation.
 *
 * `readBytesCapped` reads from `request.body.getReader()` chunk-by-chunk and aborts immediately
 * as soon as `total > maxBytes`, even when `Content-Length` is omitted or spoofed on chunked /
 * HTTP/2 streams.
 */

export async function readBytesCapped(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const rawLen = request.headers.get("content-length");
  if (rawLen !== null && rawLen.trim() !== "") {
    const declared = Number(rawLen);
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) {
      await request.body?.cancel().catch(() => {});
      return null;
    }
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0]!;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function readTextCapped(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  const bytes = await readBytesCapped(request, maxBytes);
  return bytes === null ? null : new TextDecoder().decode(bytes);
}

/**
 * Browser form-POST CSRF check.
 * - Rejects any `Origin` header that does not match `url.origin`, including `Origin: null`
 *   (sent by sandboxed iframes, `data:` URIs, and cross-site form redirects).
 * - Rejects browser cross-site requests carrying `Sec-Fetch-Site` values other than
 *   `same-origin` or `none` when `Origin` was stripped.
 * - Permits synthetic non-browser requests that carry neither `Origin` nor `Sec-Fetch-Site`.
 */
export function isCrossOriginFormPost(request: Request, url: URL): boolean {
  const origin = request.headers.get("origin");
  if (origin !== null) return origin !== url.origin;
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none")
    return true;
  return false;
}
