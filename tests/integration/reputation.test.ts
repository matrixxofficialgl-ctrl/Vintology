import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { adjustReputation, recomputeAll, recomputeSubject, runReputationSync, setEarlyAdopterWindow, syncReputationEvents } from "@/server/services/reputation";
import { publicListingSelect } from "@/server/services/listing-shapes";
import { makeListing, makeUser, makeVendor, resetDb } from "../support/factories";

beforeEach(async () => {
  await resetDb();
});

const addr = { line1: "1 Test St", city: "Karachi", country: "PK" };

/** A completed (or other-status) vendor order straight in the DB. */
async function order(buyerId: string, vendorId: string, opts: { status?: "COMPLETED" | "CANCELLED" | "DELIVERED"; negotiated?: boolean } = {}) {
  const { listing } = await makeListing(vendorId);
  const variant = await db.listingVariant.findFirstOrThrow({ where: { listingId: listing.id } });
  const offer = opts.negotiated
    ? await db.offer.create({ data: { listingId: listing.id, variantId: variant.id, buyerId, vendorId, originalPrice: "12000", offeredAmount: "10000", currentAmount: "11000", status: "CONVERTED", expiresAt: new Date() } })
    : null;
  const o = await db.order.create({
    data: {
      number: `VT-T-${randomUUID().slice(0, 8)}`, buyerId, subtotal: "11000", shippingTotal: "0", discountTotal: "0", taxTotal: "0", grandTotal: "11000",
      shippingAddress: addr, billingAddress: addr, paymentMethod: "cod", idempotencyKey: randomUUID(),
    },
  });
  const vo = await db.vendorOrder.create({
    data: {
      orderId: o.id, vendorId, status: opts.status ?? "COMPLETED", deliveryMethod: "DELIVERY", subtotal: "11000", shipping: "0", discount: "0", total: "11000",
      commissionAmount: "1100", sellerEarnings: "9900", completedAt: opts.status && opts.status !== "COMPLETED" ? null : new Date(),
      items: { create: { listingId: listing.id, variantId: variant.id, titleSnapshot: listing.title, variantName: "Default", unitPrice: "11000", quantity: 1, lineTotal: "11000", offerId: offer?.id } },
    },
    include: { items: true },
  });
  return { order: o, vendorOrder: vo, item: vo.items[0] };
}

const vendorRow = (id: string) => db.vendor.findUniqueOrThrow({ where: { id }, select: { trustScore: true, trustLevel: true, trustBadges: true } });
const userRow = (id: string) => db.user.findUniqueOrThrow({ where: { id }, select: { trustScore: true, trustLevel: true, trustBadges: true } });

