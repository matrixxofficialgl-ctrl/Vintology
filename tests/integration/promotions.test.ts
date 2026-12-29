import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { loadActor, type Actor } from "@/server/auth/actor";
import { cat, checkoutPayload, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";
import { acceptPromotion, adminPromotions, approvePromotion, cancelPromotion, categoryStores, endPromotion, homePlacements, listingPromotionStatus, requestPromotion, saveCampaign, savePlan, sellerPromotions, setPlanStatus, setPromotionSwitches, syncPromotions, verifyPromotionPayment } from "@/server/services/promotions";
import { setListingStatus } from "@/server/services/listings";
import { adminDashboard, adminWaiting, updateSetting } from "@/server/services/admin";
import { addToCart } from "@/server/services/cart";
import { placeOrder } from "@/server/services/checkout";
import { listStores } from "@/server/services/catalog";
import { search } from "@/server/search";
import { searchQuery } from "@/schemas/listing";
import type { PlacementType } from "@/generated/prisma/client";

const DAY = 86_400_000;
let owner: Actor;
let paid = 0;

beforeEach(async () => {
  await resetDb();
  owner = await makeUser(["super_admin"]);
});

const plan = (placements: PlacementType[] = ["PRODUCT_FEATURED"], more: { slots?: number; maxListings?: number; status?: "DRAFT" | "PUBLISHED"; price?: string } = {}) =>
  db.promotionPlan.create({ data: { key: randomUUID(), name: "Test plan", placements, durationDays: 7, price: more.price ?? "100.00", status: more.status ?? "PUBLISHED", slots: more.slots, maxListings: more.maxListings ?? 1 } });
const open = (payments = true) => setPromotionSwitches(owner, { enabled: true, payments, instructions: "Pay the test account." });
const ask = (a: Actor, vendorId: string, planId: string, listingIds: string[] = [], more: object = {}) => requestPromotion(a, vendorId, { planId, listingIds, idempotencyKey: randomUUID(), ...more });
const pay = (id: string, amount = "100", reference = `REF-${++paid}`) => verifyPromotionPayment(owner, id, { method: "Bank transfer", reference, amount });
async function run(id: string, startsAt?: Date, campaignId?: string) {
  await acceptPromotion(owner, id);
  await pay(id);
  await approvePromotion(owner, id, { startsAt, campaignId });
}
const status = async (id: string) => (await db.promotionRequest.findUniqueOrThrow({ where: { id } })).status;
const until = async (id: string) => (await db.listing.findUniqueOrThrow({ where: { id } })).featuredUntil;

describe("switched off (the default)", () => {
  it("offers sellers nothing, shows no price and refuses requests", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    const seen = await sellerPromotions(v.actor, v.vendor.id);
    expect(seen).toMatchObject({ enabled: false, plans: [] });
    expect(JSON.stringify(seen)).not.toContain("100");
    await expect(ask(v.actor, v.vendor.id, p.id, [listing.id])).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await listingPromotionStatus(v.actor, v.vendor.id, [listing.id])).toBeNull();
    expect(await homePlacements()).toEqual({ products: [], stores: [], campaigns: [] });
  });

  it("only a Super Admin can switch it on or publish a price, and not without a published plan", async () => {
    const admin = await makeUser(["admin"]);
    const p = await plan(["PRODUCT_FEATURED"], { status: "DRAFT" });
    await expect(setPromotionSwitches(admin, { enabled: true, payments: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setPlanStatus(admin, p.id, "PUBLISHED")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setPromotionSwitches(owner, { enabled: true, payments: false })).rejects.toMatchObject({ code: "INVALID" });
    await expect(setPromotionSwitches(owner, { enabled: false, payments: true })).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateSetting(admin, "promotions.enabled", true)).rejects.toMatchObject({ code: "INVALID" });
    await setPlanStatus(owner, p.id, "PUBLISHED");
    await open();
    expect(await db.auditLog.count({ where: { entityId: "promotions.enabled" } })).toBe(1);
  });

  it("stops showing running promotions the moment it is switched off", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan(["PRODUCT_FEATURED", "PRODUCT_HOMEPAGE"]);
    await open();
    const r = await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    await run(r.id);
    expect((await homePlacements()).products.map((l) => l.id)).toEqual([listing.id]);
    await setPromotionSwitches(owner, { enabled: false, payments: false });
    expect((await homePlacements()).products).toEqual([]);
    expect(await until(listing.id)).toBeNull();
    await endPromotion(owner, r.id, "Module closed."); // still possible while off
  });
});

