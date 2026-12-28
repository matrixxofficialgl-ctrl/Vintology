import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { availablePaymentMethods } from "@/server/payments";
import { verifySafepaySignature } from "@/server/payments/safepay";
import { addToCart } from "@/server/services/cart";
import { placeOrder } from "@/server/services/checkout";
import {
  checkoutRedirectFor,
  expireUnpaidOrders,
  handlePaymentWebhook,
  paymentStatusForBuyer,
  paymentsOverview,
  reconcilePendingPayments,
  resolvePaymentReview,
  retryHostedPayment,
} from "@/server/services/payments";
import { checkoutPayload, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";

/**
 * Safepay flows, driven through the real adapter against a fake Safepay API
 * (global fetch is stubbed). Nothing here talks to the network.
 */

const SECRET = "whsec_test_current";
type Tracker = { state: string; amount: number; currency: string };
const gateway = { trackers: new Map<string, Tracker>(), down: false, sessions: 0 };

function fakeSafepay(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input));
  if (!url.hostname.endsWith("getsafepay.com")) throw new Error(`unexpected fetch ${url.hostname}`);
  if (gateway.down) return Promise.reject(new Error("connect ECONNREFUSED"));
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  if (new Headers(init?.headers).get("x-sfpy-merchant-secret") !== "sec_test") return json({ status: { errors: ["auth"] } }, 401);
  if (url.pathname === "/order/payments/v3/" && init?.method === "POST") {
    const b = JSON.parse(String(init.body)) as { amount: number; currency: string; merchant_api_key: string };
    if (b.merchant_api_key !== "pub_test") return json({}, 400);
    const token = `track_${randomUUID()}`;
    gateway.sessions++;
    gateway.trackers.set(token, { state: "TRACKER_STARTED", amount: b.amount, currency: b.currency });
    return json({ data: { tracker: { token, state: "TRACKER_STARTED" } } });
  }
  if (url.pathname === "/client/passport/v1/token") return json({ data: "tbt_test" });
  const m = url.pathname.match(/^\/reporter\/api\/v1\/payments\/(.+)$/);
  if (m) {
    const t = gateway.trackers.get(decodeURIComponent(m[1]));
    if (!t) return json({}, 404);
    return json({ data: { tracker: { token: m[1], state: t.state, purchase_totals: { quote_amount: { amount: t.amount, currency: t.currency } } } } });
  }
  return json({}, 404);
}

const sign = (body: string, secret = SECRET, algo: "sha512" | "sha256" = "sha512") => createHmac(algo, secret).update(body).digest("hex");
function webhook(type: string, tracker: string, extra: Record<string, unknown> = {}, eventId = `evt_${randomUUID()}`) {
  const body = JSON.stringify({ token: eventId, type, data: { tracker, state: gateway.trackers.get(tracker)?.state, amount: gateway.trackers.get(tracker)?.amount, currency: "PKR", ...extra } });
  return { body, eventId, headers: new Headers({ "x-sfpy-signature": sign(body) }) };
}
const deliver = (w: { body: string; headers: Headers }) => handlePaymentWebhook("safepay", w.body, w.headers);

