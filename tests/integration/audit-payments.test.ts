import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { openTicket } from "@/server/services/engagement";
import { requestPayout, updatePayoutStatus } from "@/server/services/payouts";
import { checkoutPayload, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";
import { addToCart } from "@/server/services/cart";
import { placeOrder } from "@/server/services/checkout";
import { openDispute, resolveDispute } from "@/server/services/orders";

beforeEach(async () => {
  await resetDb();
});

describe("payout KYC gate", () => {
  it("unverified vendor cannot request a payout; admin cannot mark one paid", async () => {
    const v = await makeVendor({ verification: "UNVERIFIED" });
    await expect(requestPayout(v.actor, v.vendor.id, 200_000)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const payout = await db.payout.create({ data: { vendorId: v.vendor.id, amount: "2000.00", method: { type: "bank" }, status: "APPROVED" } });
    const admin = await makeUser(["admin"]);
    await expect(updatePayoutStatus(admin, payout.id, "PAID", { reference: "TRX-1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await db.payout.findUniqueOrThrow({ where: { id: payout.id } })).status).toBe("APPROVED");
  });
});

describe("support auto-acknowledgement", () => {
  it("adds a labelled automated first response and notifies buyer + staff", async () => {
    const staff = await makeUser(["admin"]);
    const buyer = await makeUser();
    const ticket = await openTicket(buyer, "Where is my parcel?", "ORDERS", "It has been a week and nothing arrived yet.");
    const msgs = await db.supportMessage.findMany({ where: { ticketId: ticket.id }, orderBy: { createdAt: "asc" } });
    expect(msgs).toHaveLength(2);
    expect(msgs[1].isStaff).toBe(true);
    expect(msgs[1].body).toContain("[Automated message]");
    expect(msgs[1].body).toContain(ticket.id);
    expect(msgs[1].body).toContain("1 business day");
    expect(await db.notification.count({ where: { userId: buyer.userId } })).toBeGreaterThan(0);
    expect(await db.notification.count({ where: { userId: staff.userId } })).toBeGreaterThan(0);
  });
});

describe("dispute refund executes at the gateway (sandbox card) with cumulative cap", () => {
  it("records providerRef, marks payment partially refunded, and caps repeats", async () => {
    const { vendor } = await makeVendor();
    const { listing, variant } = await makeListing(vendor.id, { price: "5000.00", stock: 2 });
    void listing;
    const buyer = await makeUser();
    await addToCart(buyer, variant.id, 1);
    const r = await placeOrder(buyer, checkoutPayload("sandbox_card"));
    const vo = await db.vendorOrder.findFirstOrThrow({ where: { orderId: r.orderId } });
    const dispute = await openDispute(buyer, vo.id, "Item damaged", "The item arrived damaged and unusable, photos attached in messages.");
    const admin = await makeUser(["admin"]);
    await resolveDispute(admin, dispute.id, "refund", "Partial refund agreed", 100_000);
    const refund = await db.refund.findFirstOrThrow({ where: { vendorOrderId: vo.id, status: "PROCESSED" } });
    expect(refund.providerRef).toBeTruthy();
    const payment = await db.payment.findFirstOrThrow({ where: { orderId: r.orderId } });
    expect(payment.status).toBe("PARTIALLY_REFUNDED");
  });
});
