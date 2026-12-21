import "server-only";

/**
 * Server-side Cloudflare Turnstile token verification.
 *
 * Call this in every server action that receives a cf-turnstile-response token.
 * Returns true when the token is valid, false otherwise.
 *
 * Environment variables:
 *   TURNSTILE_SECRET_KEY  — from Cloudflare dashboard → Turnstile → your site → Secret key
 *                           Use "1x0000000000000000000000000000000AA" as the always-pass test secret.
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TEST_SECRET = "1x0000000000000000000000000000000AA";

export async function verifyTurnstile(token: string | null | undefined, ip?: string): Promise<boolean> {
  if (!token) return false;
  const secret = process.env.TURNSTILE_SECRET_KEY ?? TEST_SECRET;
  // Test secret always passes (dev / CI environments)
  if (secret === TEST_SECRET && token === "XXXX.DUMMY.TOKEN.XXXX") return true;

  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);

    const res = await fetch(VERIFY_URL, {
      method: "POST",
      body,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { success: boolean; "error-codes"?: string[] };
    if (!data.success) {
      console.warn("[turnstile] verification failed", data["error-codes"]);
    }
    return data.success === true;
  } catch (e) {
    console.error("[turnstile] verification error", e instanceof Error ? e.message : e);
    // Fail open in development (test key); fail closed in production
    return process.env.NODE_ENV !== "production";
  }
}