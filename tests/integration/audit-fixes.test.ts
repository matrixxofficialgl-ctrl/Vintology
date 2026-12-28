import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { addToCart, applyCoupon } from "@/server/services/cart";
import { fileReport } from "@/server/services/engagement";
import { placeOrder } from "@/server/services/checkout";
import { adminWaiting, broadcast, saveCategory, updateSetting } from "@/server/services/admin";
import { getConversation, startConversation } from "@/server/services/messaging";
import { decideRefund, openDispute, requestReturn, resolveDispute, transitionVendorOrder } from "@/server/services/orders";
import { updatePayoutStatus } from "@/server/services/payouts";
import { vendorBalances } from "@/server/services/ledger";
import { createVendorCoupon, updateStoreSettings, vendorDashboard } from "@/server/services/vendor";
import { runJobs } from "@/server/jobs";
import { toMinor } from "@/lib/money";
import { cat, checkoutPayload, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";
import type { Actor } from "@/server/auth/actor";

beforeEach(async () => {
  await resetDb();
});

/** A paid order, delivered, with one line per listing. */
async function deliveredOrder(prices = ["10000"], stock = 5) {
  const v = await makeVendor();
  const buyer = await makeUser();
  const listings = [];
  for (const price of prices) {
    const l = await makeListing(v.vendor.id, { price, stock });
    listings.push(l);
    await addToCart(buyer, l.variant.id, 1);
  }
  const { orderId } = await placeOrder(buyer, checkoutPayload());
  const vo = await db.vendorOrder.findFirstOrThrow({ where: { orderId }, include: { items: true } });
  for (const s of ["CONFIRMED", "PROCESSING", "READY_TO_SHIP"] as const) await transitionVendorOrder(v.actor, vo.id, s);
  await transitionVendorOrder(v.actor, vo.id, "SHIPPED", { trackingNumber: "T1" });
  await transitionVendorOrder(v.actor, vo.id, "DELIVERED");
  return { v, buyer, listings, vo, admin: await makeUser(["admin"]) };
}
const status = async (id: string) => (await db.vendorOrder.findUniqueOrThrow({ where: { id } })).status;

describe("refunds and returns", () => {
  it("declining a refund completes the order and releases the seller's money", async () => {
    const { v, buyer, vo, admin } = await deliveredOrder();
    await requestReturn(buyer, vo.items[0].id, "Changed my mind");
    await transitionVendorOrder(v.actor, vo.id, "RETURNED");
    const refund = await db.refund.findFirstOrThrow({ where: { vendorOrderId: vo.id } });
    await decideRefund(admin, refund.id, false);
    expect(await status(vo.id)).toBe("COMPLETED");
    const b = await vendorBalances(v.vendor.id);
    expect(b.pendingMinor).toBe(0);
    expect(b.availableMinor).toBe(toMinor(vo.sellerEarnings));
  });

  it("returning one item of two restocks and refunds only that item", async () => {
    const { v, buyer, listings, vo } = await deliveredOrder(["10000", "30000"]);
    const item = vo.items.find((i) => i.listingId === listings[0].listing.id)!;
    await requestReturn(buyer, item.id, "Wrong size");
    await transitionVendorOrder(v.actor, vo.id, "RETURNED");
    const stock = async (i: number) => (await db.listingVariant.findUniqueOrThrow({ where: { id: listings[i].variant.id } })).stock;
    expect([await stock(0), await stock(1)]).toEqual([5, 4]);
    const refund = await db.refund.findFirstOrThrow({ where: { vendorOrderId: vo.id } });
    expect(toMinor(refund.amount)).toBe(1_000_000);
  });

  it("a returned one-off item can be sold again after the seller checks it", async () => {
    const { v, buyer, listings, vo } = await deliveredOrder(["10000"], 1);
    await requestReturn(buyer, vo.items[0].id, "Not as described");
    await transitionVendorOrder(v.actor, vo.id, "RETURNED");
    expect((await db.listing.findUniqueOrThrow({ where: { id: listings[0].listing.id } })).status).toBe("PAUSED");
  });

  it("a dispute over a contested return can be released to the seller", async () => {
    const { buyer, vo, admin } = await deliveredOrder();
    await requestReturn(buyer, vo.items[0].id, "Broken");
    const d = await openDispute(buyer, vo.id, "Seller refuses", "The seller will not accept my return request at all.");
    await resolveDispute(admin, d.id, "release", "Return window rules were followed");
    expect(await status(vo.id)).toBe("COMPLETED");
  });

  it("status buttons can't refund, or open or leave a dispute, without the money and the case following", async () => {
    const { buyer, vo, admin } = await deliveredOrder();
    await expect(transitionVendorOrder(buyer, vo.id, "DISPUTED")).rejects.toMatchObject({ code: "INVALID" });
    await openDispute(buyer, vo.id, "Broken", "It arrived broken into several separate pieces.");
    for (const to of ["REFUNDED", "COMPLETED"] as const) await expect(transitionVendorOrder(admin, vo.id, to)).rejects.toMatchObject({ code: "INVALID" });
    expect(await status(vo.id)).toBe("DISPUTED");
  });
});

describe("payouts", () => {
  it("a suspended vendor's payout can't be marked paid", async () => {
    const v = await makeVendor();
    const payout = await db.payout.create({ data: { vendorId: v.vendor.id, amount: "2000.00", method: { type: "bank" }, status: "APPROVED" } });
    await db.vendor.update({ where: { id: v.vendor.id }, data: { status: "SUSPENDED" } });
    await expect(updatePayoutStatus(await makeUser(["admin"]), payout.id, "PAID", { reference: "TRX" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("changing the payout bank leaves a trail and emails the owner, once", async () => {
    const v = await makeVendor();
    const input = { name: "My Store", payoutBank: "New Bank", payoutTitle: "Someone", payoutIbanLast4: "1234" };
    await updateStoreSettings(v.actor, v.vendor.id, input);
    await updateStoreSettings(v.actor, v.vendor.id, input);
    expect(await db.auditLog.count({ where: { action: "vendor.payout_method", entityId: v.vendor.id } })).toBe(1);
    expect(await db.outboundMessage.count({ where: { to: v.actor.email } })).toBe(1);
  });
});

describe("other fixes", () => {
  it("long conversations show the newest messages", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const buyer = await makeUser();
    const c = await startConversation(buyer, listing.id, "Hello there");
    const id = typeof c === "string" ? c : c.id;
    const t0 = Date.now() + 1000;
    await db.message.createMany({ data: Array.from({ length: 510 }, (_, i) => ({ conversationId: id, senderId: buyer.userId, body: `m${i}`, createdAt: new Date(t0 + i) })) });
    const { messages } = await getConversation(buyer, id);
    expect(messages).toHaveLength(500);
    expect(messages.at(-1)!.body).toBe("m509");
    expect(messages[0].body).toBe("m10");
  });

  it("rejects malformed coupons", async () => {
    const v = await makeVendor();
    const base = { code: "SAVE10", type: "PERCENT" as const, value: 10 };
    for (const bad of [{ value: NaN }, { value: 0.5 }, { endsAt: new Date("nope") }, { endsAt: new Date(0) }, { usageLimit: -1 }, { usageLimit: NaN }])
      await expect(createVendorCoupon(v.actor, v.vendor.id, { ...base, ...bad }), JSON.stringify(bad)).rejects.toMatchObject({ code: "INVALID" });
    await createVendorCoupon(v.actor, v.vendor.id, base);
  });

  it("the admin menu counts what is waiting, only for pages the person may open", async () => {
    const v = await makeVendor();
    await makeListing(v.vendor.id, { price: "1000", stock: 1 });
    const waiting = await makeListing(v.vendor.id, { price: "1000", stock: 1 });
    await db.listing.update({ where: { id: waiting.listing.id }, data: { status: "PENDING_REVIEW" } });
    const { vo } = await deliveredOrder();
    await db.payment.updateMany({ where: { orderId: vo.orderId }, data: { needsReview: true } });
    const flagged = await db.payment.count({ where: { orderId: vo.orderId } });
    expect(flagged).toBeGreaterThan(0);
    expect(await adminWaiting(await makeUser(["admin"]))).toMatchObject({ "/admin/listings": 1, "/admin/payments": flagged, "/admin/disputes": 0, "/admin/support": 0 });
    const moderator = await adminWaiting(await makeUser(["moderator"]));
    expect(moderator["/admin/listings"]).toBe(1);
    expect(moderator).not.toHaveProperty("/admin/payments");
    expect(await adminWaiting(await makeUser())).toEqual({});
  });

  it("a repeated category name gets a clear answer, and the same name works under another parent", async () => {
    const admin = await makeUser(["admin"]);
    const men = await saveCategory(admin, { name: "Men Clothing" });
    const acc = await saveCategory(admin, { name: "Men Accessories" });
    await saveCategory(admin, { name: "Belts", parentId: men.id });
    await expect(saveCategory(admin, { name: "belts", parentId: men.id })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(saveCategory(admin, { name: "Belts", parentId: acc.id })).resolves.toMatchObject({ slug: "belts-men-accessories" });
    await expect(saveCategory(admin, { name: "بیلٹ" })).rejects.toMatchObject({ code: "INVALID" });
  });

  it("categories can't form a loop or exceed three levels, and children keep a correct depth", async () => {
    const admin: Actor = await makeUser(["admin"]);
    const [a, b] = [await saveCategory(admin, { name: "Alpha" }), await saveCategory(admin, { name: "Beta" })];
    const child = await saveCategory(admin, { name: "Child", parentId: a.id });
    await expect(saveCategory(admin, { id: a.id, name: "Alpha", parentId: child.id })).rejects.toMatchObject({ code: "INVALID" });
    await saveCategory(admin, { id: a.id, name: "Alpha", parentId: b.id });
    expect((await db.category.findUniqueOrThrow({ where: { id: child.id } })).depth).toBe(2);
    const top = await saveCategory(admin, { name: "Gamma" });
    await expect(saveCategory(admin, { id: b.id, name: "Beta", parentId: top.id })).rejects.toMatchObject({ code: "INVALID" });
    expect(cat("mens-clothing")).toBeTruthy();
  });

  it("the auto-complete setting is the one the job uses", async () => {
    const { vo } = await deliveredOrder();
    const admin = await makeUser(["super_admin"]);
    await expect(updateSetting(admin, "orders.autoCompleteDays", 0)).rejects.toMatchObject({ code: "INVALID" });
    await updateSetting(admin, "orders.autoCompleteDays", 30);
    await db.vendorOrder.update({ where: { id: vo.id }, data: { deliveredAt: new Date(Date.now() - 10 * 86_400_000) } });
    await runJobs(new Date("2026-01-01T05:01:00Z"));
    expect(await status(vo.id)).toBe("DELIVERED");
    await updateSetting(admin, "orders.autoCompleteDays", 5);
    await runJobs(new Date("2026-01-01T05:01:00Z"));
    expect(await status(vo.id)).toBe("COMPLETED");
  });

  it("an empty broadcast is refused", async () => {
    await expect(broadcast(await makeUser(["super_admin"]), " ", "")).rejects.toMatchObject({ code: "INVALID" });
  });

  it("a coupon that gave no discount isn't used up", async () => {
    const v = await makeVendor();
    const { variant } = await makeListing(v.vendor.id, { price: "1000", stock: 10 });
    const buyer = await makeUser();
    const coupon = await createVendorCoupon(v.actor, v.vendor.id, { code: "BIGSPEND", type: "PERCENT", value: 10, minSubtotalMinor: 500_000 });
    await addToCart(buyer, variant.id, 1);
    await applyCoupon(buyer, "BIGSPEND");
    const small = await placeOrder(buyer, checkoutPayload());
    expect(await db.couponRedemption.count({ where: { orderId: small.orderId } })).toBe(0);
    expect((await db.coupon.findUniqueOrThrow({ where: { id: coupon.id } })).usedCount).toBe(0);

    await addToCart(buyer, variant.id, 5);
    await applyCoupon(buyer, "BIGSPEND");
    const big = await placeOrder(buyer, checkoutPayload());
    expect(toMinor((await db.couponRedemption.findFirstOrThrow({ where: { orderId: big.orderId } })).amount)).toBe(50_000);
    expect((await db.coupon.findUniqueOrThrow({ where: { id: coupon.id } })).usedCount).toBe(1);
  });

  it("notification emails contain links that work outside the site", async () => {
    const { buyer, vo } = await deliveredOrder();
    const mail = await db.outboundMessage.findFirstOrThrow({ where: { to: buyer.email, subject: { contains: "placed" } } });
    expect(mail.body).toContain(`http://localhost:3000/account/orders/${vo.orderId}`);
    // in the app the link stays relative
    expect((await db.notification.findFirstOrThrow({ where: { userId: buyer.userId, title: mail.subject! } })).link).toBe(`/account/orders/${vo.orderId}`);
  });

  it("only three different reporters raise a fraud flag, and only one", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const report = (a: Actor) => fileReport(a, { targetType: "LISTING", targetId: listing.id, reason: "Scam or fraud" });
    const flags = () => db.fraudFlag.count({ where: { targetId: listing.id } });
    const [a, b, c, d] = [await makeUser(), await makeUser(), await makeUser(), await makeUser()];
    for (let i = 0; i < 3; i++) await report(a);
    expect(await flags()).toBe(0);
    await report(b);
    expect(await flags()).toBe(0);
    await report(c);
    expect(await flags()).toBe(1);
    await report(c);
    await report(d);
    expect(await flags()).toBe(1);
  });

  it("clearing optional store details removes them, and keeps the logo", async () => {
    const v = await makeVendor();
    await updateStoreSettings(v.actor, v.vendor.id, { name: "My Store", tagline: "Old", description: "Old", city: "Lahore", returnPolicy: "Old", shippingPolicy: "Old", contactPhone: "0300" });
    await db.store.update({ where: { vendorId: v.vendor.id }, data: { logoUrl: "/logo.png" } });
    await updateStoreSettings(v.actor, v.vendor.id, { name: "My Store" });
    const vendor = await db.vendor.findUniqueOrThrow({ where: { id: v.vendor.id }, include: { store: true, settings: true } });
    expect(vendor).toMatchObject({ contactPhone: null, store: { tagline: null, description: null, city: null, logoUrl: "/logo.png" }, settings: { returnPolicy: null, shippingPolicy: null } });
  });

  it("the seller dashboard leaves unpaid orders out of every sales figure", async () => {
    const { v, vo } = await deliveredOrder();
    await db.vendorOrder.update({ where: { id: vo.id }, data: { status: "PENDING_PAYMENT" } });
    const d = await vendorDashboard(v.actor, v.vendor.id);
    expect(d.revenueMinor).toBe(0);
    expect(d.series.reduce((s, x) => s + x.revenueMinor, 0)).toBe(0);
    expect(d.topProducts).toEqual([]);
  });
});
