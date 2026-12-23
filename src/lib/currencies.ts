/**
 * Supported listing/display currencies and display-only conversion.
 *
 * Checkout ALWAYS charges the listing currency amount — conversion here is
 * for display only and is approximate. Rates are units per 1 USD. Override
 * with NEXT_PUBLIC_FX_RATES_JSON, e.g. {"PKR":280,"CAD":1.36,"GBP":0.79}.
 * Update the static fallbacks periodically; they are not live rates.
 */
export const SUPPORTED_CURRENCIES = ["PKR", "USD", "CAD", "GBP"] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const CURRENCY_LABEL: Record<SupportedCurrency, string> = {
  PKR: "PKR — Pakistani Rupee",
  USD: "USD — US Dollar",
  CAD: "CAD — Canadian Dollar",
  GBP: "GBP — British Pound",
};

export function isSupportedCurrency(v: string | null | undefined): v is SupportedCurrency {
  return !!v && (SUPPORTED_CURRENCIES as readonly string[]).includes(v);
}

/** Which hosted gateway charges a currency. PKR stays on Safepay (Stripe CA cannot settle PKR). */
export function gatewayForCurrency(currency: string): "safepay" | "stripe" | null {
  if (currency === "PKR") return "safepay";
  if (currency === "USD" || currency === "CAD" || currency === "GBP") return "stripe";
  return null;
}

const FALLBACK_RATES_PER_USD: Record<SupportedCurrency, number> = {
  USD: 1,
  PKR: 280,
  CAD: 1.36,
  GBP: 0.79,
};

function rates(): Record<SupportedCurrency, number> {
  const out = { ...FALLBACK_RATES_PER_USD };
  try {
    const raw = process.env.NEXT_PUBLIC_FX_RATES_JSON;
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const c of SUPPORTED_CURRENCIES) {
        const n = Number(parsed[c]);
        if (Number.isFinite(n) && n > 0) out[c] = n;
      }
    }
  } catch {
    /* malformed override: keep fallbacks */
  }
  return out;
}

/** Approximate display conversion of minor units. Never use for charging. */
export function convertMinorForDisplay(amountMinor: number, from: string, to: string): number | null {
  if (!isSupportedCurrency(from) || !isSupportedCurrency(to)) return null;
  if (from === to) return amountMinor;
  const r = rates();
  return Math.round((amountMinor / r[from]) * r[to]);
}

export const DISPLAY_CURRENCY_COOKIE = "vt_currency";
