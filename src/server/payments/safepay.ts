import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { GatewayPaymentState, PaymentProvider, WebhookEvent } from "./index";

/**
 * Safepay (https://getsafepay.pk) hosted checkout, cards and wallets in PKR.
 *
 * Flow: server creates a payment session ("tracker") and a short-lived client
 * token, the buyer pays on Safepay's hosted page, Safepay calls our webhook
 * (HMAC-signed). The browser redirect back to us is never trusted: the order is
 * marked paid only from a verified webhook or a server-side status fetch.
 *
 * Secrets (Cloudflare `wrangler secret put …`, never in code):
 *   SAFEPAY_API_KEY          public merchant API key (sec_…)
 *   SAFEPAY_SECRET_KEY       secret key for server-to-server calls
 *   SAFEPAY_WEBHOOK_SECRET   endpoint shared secret (Developers → Endpoints)
 *   SAFEPAY_WEBHOOK_SECRET_PREVIOUS  optional, during key rotation
 * Config: SAFEPAY_ENV = "sandbox" | "production" (default sandbox).
 */

type Env = "sandbox" | "production";
const API_HOST: Record<Env, string> = { sandbox: "https://sandbox.api.getsafepay.com", production: "https://api.getsafepay.com" };
const CHECKOUT_HOST: Record<Env, string> = { sandbox: "https://sandbox.api.getsafepay.com/embedded/", production: "https://getsafepay.com/embedded/" };
export const SAFEPAY_CHECKOUT_HOSTS = ["sandbox.api.getsafepay.com", "getsafepay.com"];

function config() {
  const env: Env = process.env.SAFEPAY_ENV === "production" ? "production" : "sandbox";
  const apiKey = process.env.SAFEPAY_API_KEY;
  const secretKey = process.env.SAFEPAY_SECRET_KEY;
  const webhookSecrets = [process.env.SAFEPAY_WEBHOOK_SECRET, process.env.SAFEPAY_WEBHOOK_SECRET_PREVIOUS].filter((s): s is string => !!s);
  return { env, apiKey, secretKey, webhookSecrets, ready: !!(apiKey && secretKey && webhookSecrets.length) };
}

