import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS, rateLimit } from "@/server/rate-limit";

afterEach(() => vi.unstubAllEnvs());

describe("rate limit configuration", () => {
  it("has buckets for every credential endpoint", () => {
    for (const bucket of ["login", "loginIp", "passwordReset", "passwordResetIp", "resendVerification", "resetPassword", "changePassword", "verifyEmail", "assistantGlobalDaily", "supportAiDaily"] as const) {
      expect(LIMITS[bucket].limit).toBeGreaterThan(0);
      expect(LIMITS[bucket].windowMs).toBeGreaterThan(0);
    }
  });

  it("ignores VT_DISABLE_RATE_LIMIT in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VT_DISABLE_RATE_LIMIT", "1");
    const key = `test-${Date.now()}-${Math.random()}`;
    for (let i = 0; i < LIMITS.verifyEmail.limit; i++) await rateLimit("verifyEmail", key);
    await expect(rateLimit("verifyEmail", key)).rejects.toMatchObject({ code: "RATE_LIMITED" });
  });

  it("honours VT_DISABLE_RATE_LIMIT outside production", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VT_DISABLE_RATE_LIMIT", "1");
    const key = `test-off-${Date.now()}`;
    for (let i = 0; i < LIMITS.verifyEmail.limit + 5; i++) await rateLimit("verifyEmail", key);
  });
});
