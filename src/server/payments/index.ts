import "server-only";
import { randomUUID } from "node:crypto";
import { safepay } from "./safepay";

/**
 * Payment gateway abstraction. Checkout talks only to this interface; concrete
 * gateways (card processors, wallets, bank transfer) are registered adapters.
 * Raw card data never reaches Vintology servers — card adapters receive a
 * gateway-issued token from the hosted field / redirect flow.
 */
export interface PaymentIntentInput {
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  /** opaque token from the provider's hosted fields; never a PAN */
  paymentToken?: string;
  /** hosted gateways: our payment row id, and where the provider sends the buyer back */
  attemptId?: string;
  returnUrl?: string;
  cancelUrl?: string;
}

/** What the gateway itself says about a payment (server-to-server, never the browser). */
export interface GatewayPaymentState {
  state: "CAPTURED" | "PENDING" | "FAILED" | "REFUNDED";
  amountMinor: number | null;
  currency: string | null;
}

/** An authenticated webhook, reduced to what payment processing needs. */
export interface WebhookEvent {
  eventId: string;
  type: string;
  providerRef: string | null;
  outcome: "succeeded" | "failed" | "refunded" | "other";
  amountMinor: number | null;
  currency: string | null;
  /** minimal, non-sensitive fields kept in the inbox for support */
  summary: Record<string, unknown>;
}

export interface PaymentIntentResult {
  status: "CAPTURED" | "AUTHORIZED" | "PENDING" | "FAILED";
  providerRef: string | null;
  /** for redirect-based gateways */
  redirectUrl?: string;
  failureCode?: string;
  instructions?: string;
}

export interface PaymentProvider {
  key: string;
  label: string;
  description: string;
  /** true when funds are only collected later (COD / bank transfer) */
  deferred: boolean;
  createPayment(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  refund(providerRef: string | null, amountMinor: number): Promise<{ ok: boolean; ref: string | null }>;
  /** hosted gateways: the buyer is redirected to the provider to pay */
  hosted?: boolean;
  /** hosts we may redirect buyers to (open-redirect guard) */
  checkoutHosts?: string[];
  /** false when credentials are missing: the method is hidden and refuses payments */
  isAvailable?: () => boolean;
  /** returns null unless the request is authentically from the provider */
  verifyWebhook?(rawBody: string, headers: Headers): Promise<WebhookEvent | null>;
  /** authoritative status check used for reconciliation */
  fetchPayment?(providerRef: string): Promise<GatewayPaymentState>;
}

const cod: PaymentProvider = {
  key: "cod",
  label: "Cash on delivery",
  description: "Pay the courier when your order arrives.",
  deferred: true,
  async createPayment() {
    return { status: "PENDING", providerRef: null, instructions: "Please keep the exact amount ready for the courier." };
  },
  async refund() {
    return { ok: true, ref: `cod-refund-${randomUUID()}` };
  },
};

const bankTransfer: PaymentProvider = {
  key: "bank_transfer",
  label: "Bank transfer",
  description: "Transfer to Vintology's escrow account; we confirm within 1 business day.",
  deferred: true,
  async createPayment(i) {
    return {
      status: "PENDING",
      providerRef: null,
      instructions: `Use reference ${i.orderNumber} when transferring. Your order is confirmed once payment is received.`,
    };
  },
  async refund() {
    return { ok: true, ref: `bt-refund-${randomUUID()}` };
  },
};

/** Development sandbox card gateway. Token "tok_decline" simulates a decline. */
const sandboxCard: PaymentProvider = {
  key: "sandbox_card",
  label: "Card (sandbox)",
  description: "Test card payments — no real money moves. Disabled in production.",
  deferred: false,
  async createPayment(i) {
    if (i.paymentToken === "tok_decline") return { status: "FAILED", providerRef: null, failureCode: "card_declined" };
    return { status: "CAPTURED", providerRef: `sbx_${randomUUID()}` };
  },
  async refund(ref) {
    return { ok: true, ref: `${ref ?? "sbx"}_rf_${Date.now()}` };
  },
};

const registry = new Map<string, PaymentProvider>();
export function registerPaymentProvider(p: PaymentProvider) {
  registry.set(p.key, p);
}
registerPaymentProvider(safepay);
registerPaymentProvider(cod);
registerPaymentProvider(bankTransfer);
if (process.env.NODE_ENV !== "production" || process.env.VT_ENABLE_SANDBOX_PAYMENTS === "1") registerPaymentProvider(sandboxCard);
// Other wallets / gateways: implement PaymentProvider and register here.

const usable = (p: PaymentProvider) => p.isAvailable?.() ?? true;

/** A provider buyers may pay with now (configured, enabled). */
export function paymentProvider(key: string): PaymentProvider | undefined {
  const p = registry.get(key);
  return p && usable(p) ? p : undefined;
}

/** Any registered provider, even if unconfigured: webhooks, reconciliation and refunds of existing payments. */
export function registeredProvider(key: string): PaymentProvider | undefined {
  return registry.get(key);
}

/** Keys of redirect gateways (configured or not), for expiry and reconciliation. */
export function hostedProviderKeys() {
  return [...registry.values()].filter((p) => p.hosted).map((p) => p.key);
}

export function availablePaymentMethods() {
  return [...registry.values()].filter(usable).map(({ key, label, description, hosted }) => ({ key, label, description, hosted: !!hosted }));
}
