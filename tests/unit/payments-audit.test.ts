import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { paymentsEnabled } from "@/server/payments/kill-switch";
import { availablePaymentMethods } from "@/server/payments";
import { stripe, verifyStripeSignature } from "@/server/payments/stripe";

describe("payment kill-switch", () => {
  it("explicit true/false wins everywhere", () => {
    expect(paymentsEnabled({ PAYMENTS_ENABLED: "true", NODE_ENV: "production" })).toBe(true);
    expect(paymentsEnabled({ PAYMENTS_ENABLED: "false", NODE_ENV: "development" })).toBe(false);
    expect(paymentsEnabled({ PAYMENTS_ENABLED: " TRUE " })).toBe(true);
  });
  it("unset: on in dev and staging, OFF in live production (launch gate)", () => {
    expect(paymentsEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(paymentsEnabled({ NODE_ENV: "test" })).toBe(true);
    expect(paymentsEnabled({ NODE_ENV: "production", VT_ENV: "staging" })).toBe(true);
    expect(paymentsEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(paymentsEnabled({ NODE_ENV: "production", VT_ENV: "production" })).toBe(false);
    expect(paymentsEnabled({})).toBe(true);
  });
  it("unrecognised values fail closed", () => {
    expect(paymentsEnabled({ PAYMENTS_ENABLED: "1", NODE_ENV: "development" })).toBe(false);
    expect(paymentsEnabled({ PAYMENTS_ENABLED: "yes" })).toBe(false);
  });
  it("availablePaymentMethods is empty while disabled", () => {
    vi.stubEnv("PAYMENTS_ENABLED", "false");
    expect(availablePaymentMethods()).toEqual([]);
    vi.stubEnv("PAYMENTS_ENABLED", "true");
    expect(availablePaymentMethods().map((m) => m.key)).toContain("cod");
  });
  afterEach(() => vi.unstubAllEnvs());
});

const SECRET = "whsec_test";
function stripeEvent(type: string, object: Record<string, unknown>) {
  const body = JSON.stringify({ id: "evt_test_1", type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", SECRET).update(`${t}.${body}`).digest("hex");
  return { body, headers: new Headers({ "stripe-signature": `t=${t},v1=${sig}` }), t, sig };
}

describe("Stripe webhook signature", () => {
  it("accepts when any of several v1 signatures matches (secret rotation)", () => {
    const { body, t, sig } = stripeEvent("checkout.session.completed", { id: "cs_1" });
    const bogus = "0".repeat(64);
    expect(verifyStripeSignature(body, `t=${t},v1=${bogus},v1=${sig}`, SECRET)).toBe(true);
    expect(verifyStripeSignature(body, `t=${t},v1=${sig},v1=${bogus}`, SECRET)).toBe(true);
    expect(verifyStripeSignature(body, `t=${t},v1=${bogus},v1=${"f".repeat(64)}`, SECRET)).toBe(false);
    expect(verifyStripeSignature(body, `t=${t},v0=${sig}`, SECRET)).toBe(false);
  });
});

describe("Stripe webhook event mapping", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("maps charge.dispute.* to disputed with charge/payment-intent candidates", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    for (const type of ["charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed"]) {
      const { body, headers } = stripeEvent(type, { id: "dp_1", charge: "ch_1", payment_intent: "pi_1", amount: 5000, currency: "usd", status: "needs_response", reason: "fraudulent" });
      const ev = await stripe.verifyWebhook!(body, headers);
      expect(ev?.outcome).toBe("disputed");
      expect(ev?.providerRef).toBe("pi_1");
      expect(ev?.providerRefCandidates).toEqual(expect.arrayContaining(["dp_1", "ch_1", "pi_1"]));
      expect(ev?.summary).toMatchObject({ disputeId: "dp_1", chargeId: "ch_1", paymentIntentId: "pi_1", disputeReason: "fraudulent" });
    }
  });
  it("maps charge.refunded with cumulative amount_refunded and PI matching", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    const { body, headers } = stripeEvent("charge.refunded", { id: "ch_1", payment_intent: "pi_1", amount: 5000, amount_refunded: 2000, currency: "cad" });
    const ev = await stripe.verifyWebhook!(body, headers);
    expect(ev?.outcome).toBe("refunded");
    expect(ev?.providerRef).toBe("pi_1");
    expect(ev?.providerRefCandidates).toEqual(expect.arrayContaining(["ch_1", "pi_1"]));
    expect(ev?.amountMinor).toBe(2000);
    expect(ev?.currency).toBe("CAD");
    expect(ev?.summary).toMatchObject({ amountRefunded: 2000, chargeId: "ch_1", paymentIntentId: "pi_1" });
  });
  it("checkout session events keep session id as providerRef and expose the PI", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    const { body, headers } = stripeEvent("checkout.session.completed", { id: "cs_1", payment_intent: "pi_1", amount_total: 5000, currency: "gbp", status: "complete", payment_status: "paid" });
    const ev = await stripe.verifyWebhook!(body, headers);
    expect(ev?.outcome).toBe("succeeded");
    expect(ev?.providerRef).toBe("cs_1");
    expect(ev?.providerRefCandidates).toEqual(expect.arrayContaining(["cs_1", "pi_1"]));
  });
});
