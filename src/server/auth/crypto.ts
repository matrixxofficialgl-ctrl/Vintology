import "server-only";
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

// scrypt (memory-hard KDF) with an OWASP-recommended parameter set
// (N=2^14, r=8, p=5 ≈ 16 MiB). It is built into node:crypto, so it runs both
// on Node.js and on Cloudflare Workers (nodejs_compat) without native modules.
// Stored format: scrypt$N$r$p$<salt b64url>$<hash b64url>
const PARAMS = { N: 16384, r: 8, p: 5 } as const;
const KEY_LEN = 32;
const SALT_LEN = 16;

function scrypt(password: string, salt: Buffer, keyLen: number, opts: ScryptOptions) {
  return new Promise<Buffer>((resolve, reject) =>
    scryptCb(password.normalize("NFKC"), salt, keyLen, { ...opts, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string) {
  const salt = randomBytes(SALT_LEN);
  const key = await scrypt(password, salt, KEY_LEN, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

// Used to equalise timing when the account does not exist.
const DUMMY_SALT = Buffer.alloc(SALT_LEN, 7);

export async function verifyPassword(hashed: string | null | undefined, password: string) {
  const parts = hashed?.split("$");
  if (!parts || parts.length !== 6 || parts[0] !== "scrypt") {
    await scrypt(password, DUMMY_SALT, KEY_LEN, PARAMS);
    return false;
  }
  const [, n, r, p, saltB64, keyB64] = parts;
  const N = Number(n), R = Number(r), P = Number(p);
  if (![N, R, P].every(Number.isInteger) || N > 2 ** 20 || R > 32 || P > 16) return false;
  try {
    const expected = Buffer.from(keyB64, "base64url");
    const actual = await scrypt(password, Buffer.from(saltB64, "base64url"), expected.length, { N, r: R, p: P });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Opaque random token for cookies / emailed links. Only its sha256 is stored. */
export function newToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
