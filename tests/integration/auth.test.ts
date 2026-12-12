import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { loadActor } from "@/server/auth/actor";
import { authenticate, requestPasswordReset, resetPassword, signup, verifyEmail } from "@/server/services/auth";
import { resetDb } from "../support/factories";

beforeEach(async () => {
  await resetDb();
});

function tokenFromOutbox(body: string) {
  return body.match(/token=([A-Za-z0-9_-]+)/)![1];
}

describe("authentication", () => {
  it("signs up each role path with the right roles and vendor state", async () => {
    const shopper = await signup({ name: "Sara", email: "sara@test.local", password: "correct-horse-9", intent: "shopper" });
    const vendor = await signup({ name: "Bilal", email: "bilal@test.local", password: "correct-horse-9", intent: "vendor", storeName: "Bilal Watches" });
    const seller = await signup({ name: "Hina", email: "hina@test.local", password: "correct-horse-9", intent: "seller" });
    expect((await loadActor(shopper.id))!.roles).toEqual(["shopper"]);
    expect((await loadActor(vendor.id))!.roles.sort()).toEqual(["shopper", "vendor"]);
    expect((await db.vendor.findFirstOrThrow({ where: { ownerId: vendor.id } })).status).toBe("PENDING");
    expect((await db.vendor.findFirstOrThrow({ where: { ownerId: seller.id } })).status).toBe("APPROVED");
    const stored = await db.user.findUniqueOrThrow({ where: { id: shopper.id } });
    expect(stored.passwordHash).toMatch(/^scrypt\$16384\$8\$5\$/);
    await expect(signup({ name: "Dup", email: "sara@test.local", password: "correct-horse-9", intent: "shopper" })).rejects.toMatchObject({ code: "INVALID" });
  });

  it("locks the account after repeated failures with a generic error", async () => {
    await signup({ name: "Ali", email: "ali@test.local", password: "correct-horse-9", intent: "shopper" });
    for (let i = 0; i < 5; i++) await expect(authenticate("ali@test.local", "wrong-password1")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    await expect(authenticate("ali@test.local", "correct-horse-9")).rejects.toMatchObject({ code: "LOCKED" });
    await expect(authenticate("nobody@test.local", "whatever-123")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  });

  it("verifies email and resets passwords with single-use tokens", async () => {
    const u = await signup({ name: "Zara", email: "zara@test.local", password: "correct-horse-9", intent: "shopper" });
    const verifyMail = await db.outboundMessage.findFirstOrThrow({ where: { to: "zara@test.local", subject: { contains: "Verify" } } });
    await verifyEmail(tokenFromOutbox(verifyMail.body));
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).emailVerifiedAt).not.toBeNull();

    await requestPasswordReset("zara@test.local");
    await requestPasswordReset("unknown@test.local"); // silent
    const mail = await db.outboundMessage.findFirstOrThrow({ where: { to: "zara@test.local", subject: { contains: "Reset" } } });
    const token = tokenFromOutbox(mail.body);
    await resetPassword(token, "brand-new-pass-7");
    await expect(resetPassword(token, "another-pass-8")).rejects.toMatchObject({ code: "TOKEN_INVALID" });
    expect(await authenticate("zara@test.local", "brand-new-pass-7")).toBe(u.id);
  });
});
