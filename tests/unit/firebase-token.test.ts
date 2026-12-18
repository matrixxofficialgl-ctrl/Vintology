import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FIREBASE_JWKS_URL, resetFirebaseKeyCache, verifyFirebaseGoogleToken } from "@/server/auth/firebase";

const PROJECT = "vintology-test";
const NOW = 1_800_000_000;

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const enc = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

let signingKey: CryptoKey;
let otherKey: CryptoKey;
let publicJwk: JsonWebKey;
let fetchCount = 0;

const fakeFetch = (async (url: string) => {
  fetchCount++;
  expect(url).toBe(FIREBASE_JWKS_URL);
  return new Response(JSON.stringify({ keys: [{ ...publicJwk, kid: "k1", alg: "RS256", use: "sig" }] }), {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
  });
}) as unknown as typeof fetch;

async function sign(claims: Record<string, unknown>, opts: { kid?: string; key?: CryptoKey; alg?: string } = {}) {
  const h = enc({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "k1", typ: "JWT" });
  const p = enc(claims);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", opts.key ?? signingKey, new TextEncoder().encode(`${h}.${p}`)));
  return `${h}.${p}.${b64url(sig)}`;
}

const goodClaims = (over: Record<string, unknown> = {}) => ({
  iss: `https://securetoken.google.com/${PROJECT}`,
  aud: PROJECT,
  sub: "firebase-uid-1",
  user_id: "firebase-uid-1",
  iat: NOW - 30,
  exp: NOW + 3570,
  auth_time: NOW - 30,
  email: "Sara.Khan@Gmail.com",
  email_verified: true,
  name: "Sara Khan",
  firebase: { sign_in_provider: "google.com", identities: { "google.com": ["10987654321"], email: ["sara.khan@gmail.com"] } },
  ...over,
});

const verify = (token: string) => verifyFirebaseGoogleToken(token, PROJECT, { now: NOW, fetchImpl: fakeFetch });

beforeAll(async () => {
  const params = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" } as const;
  const pair = (await crypto.subtle.generateKey(params, true, ["sign", "verify"])) as CryptoKeyPair;
  signingKey = pair.privateKey;
  publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  otherKey = ((await crypto.subtle.generateKey(params, true, ["sign", "verify"])) as CryptoKeyPair).privateKey;
});

beforeEach(() => {
  resetFirebaseKeyCache();
  fetchCount = 0;
});

describe("Firebase Google ID token verification", () => {
  it("accepts a valid Google sign-in token and returns the Google identity", async () => {
    await expect(verify(await sign(goodClaims()))).resolves.toEqual({ googleId: "10987654321", email: "sara.khan@gmail.com", name: "Sara Khan" });
  });

  it("caches Google's keys between sign-ins", async () => {
    await verify(await sign(goodClaims()));
    await verify(await sign(goodClaims()));
    expect(fetchCount).toBe(1);
  });

  it("refetches keys once for an unknown key id, then rejects", async () => {
    await expect(verify(await sign(goodClaims(), { kid: "rotated" }))).rejects.toMatchObject({ code: "GOOGLE_SIGN_IN_FAILED" });
    expect(fetchCount).toBe(2);
  });

  it.each([
    ["a forged signature", () => sign(goodClaims(), { key: otherKey })],
    ["another project's token (aud)", () => sign(goodClaims({ aud: "someone-else" }))],
    ["the wrong issuer", () => sign(goodClaims({ iss: "https://securetoken.google.com/someone-else" }))],
    ["an expired token", () => sign(goodClaims({ exp: NOW - 600 }))],
    ["a token issued in the future", () => sign(goodClaims({ iat: NOW + 3600 }))],
    ["a stale sign-in (auth_time over 10 minutes ago)", () => sign(goodClaims({ auth_time: NOW - 11 * 60 }))],
    ["a non-Google provider", () => sign(goodClaims({ firebase: { sign_in_provider: "password", identities: { email: ["x@y.z"] } } }))],
    ["an unverified email", () => sign(goodClaims({ email_verified: false }))],
    ["a missing email", () => sign(goodClaims({ email: undefined }))],
    ["an empty subject", () => sign(goodClaims({ sub: "" }))],
    ["alg none", () => sign(goodClaims(), { alg: "none" })],
  ])("rejects %s", async (_label, make) => {
    await expect(verify(await make())).rejects.toMatchObject({ code: "GOOGLE_SIGN_IN_FAILED" });
  });

  it("rejects malformed tokens without calling Google", async () => {
    for (const t of ["", "abc", "a.b", "a.b.c.d", "x".repeat(5000)]) {
      await expect(verify(t)).rejects.toMatchObject({ code: "GOOGLE_SIGN_IN_FAILED" });
    }
    expect(fetchCount).toBe(0);
  });

  it("reports Google being unreachable separately", async () => {
    const down = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    await expect(verifyFirebaseGoogleToken(await sign(goodClaims()), PROJECT, { now: NOW, fetchImpl: down })).rejects.toMatchObject({ code: "GOOGLE_SIGN_IN_UNAVAILABLE" });
  });
});