beforeEach(async () => {
  await resetDb();
  gateway.trackers.clear();
  gateway.down = false;
  gateway.sessions = 0;
  vi.stubEnv("SAFEPAY_ENV", "sandbox");
  vi.stubEnv("SAFEPAY_API_KEY", "pub_test");
  vi.stubEnv("SAFEPAY_SECRET_KEY", "sec_test");
  vi.stubEnv("SAFEPAY_WEBHOOK_SECRET", SECRET);
  vi.stubGlobal("fetch", vi.fn(fakeSafepay));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function hostedOrder(opts: { stock?: number } = {}) {
  const { vendor, actor: seller } = await makeVendor();
  const { listing, variant } = await makeListing(vendor.id, { price: "5000.00", stock: opts.stock ?? 3 });
  const buyer = await makeUser();
  await addToCart(buyer, variant.id, 1);
  const r = await placeOrder(buyer, checkoutPayload("safepay"));
  const payment = await db.payment.findFirstOrThrow({ where: { orderId: r.orderId } });
  return { ...r, buyer, seller, vendor, listing, variant, payment, tracker: payment.providerRef! };
}
const voStatuses = async (orderId: string) => (await db.vendorOrder.findMany({ where: { orderId } })).map((v) => v.status);
async function saleEntries(orderId: string) {
  const ids = (await db.vendorOrder.findMany({ where: { orderId }, select: { id: true } })).map((v) => v.id);
  return db.ledgerEntry.count({ where: { entryType: "SALE", refType: "vendor_order", refId: { in: ids } } });
}

describe("Safepay webhook signatures", () => {
  const body = '{"token":"evt_1","type":"payment.succeeded"}';
  it("accepts SHA-512 and SHA-256 HMACs of the raw body, including the previous secret during rotation", () => {
    expect(verifySafepaySignature(body, sign(body), [SECRET])).toBe(true);
    expect(verifySafepaySignature(body, sign(body, SECRET, "sha256"), [SECRET])).toBe(true);
    expect(verifySafepaySignature(body, sign(body, "old"), [SECRET, "old"])).toBe(true);
    expect(verifySafepaySignature(body, sign(body).toUpperCase(), [SECRET])).toBe(true);
  });
  it("rejects wrong secrets, tampered bodies and malformed signatures", () => {
    expect(verifySafepaySignature(body, sign(body, "nope"), [SECRET])).toBe(false);
    expect(verifySafepaySignature(body + " ", sign(body), [SECRET])).toBe(false);
    expect(verifySafepaySignature(body, null, [SECRET])).toBe(false);
    expect(verifySafepaySignature(body, "zz", [SECRET])).toBe(false);
    expect(verifySafepaySignature(body, sign(body).slice(0, 100), [SECRET])).toBe(false);
    expect(verifySafepaySignature(body, sign(body), [])).toBe(false);
  });
});

describe("hosted checkout", () => {
  it("is hidden and refused until all credentials are set", async () => {
    vi.stubEnv("SAFEPAY_WEBHOOK_SECRET", "");
    expect(availablePaymentMethods().map((m) => m.key)).not.toContain("safepay");
    const { vendor } = await makeVendor();
    const { variant } = await makeListing(vendor.id);
    const buyer = await makeUser();
    await addToCart(buyer, variant.id, 1);
    await expect(placeOrder(buyer, checkoutPayload("safepay"))).rejects.toMatchObject({ code: "INVALID" });
    vi.stubEnv("SAFEPAY_WEBHOOK_SECRET", SECRET);
    expect(availablePaymentMethods().find((m) => m.key === "safepay")).toMatchObject({ hosted: true });
  });

  it("reserves stock, opens a Safepay session for the exact total and tells sellers nothing until paid", async () => {
    const o = await hostedOrder({ stock: 3 });
    expect(o.next).toBe(`/pay/${o.orderId}`);
    expect(o.payment).toMatchObject({ status: "PENDING", provider: "safepay" });
    const order = await db.order.findUniqueOrThrow({ where: { id: o.orderId } });
    expect(gateway.trackers.get(o.tracker)).toMatchObject({ amount: Math.round(Number(order.grandTotal) * 100), currency: "PKR" });
    expect((await db.listingVariant.findUniqueOrThrow({ where: { id: o.variant.id } })).stock).toBe(2);
    expect(await voStatuses(o.orderId)).toEqual(["PENDING_PAYMENT"]);
    expect(await db.notification.count({ where: { userId: o.seller.userId } })).toBe(0);

    const url = new URL((await checkoutRedirectFor(o.buyer, o.orderId))!);
    expect(url.hostname).toBe("sandbox.api.getsafepay.com");
    expect(url.searchParams.get("tracker")).toBe(o.tracker);
    expect(url.searchParams.get("redirect_url")).toBe(`http://localhost:3000/checkout/payment/${o.orderId}`);
    expect(await checkoutRedirectFor(await makeUser(), o.orderId)).toBeNull(); // someone else's order
  });

  it("never treats the shopper coming back as payment: only the gateway's own record counts", async () => {
    const o = await hostedOrder();
    const s = await paymentStatusForBuyer(o.buyer, o.orderId, { reconcile: true });
    expect(s.state).toBe("WAITING");
    expect(await voStatuses(o.orderId)).toEqual(["PENDING_PAYMENT"]);

    gateway.trackers.get(o.tracker)!.state = "TRACKER_ENDED";
    await db.payment.update({ where: { id: o.payment.id }, data: { lastCheckedAt: null } });
    expect((await paymentStatusForBuyer(o.buyer, o.orderId, { reconcile: true })).state).toBe("PAID");
    expect(await voStatuses(o.orderId)).toEqual(["PAID"]);
  });

  it("keeps the order open when Safepay can't be reached, and lets the buyer retry", async () => {
    gateway.down = true;
    const { vendor } = await makeVendor();
    const { variant } = await makeListing(vendor.id);
    const buyer = await makeUser();
    await addToCart(buyer, variant.id, 1);
    const r = await placeOrder(buyer, checkoutPayload("safepay"));
    expect(r.next).toBe(`/checkout/payment/${r.orderId}`);
    expect(await db.payment.findFirstOrThrow({ where: { orderId: r.orderId } })).toMatchObject({ status: "FAILED", failureCode: "gateway_unavailable" });
    expect(await paymentStatusForBuyer(buyer, r.orderId)).toMatchObject({ state: "RETRY", canRetry: true });
    await expect(retryHostedPayment(buyer, r.orderId)).rejects.toMatchObject({ code: "PAYMENT_UNAVAILABLE" });
    gateway.down = false;
    const url = await retryHostedPayment(buyer, r.orderId);
    expect(url).toContain("sandbox.api.getsafepay.com");
    expect(await paymentStatusForBuyer(buyer, r.orderId)).toMatchObject({ state: "WAITING" });
  });
});

describe("Safepay webhooks", () => {
  it("rejects unsigned or forged webhooks without storing anything", async () => {
    const o = await hostedOrder();
    gateway.trackers.get(o.tracker)!.state = "TRACKER_ENDED";
    const w = webhook("payment.succeeded", o.tracker);
    expect((await handlePaymentWebhook("safepay", w.body, new Headers())).status).toBe(401);
    expect((await handlePaymentWebhook("safepay", w.body, new Headers({ "x-sfpy-signature": sign(w.body, "guess") }))).status).toBe(401);
    expect((await handlePaymentWebhook("nope", w.body, w.headers)).status).toBe(404);
    expect(await db.paymentEvent.count()).toBe(0);
    expect(await voStatuses(o.orderId)).toEqual(["PENDING_PAYMENT"]);
  });

  it("marks the order paid exactly once, however often the webhook is delivered (scenario 11)", async () => {
    const o = await hostedOrder();
    gateway.trackers.get(o.tracker)!.state = "TRACKER_ENDED";
    const w = webhook("payment.succeeded", o.tracker);
    expect((await deliver(w)).status).toBe(200);
    const again = await Promise.all([deliver(w), deliver(w), deliver(w)]);
    expect(again.every((r) => r.status === 200)).toBe(true);
    // a second, different event id for the same payment changes nothing either
    expect((await deliver(webhook("payment.succeeded", o.tracker))).status).toBe(200);

    expect(await voStatuses(o.orderId)).toEqual(["PAID"]);
    expect(await saleEntries(o.orderId)).toBeGreaterThan(0);
    const sales = await saleEntries(o.orderId);
    await deliver(w);
    expect(await saleEntries(o.orderId)).toBe(sales);
    expect(await db.paymentEvent.count({ where: { eventId: w.eventId } })).toBe(1);
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ status: "CAPTURED", needsReview: false });
    expect(await db.notification.count({ where: { userId: o.seller.userId, title: "New paid order" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "payment.captured", entityId: o.payment.id } })).toBe(1);
  });

  it("ignores a correctly signed 'succeeded' event when Safepay's own record says otherwise", async () => {
    const o = await hostedOrder(); // tracker still TRACKER_STARTED
    expect((await deliver(webhook("payment.succeeded", o.tracker))).status).toBe(200);
    expect(await voStatuses(o.orderId)).toEqual(["PENDING_PAYMENT"]);
    expect(await db.paymentEvent.findFirstOrThrow()).toMatchObject({ status: "IGNORED" });
  });

  it("holds a payment for review when the paid amount or currency doesn't match", async () => {
    const o = await hostedOrder();
    Object.assign(gateway.trackers.get(o.tracker)!, { state: "TRACKER_ENDED", amount: 100 });
    await deliver(webhook("payment.succeeded", o.tracker));
    expect(await voStatuses(o.orderId)).toEqual(["PENDING_PAYMENT"]);
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ needsReview: true, failureCode: "amount_mismatch" });
    expect(await db.auditLog.count({ where: { action: "payment.amount_mismatch" } })).toBe(1);
  });

  it("records a failed attempt and lets the buyer pay with a new session", async () => {
    const o = await hostedOrder();
    gateway.trackers.get(o.tracker)!.state = "TRACKER_CANCELLED";
    await deliver(webhook("payment.failed", o.tracker));
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ status: "FAILED", failureCode: "declined" });
    expect(await paymentStatusForBuyer(o.buyer, o.orderId)).toMatchObject({ state: "RETRY", canRetry: true });

    await retryHostedPayment(o.buyer, o.orderId);
    const second = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId, status: "PENDING" } });
    expect(second.providerRef).not.toBe(o.tracker);
    gateway.trackers.get(second.providerRef!)!.state = "TRACKER_ENDED";
    await deliver(webhook("payment.succeeded", second.providerRef!));
    expect(await voStatuses(o.orderId)).toEqual(["PAID"]);
    await expect(retryHostedPayment(o.buyer, o.orderId)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("flags a second successful charge on an already-paid order for refund", async () => {
    const o = await hostedOrder();
    // buyer opened two sessions (e.g. two tabs) and paid both
    await db.payment.update({ where: { id: o.payment.id }, data: { status: "FAILED" } });
    await retryHostedPayment(o.buyer, o.orderId);
    await db.payment.update({ where: { id: o.payment.id }, data: { status: "PENDING" } });
    const second = await db.payment.findFirstOrThrow({ where: { orderId: o.orderId, NOT: { id: o.payment.id } } });
    for (const t of [o.tracker, second.providerRef!]) {
      gateway.trackers.get(t)!.state = "TRACKER_ENDED";
      await deliver(webhook("payment.succeeded", t));
    }
    expect(await voStatuses(o.orderId)).toEqual(["PAID"]);
    expect(await db.payment.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: "CAPTURED", needsReview: true, failureCode: "duplicate_charge" });
    const admin = await makeUser(["admin"]);
    expect((await paymentsOverview(admin)).review.map((p) => p.id)).toEqual([second.id]);
  });
});

