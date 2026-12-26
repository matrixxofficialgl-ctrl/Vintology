import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { can } from "@/server/auth/actor";
import { clientIpFrom } from "@/server/auth/client-ip";
import { PostgresStore } from "@/server/rate-limit";
import { createListing, setListingStatus, updateListing } from "@/server/services/listings";
import { ticketQueue } from "@/server/services/support";
import { moderateListing, moderationQueue } from "@/server/services/admin";
import { getListingBySlug } from "@/server/services/catalog";
import { listingInput } from "@/schemas/listing";
import { cat, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";

beforeEach(async () => {
  await resetDb();
});

const input = (submit = true) =>
  listingInput.parse({
    kind: "PRODUCT", title: "Brand new headphones", description: "Wireless noise-cancelling headphones, sealed box.", categoryId: cat("audio"),
    price: "15000", deliveryOptions: ["DELIVERY"], images: ["/demo/x.svg"], variants: [{ sku: "HP-1", stock: 3 }], submit,
  });

describe("rate limits are shared across instances (scenario 19)", () => {
  it("two independent stores count against the same Postgres bucket", async () => {
    const isolateA = new PostgresStore();
    const isolateB = new PostgresStore();
    expect(await isolateA.hit("login:203.0.113.7:a@b.test", 60_000)).toBe(1);
    expect(await isolateB.hit("login:203.0.113.7:a@b.test", 60_000)).toBe(2);
    expect(await isolateA.hit("login:203.0.113.7:a@b.test", 60_000)).toBe(3);
    expect(await isolateB.hit("login:198.51.100.1:a@b.test", 60_000)).toBe(1); // other subject, own bucket
  });

  it("concurrent hits are counted exactly, and the window resets", async () => {
    const store = new PostgresStore();
    const counts = await Promise.all(Array.from({ length: 10 }, () => store.hit("burst", 60_000)));
    expect(counts.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    await db.$executeRaw`UPDATE "rate_limits" SET "resetAt" = now() - interval '1 second'`;
    expect(await store.hit("burst", 60_000)).toBe(1);
  });

  it("never stores raw emails or IPs", async () => {
    await new PostgresStore().hit("login:203.0.113.7:someone@example.com", 60_000);
    const rows = await db.rateLimitBucket.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].key).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("client IP cannot be spoofed", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("on Cloudflare, trusts only cf-connecting-ip", () => {
    expect(clientIpFrom(h({ "x-forwarded-for": "1.2.3.4", "cf-connecting-ip": "203.0.113.7" }), true)).toBe("203.0.113.7");
    expect(clientIpFrom(h({ "x-forwarded-for": "1.2.3.4" }), true)).toBeNull();
  });
  it("self-hosted, uses the proxy-appended (right-most) X-Forwarded-For entry", () => {
    expect(clientIpFrom(h({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" }), false)).toBe("203.0.113.7");
    expect(clientIpFrom(h({ "x-real-ip": "203.0.113.9" }), false)).toBe("203.0.113.9");
  });
});

describe("support role", () => {
  it("handles tickets only; moderators no longer do", async () => {
    const support = await makeUser(["support"]);
    expect(support.isStaff).toBe(true);
    expect(can(support, "support.handle")).toBe(true);
    for (const p of ["admin.dashboard", "listing.moderate", "finance.view", "user.manage", "refund.decide", "payout.approve"] as const) expect(can(support, p)).toBe(false);
    await expect(ticketQueue(support)).resolves.toMatchObject({ rows: [], total: 0 });
    await expect(moderationQueue(support)).rejects.toMatchObject({ code: "FORBIDDEN" });

    const moderator = await makeUser(["moderator"]);
    expect(can(moderator, "support.handle")).toBe(false);
    await expect(ticketQueue(moderator)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("moderator suspension of a listing", () => {
  it("only a moderator can lift it — not status changes, drafts or auto-approval", async () => {
    await db.platformSetting.upsert({ where: { key: "moderation.autoApproveVerified" }, create: { key: "moderation.autoApproveVerified", value: true }, update: { value: true } });
    const v = await makeVendor({ verification: "VERIFIED" });
    const created = await createListing(v.actor, v.vendor.id, input());
    expect(created.status).toBe("ACTIVE"); // auto-approved

    const moderator = await makeUser(["moderator"]);
    await moderateListing(moderator, created.id, "SUSPEND", "Counterfeit / replica");
    const status = async () => (await db.listing.findUniqueOrThrow({ where: { id: created.id } })).status;
    expect(await status()).toBe("SUSPENDED");
    expect(await getListingBySlug(created.slug)).toBeNull();

    await expect(setListingStatus(v.actor, created.id, "ACTIVE")).rejects.toBeTruthy();
    await expect(setListingStatus(v.actor, created.id, "PAUSED")).rejects.toBeTruthy();
    await updateListing(v.actor, created.id, input(false)); // save as draft
    expect(await status()).toBe("SUSPENDED");
    await updateListing(v.actor, created.id, input(true)); // resubmit: review, never auto-live
    expect(await status()).toBe("PENDING_REVIEW");

    await moderateListing(moderator, created.id, "APPROVE");
    expect(await status()).toBe("ACTIVE");
  });

  it("a moderator can reinstate a suspended listing directly", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const moderator = await makeUser(["moderator"]);
    await moderateListing(moderator, listing.id, "SUSPEND", "Misleading information");
    await expect(moderateListing(moderator, listing.id, "SUSPEND", "again")).rejects.toBeTruthy();
    await moderateListing(moderator, listing.id, "APPROVE");
    expect((await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe("ACTIVE");
  });
});
