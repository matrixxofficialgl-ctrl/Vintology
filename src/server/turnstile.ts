import "server-only";

/**
 * Server-side Cloudflare Turnstile token verification.
 *
 * Call this in every server action that receives a cf-turnstile-response token.
 * Returns true when the token is valid, false otherwise.
 *
 * Environment variables:
 *   NEXT_PUBLIC_TURNSTILE_SITE_KEY — public site key used by the browser widget
 *   TURNSTILE_SECRET_KEY           — secret key, server-side only
 *
 * Fail-closed rule: in production (including AWS/Cloudflare staging, which run
 * with NODE_ENV=production) a missing or test secret rejects every attempt.
 * The always-pass test keys are accepted in local development only, so a
 * misconfigured deploy can never silently disable the security check.
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TEST_SECRET = "1x0000000000000000000000000000000AA";

function expectedHostname(): string | null {
  try {
    const host = new URL(process.env.APP_URL ?? "").hostname.toLowerCase();
    return host && host !== "localhost" && host !== "127.0.0.1" ? host : null;
  } catch {
    return null;
  }
}

export async function verifyTurnstile(token: string | null | undefined, ip?: string, expectedAction?: string): Promise<boolean> {
  const isProduction = process.env.NODE_ENV === "production";
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();

  if (!secret || secret === TEST_SECRET) {
    if (isProduction) {
      console.error("[turnstile] TURNSTILE_SECRET_KEY is missing or set to the test secret in production; rejecting.");
      return false;
    }
    return true; // local development only: the widget uses the always-pass test site key
  }

  if (!token) return false;

  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);

    const res = await fetch(VERIFY_URL, {
      method: "POST",
      body,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { success: boolean; hostname?: string; action?: string; "error-codes"?: string[] };
    if (!data.success) {
      console.warn("[turnstile] verification failed", data["error-codes"]);
      return false;
    }
    // A token minted for a different form (the widget sets `action`) must not
    // be replayed here, e.g. a login token spent on signup.
    if (expectedAction && data.action !== expectedAction) {
      console.warn("[turnstile] action mismatch", { expected: expectedAction, got: data.action });
      return false;
    }
    // A token minted for another site must not work here.
    const expected = expectedHostname();
    if (expected && data.hostname && data.hostname.toLowerCase() !== expected) {
      console.warn("[turnstile] hostname mismatch", { expected, got: data.hostname });
      return false;
    }
    return true;
  } catch (e) {
    console.error("[turnstile] verification error", e instanceof Error ? e.message : e);
    return !isProduction;
  }
}
