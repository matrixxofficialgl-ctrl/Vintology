import "server-only";
import { AppError } from "./errors";

/**
 * Fixed-window rate limiter. In-memory store for a single instance; swap
 * `store` for a Redis-backed implementation when running multiple instances.
 */
export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<number>;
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

const g = globalThis as unknown as { __vtRate?: RateLimitStore };
export const store: RateLimitStore = (g.__vtRate ??= new MemoryStore());

export const LIMITS = {
  login: { limit: 10, windowMs: 15 * 60_000 },
  signup: { limit: 5, windowMs: 60 * 60_000 },
  passwordReset: { limit: 5, windowMs: 60 * 60_000 },
  offer: { limit: 20, windowMs: 60 * 60_000 },
  message: { limit: 60, windowMs: 60_000 },
  report: { limit: 20, windowMs: 60 * 60_000 },
  checkout: { limit: 10, windowMs: 10 * 60_000 },
} as const;

export async function rateLimit(bucket: keyof typeof LIMITS, key: string) {
  if (process.env.VT_DISABLE_RATE_LIMIT === "1") return;
  const { limit, windowMs } = LIMITS[bucket];
  const count = await store.hit(`${bucket}:${key}`, windowMs);
  if (count > limit) throw new AppError("RATE_LIMITED", "Too many attempts. Please wait a while and try again.", 429);
}