describe("payments that were already settled", () => {
  async function paidOrder() {
    const o = await hostedOrder();
    gateway.trackers.get(o.tracker)!.state = "TRACKER_ENDED";
    await deliver(webhook("payment.succeeded", o.tracker));
    return o;
  }

  it.each(["REFUNDED", "PARTIALLY_REFUNDED"] as const)("a repeated success webhook doesn't undo a %s payment", async (status) => {
    const o = await paidOrder();
    await db.payment.update({ where: { id: o.payment.id }, data: { status } });
    await deliver(webhook("payment.succeeded", o.tracker)); // new event id, same payment
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ status, needsReview: false, failureCode: null });
  });

  it("a second charge is still a duplicate when the first one was partly refunded", async () => {
    const o = await paidOrder();
    await db.payment.update({ where: { id: o.payment.id }, data: { status: "PARTIALLY_REFUNDED" } });
    const second = await db.payment.create({ data: { orderId: o.orderId, provider: "safepay", amount: o.payment.amount, currency: o.payment.currency, providerRef: "track_second" } });
    gateway.trackers.set("track_second", { ...gateway.trackers.get(o.tracker)! });
    await deliver(webhook("payment.succeeded", "track_second"));
    expect(await db.payment.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ needsReview: true, failureCode: "duplicate_charge" });
  });

  it("a partly refunded order counts as paid, not as waiting for another payment", async () => {
    const o = await paidOrder();
    await db.payment.update({ where: { id: o.payment.id }, data: { status: "PARTIALLY_REFUNDED" } });
    expect(await paymentStatusForBuyer(o.buyer, o.orderId)).toMatchObject({ state: "PAID", canRetry: false, refundDue: false });
    await expect(retryHostedPayment(o.buyer, o.orderId)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("flags a wrong amount once, and doesn't reopen it after finance has handled it", async () => {
    const o = await hostedOrder();
    Object.assign(gateway.trackers.get(o.tracker)!, { state: "TRACKER_ENDED", amount: 1 });
    await deliver(webhook("payment.succeeded", o.tracker));
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ needsReview: true, failureCode: "amount_mismatch" });
    await resolvePaymentReview(await makeUser(["admin"]), o.payment.id, "Refunded in Safepay dashboard");
    await deliver(webhook("payment.succeeded", o.tracker));
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ needsReview: false });
    expect(await db.auditLog.count({ where: { action: "payment.amount_mismatch" } })).toBe(1);
  });
});

