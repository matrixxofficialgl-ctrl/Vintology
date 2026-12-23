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

async function call<T>(path: string, init: { method: "GET" | "POST"; form?: Record<string, string>; idempotencyKey?: string }): Promise<T> {
  const c = config();
  const res = await fetch(`https://api.stripe.com${path}`, {
    method: init.method,
    headers: {
      authorization: `Bearer ${c.secretKey ?? ""}`,
      ...(init.form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      ...(init.idempotencyKey ? { "idempotency-key": init.idempotencyKey } : {}),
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
  // Stripe may send several v1 signatures during secret rotation: accept if ANY matches.
  const pairs = header.split(",").map((p) => p.split("=", 2) as [string, string]);
  const t = Number(pairs.find(([k]) => k === "t")?.[1]);
  const v1s = pairs.filter(([k, v]) => k === "v1" && /^[0-9a-f]+$/i.test(v ?? "")).map(([, v]) => v);
  if (!Number.isFinite(t) || v1s.length === 0) return false;
  if (Math.abs(nowMs / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest();
  return v1s.some((v1) => {
    const received = Buffer.from(v1.toLowerCase(), "hex");
    return expected.length === received.length && timingSafeEqual(expected, received);
  });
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
        // Session dies with the 60-minute stock/payment window instead of
        // Stripe's ~24h default (late captures then need manual review).
        expires_at: String(Math.floor(Date.now() / 1000) + 60 * 60),
      },
      // One session per payment attempt: retries return the same session
      // instead of orphaning a live one that could take unmatched money.
      idempotencyKey: i.attemptId ? `checkout-${i.attemptId}` : undefined,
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
      providerChargeRef: s.payment_intent ?? null,
    };
  },

  async verifyWebhook(rawBody, headers): Promise<WebhookEvent | null> {
    const c = config();
    if (!c.webhookSecret) return null;
    if (!verifyStripeSignature(rawBody, headers.get("stripe-signature"), c.webhookSecret)) return null;
    type Obj = Session & {
      amount?: number;
      amount_refunded?: number;
      charge?: string | { id?: string } | null; // dispute objects
      reason?: string; // dispute reason
    };
    const e = JSON.parse(rawBody) as { id?: string; type?: string; data?: { object?: Obj } };
    if (!e.id || !e.type) return null;
    const obj = (e.data?.object ?? {}) as Obj;
    // Ids by event shape: checkout.session.* -> session id (+ PaymentIntent);
    // charge.refunded -> charge id + payment_intent; charge.dispute.* ->
    // dispute id + charge + payment_intent. Our payment row stores the
    // session id as providerRef and the PaymentIntent as providerChargeRef,
    // so expose every candidate for matching.
    const paymentIntentId = typeof obj.payment_intent === "string" ? obj.payment_intent : null;
    const chargeId = typeof obj.charge === "string" ? obj.charge : (obj.charge?.id ?? (e.type.startsWith("charge.") && !e.type.startsWith("charge.dispute") ? (obj.id ?? null) : null));
    const disputeId = e.type.startsWith("charge.dispute") ? (obj.id ?? null) : null;
    const outcome: WebhookEvent["outcome"] =
      e.type === "checkout.session.completed" || e.type === "checkout.session.async_payment_succeeded"
        ? "succeeded"
        : e.type === "checkout.session.async_payment_failed" || e.type === "checkout.session.expired"
          ? "failed"
          : e.type === "charge.refunded"
            ? "refunded"
            : e.type === "charge.dispute.created" || e.type === "charge.dispute.updated" || e.type === "charge.dispute.closed"
              ? "disputed"
              : "other";
    const candidates = [...new Set([obj.id, paymentIntentId, chargeId].filter((x): x is string => !!x))];
    return {
      eventId: e.id,
      type: e.type,
      // For charge/dispute events the session id is absent: prefer the
      // PaymentIntent (our providerChargeRef) over the charge/dispute id.
      providerRef: outcome === "refunded" || outcome === "disputed" ? (paymentIntentId ?? chargeId ?? obj.id ?? null) : (obj.id ?? null),
      providerRefCandidates: candidates,
      outcome,
      amountMinor:
        outcome === "refunded" && typeof obj.amount_refunded === "number"
          ? obj.amount_refunded // cumulative refunded on the charge
          : typeof obj.amount_total === "number"
            ? obj.amount_total
            : typeof obj.amount === "number"
              ? obj.amount
              : null,
      currency: obj.currency ? obj.currency.toUpperCase() : null,
      summary: {
        status: obj.status ?? null,
        paymentStatus: obj.payment_status ?? null,
        amount: obj.amount_total ?? obj.amount ?? null,
        amountRefunded: obj.amount_refunded ?? null,
        currency: obj.currency ?? null,
        chargeId,
        paymentIntentId,
        disputeId,
        disputeReason: disputeId ? (obj.reason ?? null) : null,
      },
    };
  },

  async refund(providerRef, amountMinor, idempotencyKey) {
    if (!providerRef) return { ok: false, ref: null };
    try {
      // providerRef is the Checkout Session id; refunds need its PaymentIntent.
      const s = await call<Session>(`/v1/checkout/sessions/${encodeURIComponent(providerRef)}`, { method: "GET" });
      if (!s.payment_intent) return { ok: false, ref: null };
      const r = await call<{ id: string; status?: string }>("/v1/refunds", {
        method: "POST",
        form: { payment_intent: s.payment_intent, amount: String(amountMinor) },
        idempotencyKey,
      });
      return { ok: r.status === "succeeded" || r.status === "pending", ref: r.id };
    } catch (e) {
      console.error("[stripe] refund failed", e instanceof Error ? e.message : e);
      return { ok: false, ref: null };
    }
  },
};
