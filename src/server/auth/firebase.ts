import "server-only";
import { AppError } from "@/server/errors";

/**
 * Google sign-in through Firebase Authentication.
 *
 * The browser signs in with Google in a Firebase popup and sends us the
 * resulting Firebase ID token once. We verify that token here (signature,
 * issuer, audience, expiry, Google provider, verified email) and then create
 * our own Vintology session as usual: Firebase never holds the session, and
 * nothing Firebase-side is trusted without this check.
 *
 * Config comes from four plain (non-secret) variables: FIREBASE_API_KEY,
 * FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, FIREBASE_APP_ID. Until all four
 * are set, Google sign-in stays switched off and the button is not shown.
 */

export type FirebaseWebConfig = { apiKey: string; authDomain: string; projectId: string; appId: string };

export function firebaseWebConfig(): FirebaseWebConfig | null {
  const apiKey = process.env.FIREBASE_API_KEY?.trim();
  const authDomain = process.env.FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const appId = process.env.FIREBASE_APP_ID?.trim();
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return { apiKey, authDomain, projectId, appId };
}

/** Google's public keys for Firebase ID tokens, as JWKs. */
export const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

const CLOCK_SKEW_S = 300;
/** A sign-in older than this is not accepted: the token must come from a fresh popup sign-in. */
const MAX_AUTH_AGE_S = 10 * 60;

export type GoogleIdentity = { googleId: string; email: string; name: string };

type Jwk = { kid?: string; kty?: string; n?: string; e?: string };
let keyCache: { keys: Map<string, CryptoKey>; expires: number } | null = null;

/** Tests only. */
export function resetFirebaseKeyCache() {
  keyCache = null;
}

const failed = () => new AppError("GOOGLE_SIGN_IN_FAILED", "Google sign-in failed. Please try again.", 401);

async function loadKeys(fetchImpl: typeof fetch, force: boolean) {
  if (!force && keyCache && keyCache.expires > Date.now()) return keyCache.keys;
  const res = await fetchImpl(FIREBASE_JWKS_URL, { signal: AbortSignal.timeout(5_000) }).catch(() => null);
  if (!res?.ok) throw new AppError("GOOGLE_SIGN_IN_UNAVAILABLE", "Google sign-in is unavailable right now. Please try again shortly.", 503);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const k of body.keys ?? []) {
    if (!k.kid || k.kty !== "RSA" || !k.n || !k.e) continue;
    keys.set(k.kid, await crypto.subtle.importKey("jwk", { kty: "RSA", n: k.n, e: k.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  // Google publishes when the keys rotate via Cache-Control max-age; cap it at 6 hours.
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 3600);
  keyCache = { keys, expires: Date.now() + Math.min(maxAge, 6 * 3600) * 1000 };
  return keys;
}

function b64urlBytes(s: string) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson(s: string): Record<string, unknown> {
  const v = JSON.parse(new TextDecoder().decode(b64urlBytes(s)));
  if (!v || typeof v !== "object" || Array.isArray(v)) throw failed();
  return v as Record<string, unknown>;
}

/**
 * Verify a Firebase ID token from a Google sign-in, following
 * https://firebase.google.com/docs/auth/admin/verify-id-tokens, and return the
 * Google identity. Throws a generic error for anything that doesn't check out.
 */
export async function verifyFirebaseGoogleToken(
  token: string,
  projectId: string,
  opts: { now?: number; fetchImpl?: typeof fetch } = {},
): Promise<GoogleIdentity> {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const fetchImpl = opts.fetchImpl ?? fetch;
  if (typeof token !== "string" || token.length > 4096) throw failed();
  const parts = token.split(".");
  if (parts.length !== 3) throw failed();
  const [h, p, s] = parts;

  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = b64urlJson(h);
    claims = b64urlJson(p);
  } catch {
    throw failed();
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw failed();

  let keys = await loadKeys(fetchImpl, false);
  let key = keys.get(header.kid);
  if (!key) {
    keys = await loadKeys(fetchImpl, true); // keys may have rotated
    key = keys.get(header.kid);
  }
  if (!key) throw failed();
  let signatureOk = false;
  try {
    signatureOk = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    signatureOk = false;
  }
  if (!signatureOk) throw failed();

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  const exp = num(claims.exp);
  const iat = num(claims.iat);
  const authTime = num(claims.auth_time);
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) throw failed();
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128) throw failed();
  if (!(exp > now - CLOCK_SKEW_S) || !(iat <= now + CLOCK_SKEW_S) || !(authTime <= now + CLOCK_SKEW_S)) throw failed();
  if (now - authTime > MAX_AUTH_AGE_S) throw failed();

  const firebase = claims.firebase as { sign_in_provider?: unknown; identities?: Record<string, unknown> } | undefined;
  if (firebase?.sign_in_provider !== "google.com") throw failed();
  const googleIds = firebase.identities?.["google.com"];
  const googleId = Array.isArray(googleIds) ? googleIds[0] : undefined;
  if (typeof googleId !== "string" || !googleId || googleId.length > 128) throw failed();
  if (claims.email_verified !== true || typeof claims.email !== "string") throw failed();
  const email = claims.email.trim().toLowerCase();
  if (!email || email.length > 254 || !email.includes("@")) throw failed();
  const rawName = typeof claims.name === "string" ? claims.name.trim() : "";
  const name = (rawName || email.split("@")[0]).slice(0, 80);
  return { googleId, email, name };
}
