import "server-only";
import { randomUUID } from "node:crypto";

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
registerPaymentProvider(cod);
registerPaymentProvider(bankTransfer);
if (process.env.NODE_ENV !== "production" || process.env.VT_ENABLE_SANDBOX_PAYMENTS === "1") registerPaymentProvider(sandboxCard);
// Digital wallets / third-party gateways: implement PaymentProvider and register here.

export function paymentProvider(key: string): PaymentProvider | undefined {
  return registry.get(key);
}

export function availablePaymentMethods() {
  return [...registry.values()].map(({ key, label, description }) => ({ key, label, description }));
}