describe("reconciliation and expiry", () => {
  it("picks up a payment whose webhook never arrived", async () => {
    const o = await hostedOrder();
    gateway.trackers.get(o.tracker)!.state = "TRACKER_ENDED";
    expect(await reconcilePendingPayments()).toBe(0); // too fresh: give the webhook a chance first
    await db.payment.update({ where: { id: o.payment.id }, data: { createdAt: new Date(Date.now() - 3 * 60_000) } });
    expect(await reconcilePendingPayments()).toBe(1);
    expect(await voStatuses(o.orderId)).toEqual(["PAID"]);
    expect(await db.auditLog.findFirstOrThrow({ where: { action: "payment.captured" } })).toMatchObject({ entityId: o.payment.id });
  });

  async function age(o: { orderId: string; payment: { id: string } }) {
    const past = new Date(Date.now() - 61 * 60_000);
    await db.order.update({ where: { id: o.orderId }, data: { placedAt: past } });
    await db.payment.update({ where: { id: o.payment.id }, data: { createdAt: past, expiresAt: new Date(Date.now() - 60_000) } });
  }

  it("cancels unpaid orders after the payment window and puts the stock back", async () => {
    const o = await hostedOrder({ stock: 3 });
    expect(await expireUnpaidOrders()).toBe(0); // still inside the window
    await age(o);
    expect(await expireUnpaidOrders()).toBe(1);
    expect(await voStatuses(o.orderId)).toEqual(["CANCELLED"]);
    expect((await db.listingVariant.findUniqueOrThrow({ where: { id: o.variant.id } })).stock).toBe(3);
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ status: "FAILED", failureCode: "expired" });
    expect(await paymentStatusForBuyer(o.buyer, o.orderId)).toMatchObject({ state: "CANCELLED", canRetry: false, refundDue: false });
    expect(await expireUnpaidOrders()).toBe(0);

    // the buyer pays on the stale Safepay page anyway: the money is flagged for refund, the order stays cancelled
    gateway.trackers.get(o.tracker)!.state = "TRACKER_ENDED";
    await db.payment.update({ where: { id: o.payment.id }, data: { status: "PENDING" } }); // gateway session outlived our window
    await deliver(webhook("payment.succeeded", o.tracker));
    expect(await voStatuses(o.orderId)).toEqual(["CANCELLED"]);
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ needsReview: true, failureCode: "late_capture" });
    expect(await paymentStatusForBuyer(o.buyer, o.orderId)).toMatchObject({ state: "CANCELLED", refundDue: true });
  });

  it("checks with Safepay one last time before expiring, and never expires while Safepay is unreachable", async () => {
    const paidLate = await hostedOrder();
    await age(paidLate);
    gateway.trackers.get(paidLate.tracker)!.state = "TRACKER_ENDED";
    expect(await expireUnpaidOrders()).toBe(0);
    expect(await voStatuses(paidLate.orderId)).toEqual(["PAID"]);

    const unknown = await hostedOrder();
    await age(unknown);
    gateway.down = true;
    expect(await expireUnpaidOrders()).toBe(0);
    expect(await voStatuses(unknown.orderId)).toEqual(["PENDING_PAYMENT"]);
  });
});

describe("finance review", () => {
  it("only refund deciders can close a flagged payment, and must say what was done", async () => {
    const o = await hostedOrder();
    await db.payment.update({ where: { id: o.payment.id }, data: { needsReview: true, failureCode: "duplicate_charge" } });
    const support = await makeUser(["support"]);
    await expect(resolvePaymentReview(support, o.payment.id, "Refunded in Safepay dashboard")).rejects.toMatchObject({ code: "FORBIDDEN" });
    const admin = await makeUser(["admin"]);
    await expect(resolvePaymentReview(admin, o.payment.id, "done")).rejects.toMatchObject({ code: "INVALID" });
    await resolvePaymentReview(admin, o.payment.id, "Refunded in Safepay dashboard, ref RF-1");
    expect(await db.payment.findUniqueOrThrow({ where: { id: o.payment.id } })).toMatchObject({ needsReview: false });
    expect(await db.auditLog.count({ where: { action: "payment.review_resolved", entityId: o.payment.id } })).toBe(1);
    await expect(paymentsOverview(await makeUser())).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
