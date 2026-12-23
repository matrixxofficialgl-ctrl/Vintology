import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "@/server/turnstile";

const TEST_SECRET = "1x0000000000000000000000000000000AA";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("verifyTurnstile fail-closed rules", () => {
  it("rejects in production when the secret is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    await expect(verifyTurnstile("any-token")).resolves.toBe(false);
  });

  it("rejects in production when the secret is the always-pass test secret", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", TEST_SECRET);
    await expect(verifyTurnstile("XXXX.DUMMY.TOKEN.XXXX")).resolves.toBe(false);
  });

  it("allows local development without a configured secret", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    await expect(verifyTurnstile(undefined)).resolves.toBe(true);
  });

  it("rejects a missing token when a real secret is configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "real-secret");
    await expect(verifyTurnstile(undefined)).resolves.toBe(false);
    await expect(verifyTurnstile("")).resolves.toBe(false);
  });

  it("accepts a token Cloudflare verifies for this hostname", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "real-secret");
    vi.stubEnv("APP_URL", "https://staging.vintology.shop");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ json: async () => ({ success: true, hostname: "staging.vintology.shop" }) })),
    );
    await expect(verifyTurnstile("good-token")).resolves.toBe(true);
  });

  it("rejects a token minted for another hostname", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "real-secret");
    vi.stubEnv("APP_URL", "https://vintology.shop");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ json: async () => ({ success: true, hostname: "evil.example.com" }) })),
    );
    await expect(verifyTurnstile("good-token")).resolves.toBe(false);
  });

  it("fails closed in production when verification cannot be reached", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "real-secret");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await expect(verifyTurnstile("good-token")).resolves.toBe(false);
  });
});

describe("verifyTurnstile action binding", () => {
  it("accepts a token minted for the expected action", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "real-secret");
    vi.stubEnv("APP_URL", "https://vintology.shop");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ json: async () => ({ success: true, hostname: "vintology.shop", action: "login" }) })),
    );
    await expect(verifyTurnstile("good-token", undefined, "login")).resolves.toBe(true);
  });

  it("rejects a token minted for a different form", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "real-secret");
    vi.stubEnv("APP_URL", "https://vintology.shop");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ json: async () => ({ success: true, hostname: "vintology.shop", action: "login" }) })),
    );
    await expect(verifyTurnstile("good-token", undefined, "signup")).resolves.toBe(false);
  });
});
