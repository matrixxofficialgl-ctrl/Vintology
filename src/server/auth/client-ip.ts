/**
 * Client IP for rate limiting and session records. Only headers the client
 * cannot forge are trusted:
 * - On Cloudflare: `cf-connecting-ip`, set by the edge. The first
 *   X-Forwarded-For entry is whatever the client sent, so it is never used.
 * - Self-hosted behind one proxy: the right-most X-Forwarded-For entry (the one
 *   our proxy appended), else `x-real-ip`.
 */
export function clientIpFrom(h: Pick<Headers, "get">, behindCloudflare: boolean): string | null {
  if (behindCloudflare) return h.get("cf-connecting-ip")?.trim() || null;
  const xff = h
    .get("x-forwarded-for")
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return xff?.at(-1) ?? (h.get("x-real-ip")?.trim() || null);
}
