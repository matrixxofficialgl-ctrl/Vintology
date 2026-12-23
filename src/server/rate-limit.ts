import "server-only";
import { AppError } from "./errors";
import { db, onCloudflare } from "./db";
import { sha256 } from "./auth/crypto";

/**
 * Fixed-window rate limiter.
 *
 * - PostgresStore (production / Cloudflare): counters in `rate_limits`, shared
 *   by every Worker isolate and server instance. One atomic upsert per hit.
 * - MemoryStore: single-process fallback for local development and unit tests.
 *
 * Select with VT_RATE_LIMIT_STORE=postgres|memory; Cloudflare always uses Postgres.
 */
export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<number>;
}

export class PostgresStore implements RateLimitStore {
  async hit(key: string, windowMs: number) {
    // Keys contain emails/IPs: store only a hash.
    const rows = await db.$queryRaw<{ count: number }[]>`
      INSERT INTO "rate_limits" ("key", "count", "resetAt")
      VALUES (${sha256(key)}, 1, now() + make_interval(secs => ${windowMs / 1000}))
      ON CONFLICT ("key") DO UPDATE SET
        "count"   = CASE WHEN "rate_limits"."resetAt" <= now() THEN 1 ELSE "rate_limits"."count" + 1 END,
        "resetAt" = CASE WHEN "rate_limits"."resetAt" <= now() THEN EXCLUDED."resetAt" ELSE "rate_limits"."resetAt" END
      RETURNING "count"`;
    return Number(rows[0]?.count ?? 1);
  }
}

/** Deletes expired counters (called from the scheduled job). */
export async function sweepRateLimits() {
  return db.$executeRaw`DELETE FROM "rate_limits" WHERE "resetAt" < now() - interval '1 minute'`;
}

class MemoryStore implements RateLimitStore {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  async hit(key: string, windowMs: number) {
    const now = Date.now();
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (this.buckets.size > 50_000) this.sweep(now);
      return 1;
    }
    b.count += 1;
    return b.count;
  }
  private sweep(now: number) {
    for (const [k, v] of this.buckets) if (v.resetAt <= now) this.buckets.delete(k);
  }
}

const usePostgres = onCloudflare || process.env.VT_RATE_LIMIT_STORE === "postgres";
const g = globalThis as unknown as { __vtRate?: RateLimitStore };
export const store: RateLimitStore = (g.__vtRate ??= usePostgres ? new PostgresStore() : new MemoryStore());

export const LIMITS = {
  login: { limit: 10, windowMs: 15 * 60_000 },
  googleSignIn: { limit: 10, windowMs: 15 * 60_000 },
  signup: { limit: 5, windowMs: 60 * 60_000 },
  passwordReset: { limit: 5, windowMs: 60 * 60_000 },
  offer: { limit: 20, windowMs: 60 * 60_000 },
  message: { limit: 60, windowMs: 60_000 },
  report: { limit: 20, windowMs: 60 * 60_000 },
  support: { limit: 20, windowMs: 60 * 60_000 },
  review: { limit: 20, windowMs: 60 * 60_000 },
  checkout: { limit: 10, windowMs: 10 * 60_000 },
  assistant: { limit: 20, windowMs: 10 * 60_000 },
  assistantDaily: { limit: 150, windowMs: 24 * 60 * 60_000 },
} as const;

export async function rateLimit(bucket: keyof typeof LIMITS, key: string) {
  if (process.env.VT_DISABLE_RATE_LIMIT === "1") return;
  const { limit, windowMs } = LIMITS[bucket];
  const count = await store.hit(`${bucket}:${key}`, windowMs);
  if (count > limit) throw new AppError("RATE_LIMITED", "Too many attempts. Please wait a while and try again.", 429);
}
