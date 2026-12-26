import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { loadActor } from "@/server/auth/actor";
import { address, checkoutPayload, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";
import { addOfferToCart, addToCart, priceCart } from "@/server/services/cart";
import { placeOrder } from "@/server/services/checkout";
import { getOfferForParty, makeOffer, respondToOffer, expireStaleOffers, listVendorOffers } from "@/server/services/offers";
import { getBuyerOrder, getVendorOrder, listVendorOrders, transitionVendorOrder, decideRefund } from "@/server/services/orders";
import { createListing, getOwnListing, setListingStatus, updateListing } from "@/server/services/listings";
import { moderateListing, setVendorStatus } from "@/server/services/admin";
import { getListingBySlug } from "@/server/services/catalog";
import { getConversation, sendMessage } from "@/server/services/messaging";
import { requestPayout } from "@/server/services/payouts";
import { vendorBalances, platformTotals } from "@/server/services/ledger";
import { search } from "@/server/search";
import { toMinor } from "@/lib/money";
import { listingInput } from "@/schemas/listing";
import { cat } from "../support/factories";

beforeEach(async () => {
  await resetDb();
});

async function ledgerIsBalanced() {
  const groups = await db.ledgerEntry.groupBy({ by: ["txnGroupId"], _sum: { amount: true } });
  return groups.every((g) => toMinor(g._sum.amount ?? 0) === 0);
}

describe("vendor data isolation", () => {
  it("Vendor A cannot read or modify Vendor B's private records", async () => {
    const a = await makeVendor({ name: "Store A" });
    const b = await makeVendor({ name: "Store B" });
    const { listing } = await makeListing(b.vendor.id, { bargain: { min: "10000" } });

    await expect(getOwnListing(a.actor, listing.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setListingStatus(a.actor, listing.id, "PAUSED")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listVendorOffers(a.actor, b.vendor.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listVendorOrders(a.actor, b.vendor.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(requestPayout(a.actor, b.vendor.id, 200_000)).rejects.toMatchObject({ code: "FORBIDDEN" });

    // B's order is invisible to A
    const buyer = await makeUser();
    await addToCart(buyer, (await db.listingVariant.findFirstOrThrow({ where: { listingId: listing.id } })).id, 1);
    await placeOrder(buyer, checkoutPayload());
    const vo = await db.vendorOrder.findFirstOrThrow({ where: { vendorId: b.vendor.id } });
    await expect(getVendorOrder(a.actor, vo.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(transitionVendorOrder(a.actor, vo.id, "CONFIRMED")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("the public listing model never exposes the seller's private bargain thresholds", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id, { bargain: { min: "9999.00", autoAccept: "11500", autoReject: "7000" } });
    const detail = await getListingBySlug(listing.slug);
    const json = JSON.stringify(detail);
    expect(json).not.toContain("minAcceptable");
    expect(json).not.toContain("9999");
    expect(json).not.toContain("autoAcceptAt");
    expect(json).not.toContain("autoRejectBelow");
  });
});

describe("buyer data isolation", () => {
  it("Buyer A cannot access Buyer B's orders, offers or messages", async () => {
    const v = await makeVendor();
    const { listing, variant } = await makeListing(v.vendor.id, { bargain: { min: "10000" } });
    const buyerA = await makeUser(["shopper"], "Buyer A");
    const buyerB = await makeUser(["shopper"], "Buyer B");

    await addToCart(buyerB, variant.id, 1);
    const { orderId } = await placeOrder(buyerB, checkoutPayload());
    await expect(getBuyerOrder(buyerA, orderId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const vo = await db.vendorOrder.findFirstOrThrow({ where: { orderId } });
    await expect(transitionVendorOrder(buyerA, vo.id, "CANCELLED")).rejects.toMatchObject({ code: "NOT_FOUND" });

    const offer = await makeOffer(buyerB, { listingId: listing.id, amountMinor: 1_050_000 });
    await expect(getOfferForParty(buyerA, offer.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(respondToOffer(buyerA, offer.id, { type: "CANCEL" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(addOfferToCart(buyerA, offer.id)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const convo = await db.conversation.findFirstOrThrow({ where: { listingId: listing.id } });
    await expect(getConversation(buyerA, convo.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(sendMessage(buyerA, convo.id, "hello")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("bargaining engine", () => {
  it("full negotiation: offer → counter → accept → checkout at the agreed price, with history preserved", async () => {
    const v = await makeVendor();
    const { listing, variant } = await makeListing(v.vendor.id, { price: "12000", bargain: { min: "10000" } });
    const buyer = await makeUser();

    const offer = await makeOffer(buyer, { listingId: listing.id, amountMinor: 950_000 });
    expect(offer.status).toBe("PENDING");
    await respondToOffer(v.actor, offer.id, { type: "COUNTER", amount: 1_100_000 });
    await expect(respondToOffer(v.actor, offer.id, { type: "ACCEPT" })).rejects.toMatchObject({ code: "NOT_YOUR_TURN" });
    const accepted = await respondToOffer(buyer, offer.id, { type: "ACCEPT" });
    expect(accepted.status).toBe("ACCEPTED");
    expect(toMinor(accepted.currentAmount)).toBe(1_100_000);

    await addOfferToCart(buyer, offer.id);
    const cart = await priceCart(db, buyer.userId);
    expect(cart.groups[0].lines[0].unitMinor).toBe(1_100_000);

    const { orderId } = await placeOrder(buyer, checkoutPayload());
    const item = await db.orderItem.findFirstOrThrow({ where: { vendorOrder: { orderId } } });
    expect(toMinor(item.unitPrice)).toBe(1_100_000);
    expect(item.offerId).toBe(offer.id);
    expect((await db.offer.findUniqueOrThrow({ where: { id: offer.id } })).status).toBe("CONVERTED");

    const events = await db.offerEvent.findMany({ where: { offerId: offer.id }, orderBy: { createdAt: "asc" } });
    expect(events.map((e) => e.action)).toEqual(["OFFER", "COUNTER", "ACCEPT", "CONVERT"]);
    expect(events.map((e) => (e.newAmount ? toMinor(e.newAmount) : null))).toEqual([950_000, 1_100_000, 1_100_000, 1_100_000]);
    void variant;
  });

  it("a buyer cannot change an accepted bargain amount or reuse it", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id, { price: "12000", bargain: { min: "10000", autoAccept: "11000" } });
    const buyer = await makeUser();
    const offer = await makeOffer(buyer, { listingId: listing.id, amountMinor: 1_100_000 });
    expect(offer.status).toBe("ACCEPTED"); // auto-accepted
    await expect(respondToOffer(buyer, offer.id, { type: "COUNTER", amount: 900_000 })).rejects.toMatchObject({ code: "CLOSED" });
    await expect(respondToOffer(v.actor, offer.id, { type: "COUNTER", amount: 1_200_000 })).rejects.toMatchObject({ code: "CLOSED" });

    await addOfferToCart(buyer, offer.id);
    await placeOrder(buyer, checkoutPayload());
    // converted offers can't be checked out again
    await expect(addOfferToCart(buyer, offer.id)).rejects.toMatchObject({ code: "INVALID" });
  });

  it("another user can never use a private negotiated price", async () => {
    const v = await makeVendor();
    const { listing, variant } = await makeListing(v.vendor.id, { price: "12000", bargain: { min: "10000", autoAccept: "10500" } });
    const buyer = await makeUser();
    const other = await makeUser();
    const offer = await makeOffer(buyer, { listingId: listing.id, amountMinor: 1_050_000 });
    await expect(addOfferToCart(other, offer.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // even if a cart row pointing at the offer were forged, pricing ignores it for another user
    const otherCart = await db.cart.create({ data: { userId: other.userId } });
    await db.cartItem.create({ data: { cartId: otherCart.id, variantId: variant.id, quantity: 1, offerId: offer.id } });
    const priced = await priceCart(db, other.userId);
    expect(priced.groups[0].lines[0].unitMinor).toBe(1_200_000);
    expect(priced.hasIssues).toBe(true);
    await expect(placeOrder(other, checkoutPayload())).rejects.toMatchObject({ code: "INVALID" });
  });

  it("auto-rejects low offers without revealing thresholds and expires stale negotiations", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id, { price: "12000", bargain: { min: "10000", autoReject: "8000" } });
    const buyer = await makeUser();
    const low = await makeOffer(buyer, { listingId: listing.id, amountMinor: 500_000 });
    expect(low.status).toBe("REJECTED");
    const msgs = await db.message.findMany({ where: { conversation: { listingId: listing.id } } });
    expect(msgs.map((m) => m.body).join(" ")).not.toMatch(/8,?000|10,?000/);

    const offer = await makeOffer(buyer, { listingId: listing.id, amountMinor: 900_000 });
    await db.offer.update({ where: { id: offer.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await expireStaleOffers()).toBe(1);
    expect((await db.offer.findUniqueOrThrow({ where: { id: offer.id } })).status).toBe("EXPIRED");
  });

  it("sellers cannot bargain with themselves and offers at/above price are refused", async () => {
    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id, { price: "12000", bargain: { min: "10000" } });
    await expect(makeOffer(v.actor, { listingId: listing.id, amountMinor: 1_000_000 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const buyer = await makeUser();
    await expect(makeOffer(buyer, { listingId: listing.id, amountMinor: 1_200_000 })).rejects.toMatchObject({ code: "AT_OR_ABOVE_PRICE" });
  });
});

describe("checkout, commission and ledger", () => {
  it("computes commission server-side, balances the ledger and ignores client-sent prices", async () => {
    const v = await makeVendor();
    const { variant } = await makeListing(v.vendor.id, { price: "12000", stock: 3 });
    const buyer = await makeUser();
    await addToCart(buyer, variant.id, 2);
    // a tampered payload with price fields has no effect: the schema ignores unknown keys and prices come from the DB
    const { orderId } = await placeOrder(buyer, checkoutPayload("sandbox_card", { price: 1, grandTotal: 1, commission: 0 }));

    const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { vendorOrders: { include: { commission: true } } } });
    expect(toMinor(order.subtotal)).toBe(2_400_000);
    expect(toMinor(order.shippingTotal)).toBe(0); // free shipping over Rs 10,000
    const vo = order.vendorOrders[0];
    expect(toMinor(vo.commissionAmount)).toBe(192_000); // 8% global rule
    expect(toMinor(vo.sellerEarnings)).toBe(2_400_000 - 192_000);
    expect(vo.status).toBe("PAID");
    expect((await db.listingVariant.findUniqueOrThrow({ where: { id: variant.id } })).stock).toBe(1);
    expect(await ledgerIsBalanced()).toBe(true);
    expect((await vendorBalances(v.vendor.id)).pendingMinor).toBe(2_208_000);
    expect((await platformTotals()).commissionMinor).toBe(192_000);
  });

  it("a seller cannot increase an order amount after purchase", async () => {
    const v = await makeVendor();
    const { listing, variant } = await makeListing(v.vendor.id, { price: "5000" });
    const buyer = await makeUser();
    await addToCart(buyer, variant.id, 1);
    const { orderId } = await placeOrder(buyer, checkoutPayload());
    // seller raises the list price afterwards
    const input = listingInput.parse({
      kind: "PRODUCT", title: listing.title, description: listing.description, categoryId: cat("mens-clothing"), price: "99999",
      deliveryOptions: ["DELIVERY"], images: ["/demo/x.svg"], variants: [{ sku: "SKU-1", stock: 5 }],
    });
    await updateListing(v.actor, listing.id, input);
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { vendorOrders: { include: { items: true } } } });
    expect(toMinor(order.grandTotal)).toBe(500_000 + 25_000);
    expect(toMinor(order.vendorOrders[0].items[0].unitPrice)).toBe(500_000);
  });

  it("prevents overselling and honours idempotency", async () => {
    const v = await makeVendor();
    const { variant } = await makeListing(v.vendor.id, { stock: 1 });
    const a = await makeUser();
    const b = await makeUser();
    await addToCart(a, variant.id, 1);
    await addToCart(b, variant.id, 1);
    const payload = checkoutPayload();
    const first = await placeOrder(a, payload);
    const again = await placeOrder(a, payload); // retried submit
    expect(again.orderId).toBe(first.orderId);
    await expect(placeOrder(b, checkoutPayload())).rejects.toMatchObject({ code: "INVALID" });
    expect(await db.order.count()).toBe(1);
  });

  it("refunds reduce the seller's balance and reverse platform commission proportionally", async () => {
    const v = await makeVendor();
    const { variant } = await makeListing(v.vendor.id, { price: "20000" });
    const buyer = await makeUser();
    const admin = await makeUser(["admin"]);
    await addToCart(buyer, variant.id, 1);
    const { orderId } = await placeOrder(buyer, checkoutPayload());
    const vo = await db.vendorOrder.findFirstOrThrow({ where: { orderId } });

    for (const s of ["CONFIRMED", "PROCESSING", "READY_TO_SHIP"] as const) await transitionVendorOrder(v.actor, vo.id, s);
    await transitionVendorOrder(v.actor, vo.id, "SHIPPED", { trackingNumber: "TRK1" });
    await transitionVendorOrder(v.actor, vo.id, "DELIVERED");
    await transitionVendorOrder(buyer, vo.id, "RETURN_REQUESTED");
    await transitionVendorOrder(v.actor, vo.id, "RETURNED");
    const refund = await db.refund.findFirstOrThrow({ where: { vendorOrderId: vo.id } });
    await expect(decideRefund(v.actor, refund.id, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await decideRefund(admin, refund.id, true, 1_000_000); // half refund

    const commission = 160_000; // 8% of 20,000
    const reversal = 80_000;
    // REFUNDED is final, so what the seller keeps is released instead of staying pending for good
    expect(await vendorBalances(v.vendor.id)).toMatchObject({ pendingMinor: 0, availableMinor: 2_000_000 - commission - (1_000_000 - reversal) });
    expect((await platformTotals()).commissionMinor).toBe(commission - reversal);
    expect(await ledgerIsBalanced()).toBe(true);
    expect((await db.vendorOrder.findUniqueOrThrow({ where: { id: vo.id } })).status).toBe("REFUNDED");
  });

  it("completion releases earnings; payouts cannot exceed the available balance", async () => {
    const v = await makeVendor();
    const { variant } = await makeListing(v.vendor.id, { price: "10000" });
    const buyer = await makeUser();
    await addToCart(buyer, variant.id, 1);
    const { orderId } = await placeOrder(buyer, checkoutPayload());
    const vo = await db.vendorOrder.findFirstOrThrow({ where: { orderId } });
    await expect(requestPayout(v.actor, v.vendor.id, 500_000)).rejects.toMatchObject({ code: "INVALID" }); // still pending
    for (const s of ["CONFIRMED", "PROCESSING", "READY_TO_SHIP"] as const) await transitionVendorOrder(v.actor, vo.id, s);
    await transitionVendorOrder(v.actor, vo.id, "SHIPPED", { trackingNumber: "TRK2" });
    await transitionVendorOrder(v.actor, vo.id, "DELIVERED");
    await expect(transitionVendorOrder(v.actor, vo.id, "COMPLETED")).rejects.toMatchObject({ code: "INVALID" }); // buyer confirms, not seller
    await transitionVendorOrder(buyer, vo.id, "COMPLETED");
    const bal = await vendorBalances(v.vendor.id);
    expect(bal.availableMinor).toBe(1_000_000 - 80_000);
    await expect(requestPayout(v.actor, v.vendor.id, bal.availableMinor + 1)).rejects.toMatchObject({ code: "INVALID" });
    await requestPayout(v.actor, v.vendor.id, bal.availableMinor);
    expect((await vendorBalances(v.vendor.id)).availableMinor).toBe(0);
    expect(await ledgerIsBalanced()).toBe(true);
  });

  it("failed card payments cancel the order and restock", async () => {
    const v = await makeVendor();
    const { variant } = await makeListing(v.vendor.id, { stock: 2 });
    const buyer = await makeUser();
    await addToCart(buyer, variant.id, 2);
    await expect(placeOrder(buyer, checkoutPayload("sandbox_card", { paymentToken: "tok_decline" }))).rejects.toMatchObject({ code: "PAYMENT_FAILED" });
    expect((await db.listingVariant.findUniqueOrThrow({ where: { id: variant.id } })).stock).toBe(2);
    expect((await db.vendorOrder.findFirstOrThrow()).status).toBe("CANCELLED");
  });
});

describe("moderation & trust", () => {
  const baseInput = () =>
    listingInput.parse({
      kind: "PRODUCT", title: "Brand new headphones", description: "Wireless noise-cancelling headphones, sealed box.", categoryId: cat("audio"),
      price: "15000", deliveryOptions: ["DELIVERY"], images: ["/demo/x.svg"], variants: [{ sku: "HP-1", stock: 3 }],
    });

  it("suspended sellers cannot create active listings and lose live ones", async () => {
    const v = await makeVendor();
    const admin = await makeUser(["admin"]);
    const { listing } = await makeListing(v.vendor.id);
    await setVendorStatus(admin, v.vendor.id, "SUSPENDED", "Fraud investigation");
    expect((await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe("PAUSED");
    await expect(createListing(v.actor, v.vendor.id, baseInput())).rejects.toMatchObject({ code: "VENDOR_SUSPENDED" });
    await expect(setListingStatus(v.actor, listing.id, "ACTIVE")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await search.search({ sort: "recommended", page: 1 })).total).toBe(0);
  });

  it("unapproved products cannot bypass moderation", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    const created = await createListing(v.actor, v.vendor.id, baseInput());
    expect(created.status).toBe("PENDING_REVIEW");
    expect(await getListingBySlug(created.slug)).toBeNull();
    expect((await search.search({ sort: "recommended", page: 1 })).total).toBe(0);
    await expect(setListingStatus(v.actor, created.id, "ACTIVE")).rejects.toBeTruthy();
    const buyer = await makeUser();
    const variant = await db.listingVariant.findFirstOrThrow({ where: { listingId: created.id } });
    await expect(addToCart(buyer, variant.id, 1)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const moderator = await makeUser(["moderator"]);
    await moderateListing(moderator, created.id, "APPROVE");
    expect((await getListingBySlug(created.slug))?.listing.status).toBe("ACTIVE");
    // editing again sends it back to review
    await updateListing(v.actor, created.id, baseInput());
    expect((await db.listing.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("PENDING_REVIEW");
  });

  it("pending vendor applications can only save drafts; shoppers can't moderate", async () => {
    const v = await makeVendor({ status: "PENDING", verification: "UNVERIFIED" });
    const created = await createListing(v.actor, v.vendor.id, baseInput());
    expect(created.status).toBe("DRAFT");
    const shopper = await makeUser();
    await expect(moderateListing(shopper, created.id, "APPROVE")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setVendorStatus(shopper, v.vendor.id, "APPROVED")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("suspended users lose their actor (sessions are rejected)", async () => {
    const user = await makeUser();
    const admin = await makeUser(["admin"]);
    const { setUserStatus } = await import("@/server/services/admin");
    await setUserStatus(admin, user.userId, "SUSPENDED", "Abuse");
    expect(await loadActor(user.userId)).toBeNull();
    void address;
  });
});
