import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { GatewayPaymentState, PaymentProvider, WebhookEvent } from "./index";

/**
 * Stripe hosted Checkout for USD / CAD / GBP (Canadian Stripe account,
 * CAD settlement). PKR stays on Safepay — a CA Stripe account cannot
 * settle PKR, so PKR is deliberately not accepted here.
 *
 * Implemented over the Stripe REST API with fetch + manual webhook
 * signature verification (equivalent of stripe.webhooks.constructEvent)
 * to avoid adding an SDK dependency. The browser redirect is never
 * trusted: orders are marked paid only from a verified webhook or a
 * server-side session fetch.
 *
 * Secrets (SSM / wrangler secret, never in code):
 *   STRIPE_SECRET_KEY      sk_live_… (sk_test_… on staging)
 *   STRIPE_WEBHOOK_SECRET  whsec_… for /api/payments/webhook/stripe
 */

export const STRIPE_CURRENCIES = ["USD", "CAD", "GBP"] as const;
export const STRIPE_CHECKOUT_HOSTS = ["checkout.stripe.com"];

function config() {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  return { secretKey, webhookSecret, ready: !!(secretKey && webhookSecret) };
}

async function call<T>(path: string, init: { method: "GET" | "POST"; form?: Record<string, string> }): Promise<T> {
  const c = config();
  const res = await fetch(`https://api.stripe.com${path}`, {
    method: init.method,
    headers: {
      authorization: `Bearer ${c.secretKey ?? ""}`,
      ...(init.form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    body: init.form ? new URLSearchParams(init.form).toString() : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok || !json) throw new Error(`Stripe ${init.method} ${path.split("?")[0]} failed: HTTP ${res.status}`);
  return json;
}

type Session = {
  id: string;
  url?: string | null;
  status?: string; // open | complete | expired
  payment_status?: string; // paid | unpaid | no_payment_required
  amount_total?: number | null;
  currency?: string | null;
  payment_intent?: string | null;
  metadata?: Record<string, string>;
};

function stateOf(s: Session): GatewayPaymentState["state"] {
  if (s.payment_status === "paid" || s.payment_status === "no_payment_required") return "CAPTURED";
  if (s.status === "expired") return "FAILED";
  return "PENDING";
}

/** Verify Stripe-Signature header (t=…,v1=…) over the raw body, 5-minute tolerance. */
export function verifyStripeSignature(rawBody: string, header: string | null, secret: string, nowMs = Date.now()): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1 || !/^[0-9a-f]+$/i.test(v1)) return false;
  if (Math.abs(nowMs / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest();
  const received = Buffer.from(v1.toLowerCase(), "hex");
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export const stripe: PaymentProvider = {
  key: "stripe",
  label: "Card (Stripe)",
  description: "Pay securely on Stripe's page with a debit or credit card. USD, CAD and GBP.",
  deferred: false,
  hosted: true,
  checkoutHosts: STRIPE_CHECKOUT_HOSTS,
  currencies: [...STRIPE_CURRENCIES],
  isAvailable: () => config().ready,

  async createPayment(i) {
    const c = config();
    if (!c.ready) return { status: "FAILED", providerRef: null, failureCode: "gateway_not_configured" };
    if (!(STRIPE_CURRENCIES as readonly string[]).includes(i.currency)) {
      return { status: "FAILED", providerRef: null, failureCode: "currency_not_supported" };
    }
    if (!i.returnUrl || !i.cancelUrl) throw new Error("Hosted checkout needs return and cancel URLs");
    const session = await call<Session>("/v1/checkout/sessions", {
      method: "POST",
      form: {
        mode: "payment",
        success_url: i.returnUrl,
        cancel_url: i.cancelUrl,
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": i.currency.toLowerCase(),
        "line_items[0][price_data][unit_amount]": String(i.amountMinor),
        "line_items[0][price_data][product_data][name]": `Vintology order ${i.orderNumber}`,
        "metadata[order_id]": i.orderId,
        "metadata[order_number]": i.orderNumber,
        ...(i.attemptId ? { "metadata[attempt_id]": i.attemptId } : {}),
        client_reference_id: i.orderNumber,
      },
    });
    if (!session.id || !session.url) throw new Error("Stripe did not return a checkout session");
    return { status: "PENDING", providerRef: session.id, redirectUrl: session.url };
  },

  async fetchPayment(providerRef) {
    const s = await call<Session>(`/v1/checkout/sessions/${encodeURIComponent(providerRef)}`, { method: "GET" });
    return {
      state: stateOf(s),
      amountMinor: typeof s.amount_total === "number" ? s.amount_total : null,
      currency: s.currency ? s.currency.toUpperCase() : null,
    };
  },

  async verifyWebhook(rawBody, headers): Promise<WebhookEvent | null> {
    const c = config();
    if (!c.webhookSecret) return null;
    if (!verifyStripeSignature(rawBody, headers.get("stripe-signature"), c.webhookSecret)) return null;
    const e = JSON.parse(rawBody) as { id?: string; type?: string; data?: { object?: Session & { amount?: number; amount_refunded?: number } } };
    if (!e.id || !e.type) return null;
    const obj = (e.data?.object ?? {}) as Session & { amount?: number; amount_refunded?: number };
    const outcome: WebhookEvent["outcome"] =
      e.type === "checkout.session.completed" || e.type === "checkout.session.async_payment_succeeded"
        ? "succeeded"
        : e.type === "checkout.session.async_payment_failed" || e.type === "checkout.session.expired"
          ? "failed"
          : e.type === "charge.refunded"
            ? "refunded"
            : "other";
    return {
      eventId: e.id,
      type: e.type,
      providerRef: obj.id ?? null,
      outcome,
      amountMinor: typeof obj.amount_total === "number" ? obj.amount_total : typeof obj.amount === "number" ? obj.amount : null,
      currency: obj.currency ? obj.currency.toUpperCase() : null,
      summary: { status: obj.status ?? null, paymentStatus: obj.payment_status ?? null, amount: obj.amount_total ?? obj.amount ?? null, currency: obj.currency ?? null },
    };
  },

  async refund(providerRef, amountMinor) {
    if (!providerRef) return { ok: false, ref: null };
    try {
      // providerRef is the Checkout Session id; refunds need its PaymentIntent.
      const s = await call<Session>(`/v1/checkout/sessions/${encodeURIComponent(providerRef)}`, { method: "GET" });
      if (!s.payment_intent) return { ok: false, ref: null };
      const r = await call<{ id: string; status?: string }>("/v1/refunds", {
        method: "POST",
        form: { payment_intent: s.payment_intent, amount: String(amountMinor) },
      });
      return { ok: r.status === "succeeded" || r.status === "pending", ref: r.id };
    } catch (e) {
      console.error("[stripe] refund failed", e instanceof Error ? e.message : e);
      return { ok: false, ref: null };
    }
  },
};