describe("payments switched off", () => {
  it("leaves every request at “requested”; nothing can be paid or approved", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    await open(false);
    const r = await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    await expect(acceptPromotion(owner, r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(pay(r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(approvePromotion(owner, r.id, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await status(r.id)).toBe("REQUESTED");
  });

  it("the database itself refuses an approved promotion without a verified payment", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    await open(false);
    const r = await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    await expect(db.promotionRequest.update({ where: { id: r.id }, data: { status: "ACTIVE", startsAt: new Date(), endsAt: new Date(Date.now() + DAY) } })).rejects.toThrow();
    await expect(db.promotionEvent.updateMany({ data: { note: "changed" } })).rejects.toThrow();
  });
});

describe("requests", () => {
  it("only for the seller's own live listings, approved sellers, and published plans", async () => {
    const a = await makeVendor({ name: "A" });
    const b = await makeVendor({ name: "B" });
    const mine = (await makeListing(a.vendor.id)).listing;
    const theirs = (await makeListing(b.vendor.id)).listing;
    const waiting = (await makeListing(a.vendor.id, { status: "PENDING_REVIEW" })).listing;
    const p = await plan();
    const draft = await plan(["PRODUCT_FEATURED"], { status: "DRAFT" });
    await open();
    await expect(ask(a.actor, b.vendor.id, p.id, [theirs.id])).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(ask(a.actor, a.vendor.id, p.id, [theirs.id])).rejects.toMatchObject({ code: "INVALID" });
    await expect(ask(a.actor, a.vendor.id, p.id, [waiting.id])).rejects.toMatchObject({ code: "INVALID" });
    await expect(ask(a.actor, a.vendor.id, p.id, [])).rejects.toMatchObject({ code: "INVALID" });
    await expect(ask(a.actor, a.vendor.id, draft.id, [mine.id])).rejects.toMatchObject({ code: "INVALID" });
    const pending = await makeVendor({ status: "PENDING" });
    const l = (await makeListing(pending.vendor.id)).listing;
    await expect(ask(pending.actor, pending.vendor.id, p.id, [l.id])).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(sellerPromotions(a.actor, b.vendor.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listingPromotionStatus(a.actor, b.vendor.id, [theirs.id])).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("limits the number of listings, and store plans to stores", async () => {
    const v = await makeVendor();
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await makeListing(v.vendor.id)).listing.id);
    const two = await plan(["PRODUCT_FEATURED"], { maxListings: 2 });
    const store = await plan(["STORE_FEATURED"]);
    const category = await plan(["STORE_CATEGORY"]);
    await open();
    await expect(ask(v.actor, v.vendor.id, two.id, ids)).rejects.toMatchObject({ code: "INVALID" });
    await ask(v.actor, v.vendor.id, two.id, ids.slice(0, 2));
    await expect(ask(v.actor, v.vendor.id, category.id)).rejects.toMatchObject({ code: "INVALID" });
    const person = await makeVendor({ type: "INDIVIDUAL" });
    await expect(ask(person.actor, person.vendor.id, store.id)).rejects.toMatchObject({ code: "INVALID" });
  });

  it("a double click makes one request, and the same product can't be booked twice", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    await open();
    const idempotencyKey = randomUUID();
    const twice = await Promise.all([1, 2].map(() => ask(v.actor, v.vendor.id, p.id, [listing.id], { idempotencyKey })));
    expect(twice[0].id).toBe(twice[1].id);
    await expect(ask(v.actor, v.vendor.id, p.id, [listing.id])).rejects.toMatchObject({ code: "CONFLICT" });
    await cancelPromotion(v.actor, twice[0].id);
    await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    expect(await db.promotionRequest.count()).toBe(2);
  });

  it("keeps the price it was requested at", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    await open();
    const r = await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    await savePlan(owner, p.id, { name: "New name", placements: ["PRODUCT_FEATURED"], durationDays: 3, maxListings: 1, slots: "", price: "500" });
    await acceptPromotion(owner, r.id);
    await expect(pay(r.id, "500")).rejects.toMatchObject({ code: "INVALID" });
    await pay(r.id, "100");
    expect(await db.promotionRequest.findUnique({ where: { id: r.id } })).toMatchObject({ planName: "Test plan", durationDays: 7 });
  });
});

describe("staff steps", () => {
  it("runs request → payment → approval → active → expired, with history, notices and views", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const other = (await makeListing(v.vendor.id)).listing;
    await db.listing.update({ where: { id: listing.id }, data: { viewCount: 10 } });
    const before = (await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).updatedAt;
    const p = await plan();
    await open();
    const r = await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    expect((await adminWaiting({ ...owner }))["/admin/promotions"]).toBe(1);
    await expect(approvePromotion(owner, r.id, {})).rejects.toMatchObject({ code: "CONFLICT" });
    await run(r.id);
    expect(await status(r.id)).toBe("ACTIVE");
    expect((await listingPromotionStatus(v.actor, v.vendor.id, [listing.id, other.id]))!.get(listing.id)).toBe("ACTIVE");
    const found = await search.search(searchQuery.parse({}));
    expect(found.items[0].id).toBe(listing.id);
    expect(found.items[1].featuredUntil).toBeNull();
    expect((await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).updatedAt).toEqual(before);

    await db.listing.update({ where: { id: listing.id }, data: { viewCount: 25 } });
    expect((await sellerPromotions(v.actor, v.vendor.id)).requests[0].views).toBe(15);
    expect(await syncPromotions(new Date(Date.now() + 6 * DAY))).toBe(0);
    expect(await syncPromotions(new Date(Date.now() + 8 * DAY))).toBe(1);
    await db.listing.update({ where: { id: listing.id }, data: { viewCount: 99 } });
    expect(await status(r.id)).toBe("EXPIRED");
    expect(await until(listing.id)).toBeNull();
    const mine = (await sellerPromotions(v.actor, v.vendor.id)).requests[0];
    expect(mine.views).toBe(15);
    expect((await db.promotionEvent.findMany({ where: { requestId: r.id }, orderBy: { createdAt: "asc" } })).map((e) => e.toStatus)).toEqual(["REQUESTED", "AWAITING_PAYMENT", "PAYMENT_VERIFIED", "APPROVED", "ACTIVE", "EXPIRED"]);
    expect(await db.notification.count({ where: { userId: v.actor.userId, category: "PROMOTION" } })).toBe(5);
    expect(await db.auditLog.count({ where: { entityId: r.id } })).toBe(3);
    const dash = await adminDashboard(owner);
    expect(dash.promotionPaid).toEqual({ minor: 10_000, count: 1 });
    await ask(v.actor, v.vendor.id, p.id, [listing.id]); // free to book again
  });

  it("each step needs the right permission, and never the seller", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    await open();
    const r = await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    const buyer = await makeUser();
    const other = await makeVendor();
    for (const who of [v.actor, buyer]) {
      await expect(adminPromotions(who)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(acceptPromotion(who, r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(verifyPromotionPayment(who, r.id, { method: "Bank", reference: "X-123", amount: "100" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(approvePromotion(who, r.id, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(endPromotion(who, r.id, "Because I can.")).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(saveCampaign(who, null, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(cancelPromotion(other.actor, r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    // marketing staff without finance access can't confirm money
    const marketing = { ...owner, permissions: new Set(["marketing.manage"]) } as Actor;
    await acceptPromotion(marketing, r.id);
    await expect(verifyPromotionPayment(marketing, r.id, { method: "Bank", reference: "X-123", amount: "100" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await adminPromotions(marketing)).paid).toBeNull();
  });

  it("staff can't decide on their own store", async () => {
    const v = await makeVendor();
    const role = await db.role.findUniqueOrThrow({ where: { key: "super_admin" } });
    await db.userRole.create({ data: { userId: v.actor.userId, roleId: role.id } });
    const both = (await loadActor(v.actor.userId))!;
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    await open();
    const r = await ask(both, v.vendor.id, p.id, [listing.id]);
    await expect(acceptPromotion(both, r.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("a payment reference works once", async () => {
    const v = await makeVendor();
    const p = await plan();
    await open();
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const r = await ask(v.actor, v.vendor.id, p.id, [(await makeListing(v.vendor.id)).listing.id]);
      await acceptPromotion(owner, r.id);
      ids.push(r.id);
    }
    await pay(ids[0], "100", "abc-1");
    await expect(pay(ids[1], "100", "ABC-1")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("two approvals can't take the last place, and later dates are still free", async () => {
    const v = await makeVendor();
    const p = await plan(["PRODUCT_FEATURED"], { slots: 1 });
    await open();
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const r = await ask(v.actor, v.vendor.id, p.id, [(await makeListing(v.vendor.id)).listing.id]);
      await acceptPromotion(owner, r.id);
      await pay(r.id);
      ids.push(r.id);
    }
    const results = await Promise.allSettled(ids.map((id) => approvePromotion(owner, id, {})));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const left = ids[results.findIndex((r) => r.status === "rejected")];
    await approvePromotion(owner, left, { startsAt: new Date(Date.now() + 8 * DAY) });
    expect(await status(left)).toBe("APPROVED");
  });

  it("rejecting or stopping needs a reason, which the seller sees", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    await open();
    const first = await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    await expect(endPromotion(owner, first.id, " ")).rejects.toMatchObject({ code: "INVALID" });
    await endPromotion(owner, first.id, "Photos are too dark.");
    expect((await sellerPromotions(v.actor, v.vendor.id)).requests[0]).toMatchObject({ status: "REJECTED", decisionNote: "Photos are too dark." });
    const second = await ask(v.actor, v.vendor.id, p.id, [listing.id]);
    await run(second.id);
    await expect(cancelPromotion(v.actor, second.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await endPromotion(owner, second.id, "Listing breaks the rules.");
    expect(await status(second.id)).toBe("CANCELLED");
    expect(await until(listing.id)).toBeNull();
  });
});

describe("what the public sees", () => {
  it("hides a promoted listing that is paused, and one that hasn't started or has ended", async () => {
    const v = await makeVendor();
    const p = await plan(["PRODUCT_HOMEPAGE"]);
    await open();
    const now = (await makeListing(v.vendor.id)).listing;
    const later = (await makeListing(v.vendor.id)).listing;
    await run((await ask(v.actor, v.vendor.id, p.id, [now.id])).id);
    await run((await ask(v.actor, v.vendor.id, p.id, [later.id])).id, new Date(Date.now() + 2 * DAY));
    expect((await homePlacements()).products.map((l) => l.id)).toEqual([now.id]);
    // past the end, before the job has run
    expect((await homePlacements(new Date(Date.now() + 8 * DAY))).products).toEqual([]);
    await setListingStatus(v.actor, now.id, "PAUSED");
    expect((await homePlacements()).products).toEqual([]);
  });

  it("puts stores in the stores list, the homepage and only the chosen category", async () => {
    const plain = await makeVendor({ name: "Plain" });
    await db.store.updateMany({ where: { vendorId: plain.vendor.id }, data: { followersCount: 50 } });
    const v = await makeVendor({ name: "Promoted" });
    const p = await plan(["STORE_FEATURED", "STORE_HOMEPAGE", "STORE_CATEGORY"]);
    await open();
    await run((await ask(v.actor, v.vendor.id, p.id, [], { categoryId: cat("electronics") })).id);
    expect((await listStores()).stores[0].name).toBe("Promoted");
    expect((await homePlacements()).stores.map((s) => s.name)).toEqual(["Promoted"]);
    expect((await categoryStores(cat("electronics"))).map((s) => s.name)).toEqual(["Promoted"]);
    const elsewhere = await db.category.findFirstOrThrow({ where: { id: { not: cat("electronics") } } });
    expect(await categoryStores(elsewhere.id)).toEqual([]);
  });

  it("shows a campaign only during its dates and when it has listings", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id);
    const p = await plan();
    await open();
    await expect(saveCampaign(owner, null, { title: "Eid", startsAt: new Date(), endsAt: new Date(Date.now() - DAY), isActive: true })).rejects.toThrow();
    await saveCampaign(owner, null, { title: "Eid", startsAt: new Date(Date.now() - DAY), endsAt: new Date(Date.now() + 2 * DAY), isActive: true });
    const c = await db.promotionCampaign.findFirstOrThrow();
    expect((await homePlacements()).campaigns).toEqual([]);
    await run((await ask(v.actor, v.vendor.id, p.id, [listing.id])).id, undefined, c.id);
    expect((await homePlacements()).campaigns.map((x) => [x.title, x.items.length])).toEqual([["Eid", 1]]);
    expect((await homePlacements(new Date(Date.now() + 3 * DAY))).campaigns).toEqual([]);
  });
});

describe("commission switch", () => {
  it("charges nothing unless the owner has turned commission on", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id, { price: "12000.00" });
    const variant = await db.listingVariant.findFirstOrThrow({ where: { listingId: listing.id } });
    const sale = async () => {
      const buyer = await makeUser();
      await addToCart(buyer, variant.id, 1);
      await placeOrder(buyer, checkoutPayload());
      return Number((await db.vendorOrder.findFirstOrThrow({ orderBy: { createdAt: "desc" } })).commissionAmount);
    };
    expect(await sale()).toBeGreaterThan(0); // the test database starts with it on
    await db.platformSetting.deleteMany({ where: { key: "monetisation.commissions" } });
    expect(await sale()).toBe(0);
  });
});