describe("reputation events", () => {
  it("duplicate syncs never add events or points (scenario 12)", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    const buyer = await makeUser();
    await order(buyer.userId, v.vendor.id);
    await order(buyer.userId, v.vendor.id, { negotiated: true });
    await runReputationSync();
    const first = await db.reputationEvent.count();
    const score = (await vendorRow(v.vendor.id)).trustScore;
    expect(score).toBe(3 + 3 + 1); // two sales + one completed bargain
    await runReputationSync();
    await syncReputationEvents();
    await recomputeAll();
    expect(await db.reputationEvent.count()).toBe(first);
    expect((await vendorRow(v.vendor.id)).trustScore).toBe(score);
  });

  it("cancelled or unfinished orders and accepted-but-unfinished bargains earn nothing", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    const buyer = await makeUser();
    await order(buyer.userId, v.vendor.id, { status: "CANCELLED", negotiated: true });
    await order(buyer.userId, v.vendor.id, { status: "DELIVERED" });
    await runReputationSync();
    expect(await db.reputationEvent.count()).toBe(0);
  });

  it("buyer purchases don't inflate the buyer's own store (scenario 13)", async () => {
    const mine = await makeVendor({ verification: "UNVERIFIED", name: "Mine" });
    const other = await makeVendor({ verification: "UNVERIFIED", name: "Other" });
    for (let i = 0; i < 3; i++) await order(mine.actor.userId, other.vendor.id); // owner of "Mine" buys elsewhere
    await order(mine.actor.userId, mine.vendor.id); // and from themselves: ignored entirely
    await runReputationSync();
    expect((await userRow(mine.actor.userId)).trustScore).toBe(3); // buyer scope
    expect((await vendorRow(mine.vendor.id)).trustScore).toBe(0); // their store is untouched
    expect((await vendorRow(other.vendor.id)).trustScore).toBe(9);
  });

  it("is append-only: refunds and hidden reviews are compensating events", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    const buyer = await makeUser();
    const { vendorOrder, item } = await order(buyer.userId, v.vendor.id);
    const review = await db.review.create({ data: { authorId: buyer.userId, target: "SELLER", vendorId: v.vendor.id, orderItemId: item.id, rating: 5, body: "Great" } });
    await runReputationSync();
    expect((await vendorRow(v.vendor.id)).trustScore).toBe(3 + 3);

    await db.refund.create({ data: { vendorOrderId: vendorOrder.id, amount: "11000", reason: "Damaged", status: "APPROVED" } });
    await db.review.update({ where: { id: review.id }, data: { status: "HIDDEN" } });
    await runReputationSync();
    expect((await vendorRow(v.vendor.id)).trustScore).toBe(3 + 3 - 3 - 3);
    const types = (await db.reputationEvent.findMany({ orderBy: { createdAt: "asc" } })).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(["SALE_COMPLETED", "REVIEW_RECEIVED", "ORDER_REFUNDED", "REVIEW_REMOVED"]));

    const anyEvent = await db.reputationEvent.findFirstOrThrow();
    await expect(db.reputationEvent.update({ where: { id: anyEvent.id }, data: { points: 1000 } })).rejects.toThrow();
    await expect(db.reputationEvent.delete({ where: { id: anyEvent.id } })).rejects.toThrow();
  });
});