async function call<T>(path: string, init: { method: "GET" | "POST"; body?: unknown }): Promise<T> {
  const c = config();
  const res = await fetch(`${API_HOST[c.env]}${path}`, {
    method: init.method,
    headers: { "content-type": "application/json", "x-sfpy-merchant-secret": c.secretKey ?? "" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as (T & { status?: { errors?: unknown[] } }) | null;
  if (!res.ok || !json) throw new Error(`Safepay ${init.method} ${path.split("/").slice(0, 4).join("/")} failed: HTTP ${res.status}`);
  return json;
}

type Tracker = { token: string; state: string; purchase_totals?: { quote_amount?: { currency: string; amount: number } } };

/** Constant-time HMAC check. Safepay's SDK signs with SHA-512; some guides show SHA-256. Accept either, over the raw body. */
export function verifySafepaySignature(rawBody: string, signature: string | null, secrets: string[]) {
  if (!signature || !/^[0-9a-f]+$/i.test(signature)) return false;
  const algo = signature.length === 128 ? "sha512" : signature.length === 64 ? "sha256" : null;
  if (!algo) return false;
  const received = Buffer.from(signature.toLowerCase(), "hex");
  return secrets.some((secret) => {
    const expected = createHmac(algo, secret).update(rawBody, "utf8").digest();
    return expected.length === received.length && timingSafeEqual(expected, received);
  });
}

function stateOf(tracker: Tracker): GatewayPaymentState["state"] {
  switch (tracker.state) {
    // https://safepay-docs.netlify.app/concepts/tracker-states/
    case "TRACKER_ENDED":
    case "TRACKER_DISPUTED": // paid, then disputed: the money was taken
      return "CAPTURED";
    case "TRACKER_REFUNDED":
    case "TRACKER_PARTIAL_REFUND":
      return "REFUNDED";
    case "TRACKER_CANCELLED":
    case "TRACKER_EXPIRED":
    case "TRACKER_REVERSED":
    case "TRACKER_VOIDED":
      return "FAILED";
    default:
      return "PENDING"; // TRACKER_STARTED, TRACKER_ENROLLED, TRACKER_AUTHORIZED
  }
}

export const safepay: PaymentProvider = {
  key: "safepay",
  label: "Card or wallet (Safepay)",
  description: "Pay securely on Safepay's page with a debit/credit card or mobile wallet.",
  deferred: false,
  hosted: true,
  checkoutHosts: SAFEPAY_CHECKOUT_HOSTS,
  currencies: ["PKR"],
  isAvailable: () => config().ready,

  async createPayment(i) {
    const c = config();
    if (!c.ready) return { status: "FAILED", providerRef: null, failureCode: "gateway_not_configured" };
    if (!i.returnUrl || !i.cancelUrl) throw new Error("Hosted checkout needs return and cancel URLs");
    const session = await call<{ data: { tracker: Tracker } }>("/order/payments/v3/", {
      method: "POST",
      body: { merchant_api_key: c.apiKey, intent: "CYBERSOURCE", mode: "payment", entry_mode: "raw", currency: i.currency, amount: i.amountMinor, metadata: { order_id: i.orderNumber, attempt: i.attemptId } },
    });
    const tracker = session.data?.tracker?.token;
    if (!tracker) throw new Error("Safepay did not return a payment session");
    const passport = await call<{ data: string }>("/client/passport/v1/token", { method: "POST", body: {} });
    const params = new URLSearchParams({ environment: c.env, tracker, tbt: passport.data, source: "hosted", redirect_url: i.returnUrl, cancel_url: i.cancelUrl });
    return { status: "PENDING", providerRef: tracker, redirectUrl: `${CHECKOUT_HOST[c.env]}?${params.toString()}` };
  },

  async fetchPayment(providerRef) {
    const r = await call<{ data: { tracker: Tracker } }>(`/reporter/api/v1/payments/${encodeURIComponent(providerRef)}`, { method: "GET" });
    const t = r.data.tracker;
    const q = t.purchase_totals?.quote_amount;
    return { state: stateOf(t), amountMinor: q?.amount ?? null, currency: q?.currency ?? null };
  },

  async verifyWebhook(rawBody, headers): Promise<WebhookEvent | null> {
    const c = config();
    if (!c.webhookSecrets.length) return null;
    if (!verifySafepaySignature(rawBody, headers.get("x-sfpy-signature"), c.webhookSecrets)) return null;
    const e = JSON.parse(rawBody) as { token?: string; id?: string; type?: string; data?: { tracker?: string; state?: string; amount?: number; currency?: string; refund_amount?: number } };
    const eventId = e.token ?? e.id;
    if (!eventId || !e.type) return null;
    const outcome: WebhookEvent["outcome"] = e.type === "payment.succeeded" ? "succeeded" : e.type === "payment.failed" ? "failed" : e.type === "payment.refunded" ? "refunded" : "other";
    return {
      eventId,
      type: e.type,
      providerRef: e.data?.tracker ?? null,
      outcome,
      amountMinor: typeof e.data?.amount === "number" ? e.data.amount : null,
      currency: e.data?.currency ?? null,
      summary: { state: e.data?.state ?? null, amount: e.data?.amount ?? null, currency: e.data?.currency ?? null, refundAmount: e.data?.refund_amount ?? null },
    };
  },

  async refund(providerRef, amountMinor) {
    if (!providerRef) return { ok: false, ref: null };
    try {
      const r = await call<{ data?: { tracker?: Tracker } }>(`/order/payments/v3/${encodeURIComponent(providerRef)}/refund`, { method: "POST", body: { payload: { currency: "PKR", amount: amountMinor } } });
      const state = r.data?.tracker?.state;
      return { ok: state === "TRACKER_REFUNDED" || state === "TRACKER_PARTIAL_REFUND", ref: providerRef };
    } catch (e) {
      console.error("[safepay] refund failed", e instanceof Error ? e.message : e);
      return { ok: false, ref: null };
    }
  },
};