describe("badges", () => {
  it("VERIFIED requires an approved verification, and is revoked with it (scenario 14)", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    const buyer = await makeUser();
    for (let i = 0; i < 5; i++) await order(buyer.userId, v.vendor.id);
    await runReputationSync();
    expect((await vendorRow(v.vendor.id)).trustBadges).not.toContain("VERIFIED");
    expect(buyer.emailVerified).toBe(true);
    expect((await userRow(buyer.userId)).trustBadges).not.toContain("VERIFIED"); // email ≠ identity

    await db.vendor.update({ where: { id: v.vendor.id }, data: { verificationStatus: "VERIFIED" } });
    await runReputationSync();
    expect(await vendorRow(v.vendor.id)).toMatchObject({ trustScore: 25, trustLevel: "STANDARD", trustBadges: ["VERIFIED"] });

    await db.vendor.update({ where: { id: v.vendor.id }, data: { verificationStatus: "SUSPENDED" } });
    await runReputationSync();
    expect(await vendorRow(v.vendor.id)).toMatchObject({ trustScore: 15, trustBadges: [] });
    const badge = await db.badgeAssignment.findUniqueOrThrow({ where: { subject_subjectId_badge: { subject: "VENDOR", subjectId: v.vendor.id, badge: "VERIFIED" } } });
    expect(badge.revokedAt).not.toBeNull(); // history kept
  });

  it("FAST_RESPONDER comes only from measured reply times (scenario 15)", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    const buyer = await makeUser();
    for (let i = 0; i < 60; i++) await order(buyer.userId, v.vendor.id); // lots of sales…
    await recomputeAll();
    expect((await vendorRow(v.vendor.id)).trustBadges).not.toContain("FAST_RESPONDER"); // …don't imply fast replies

    const chat = async (replyAfterMinutes: number | null) => {
      const start = new Date(Date.now() - 24 * 3600_000);
      const c = await db.conversation.create({ data: { createdAt: start, participants: { create: [{ userId: buyer.userId }, { userId: v.actor.userId, vendorId: v.vendor.id }] } } });
      await db.message.create({ data: { conversationId: c.id, senderId: buyer.userId, body: "Is this available?", createdAt: start } });
      if (replyAfterMinutes !== null) await db.message.create({ data: { conversationId: c.id, senderId: v.actor.userId, body: "Yes!", createdAt: new Date(start.getTime() + replyAfterMinutes * 60_000) } });
    };
    for (let i = 0; i < 4; i++) await chat(30);
    await chat(300); // slow reply: 4/5 = 80% < 90%
    await recomputeSubject("VENDOR", v.vendor.id);
    expect((await vendorRow(v.vendor.id)).trustBadges).not.toContain("FAST_RESPONDER");

    for (let i = 0; i < 6; i++) await chat(45); // 10/11 ≈ 91%
    await recomputeSubject("VENDOR", v.vendor.id);
    expect((await vendorRow(v.vendor.id)).trustBadges).toContain("FAST_RESPONDER");
    expect((await vendorRow(v.vendor.id)).trustBadges).toContain("TRUSTED_SELLER"); // 60 orders, no problems
  });

  it("POWER_BARGAINER counts completed negotiated orders for both sides", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    const buyer = await makeUser();
    for (let i = 0; i < 9; i++) await order(buyer.userId, v.vendor.id, { negotiated: true });
    await order(buyer.userId, v.vendor.id, { negotiated: true, status: "CANCELLED" });
    await runReputationSync();
    expect((await userRow(buyer.userId)).trustBadges).not.toContain("POWER_BARGAINER");
    await order(buyer.userId, v.vendor.id, { negotiated: true });
    await runReputationSync();
    expect((await userRow(buyer.userId)).trustBadges).toContain("POWER_BARGAINER");
    expect((await vendorRow(v.vendor.id)).trustBadges).toContain("POWER_BARGAINER");
  });

  it("EARLY_ADOPTER follows the admin-configured window, not a hardcoded date", async () => {
    const admin = await makeUser(["admin"]);
    const early = await makeUser();
    await runReputationSync();
    expect((await userRow(early.userId)).trustBadges).toEqual([]);
    await setEarlyAdopterWindow(admin, { from: new Date(Date.now() - 3600_000).toISOString(), until: new Date(Date.now() + 3600_000).toISOString() });
    expect((await userRow(early.userId)).trustBadges).toContain("EARLY_ADOPTER");
    await setEarlyAdopterWindow(admin, null);
    expect((await userRow(early.userId)).trustBadges).not.toContain("EARLY_ADOPTER");
  });
});

describe("administration", () => {
  it("manual adjustments need reputation.manage, a reason, and are audited", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    const shopper = await makeUser();
    const moderator = await makeUser(["moderator"]);
    const admin = await makeUser(["admin"]);
    await expect(adjustReputation(shopper, "VENDOR", v.vendor.id, 50, "trying to boost myself")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(adjustReputation(moderator, "VENDOR", v.vendor.id, 50, "not my permission")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(adjustReputation(admin, "VENDOR", v.vendor.id, 50, "short")).rejects.toBeTruthy();
    await adjustReputation(admin, "VENDOR", v.vendor.id, 20, "Migrated sales history from previous platform");
    expect(await vendorRow(v.vendor.id)).toMatchObject({ trustScore: 20, trustLevel: "STANDARD" });
    expect(await db.auditLog.count({ where: { action: "reputation.adjust", entityId: v.vendor.id } })).toBe(1);
  });

  it("public listing data carries level and badges, never the score or metrics", async () => {
    const v = await makeVendor({ verification: "VERIFIED" });
    await makeListing(v.vendor.id);
    await recomputeAll();
    const l = await db.listing.findFirstOrThrow({ select: publicListingSelect });
    expect(l.vendor).toMatchObject({ trustLevel: "NEW", trustBadges: ["VERIFIED"] });
    expect(l.vendor).not.toHaveProperty("trustScore");
  });
});
