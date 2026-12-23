/**
 * Server-side pricing: unit price resolution, coupons and cart totals.
 * Never trust a price coming from the client — everything here is derived
 * from database rows.
 */
import { allocate, percentOf } from "@/lib/money";

export function resolveUnitPrice(p: { priceMinor: number; salePriceMinor: number | null; variantOverrideMinor: number | null }): number {
  if (p.variantOverrideMinor !== null && p.variantOverrideMinor > 0) return p.variantOverrideMinor;
  if (p.salePriceMinor !== null && p.salePriceMinor > 0 && p.salePriceMinor < p.priceMinor) return p.salePriceMinor;
  return p.priceMinor;
}

export interface CouponInput {
  code: string;
  scope: "PLATFORM" | "VENDOR";
  vendorId: string | null;
  type: "PERCENT" | "FIXED";
  value: number; // percent (e.g. 10) or minor units
  minSubtotalMinor: number | null;
  maxDiscountMinor: number | null;
}

export function couponDiscount(c: CouponInput, eligibleSubtotalMinor: number): number {
  if (eligibleSubtotalMinor <= 0) return 0;
  if (c.minSubtotalMinor !== null && eligibleSubtotalMinor < c.minSubtotalMinor) return 0;
  let d = c.type === "PERCENT" ? percentOf(eligibleSubtotalMinor, c.value) : c.value;
  if (c.maxDiscountMinor !== null) d = Math.min(d, c.maxDiscountMinor);
  return Math.min(Math.max(d, 0), eligibleSubtotalMinor);
}

export interface VendorGroupInput {
  vendorId: string;
  subtotalMinor: number;
  shippingMinor: number;
}

export interface VendorGroupTotals extends VendorGroupInput {
  vendorDiscountMinor: number; // funded by the vendor
  platformDiscountMinor: number; // funded by Vintology
  totalMinor: number; // what the buyer pays for this vendor's goods
  commissionBaseMinor: number; // subtotal - vendor discount
}

/**
 * Apply at most one vendor coupon per vendor and at most one platform coupon
 * (allocated across vendors proportionally to their post-vendor-discount subtotal).
 */
export function computeTotals(groups: VendorGroupInput[], coupons: CouponInput[]) {
  const withVendor = groups.map((g) => {
    const vc = coupons.find((c) => c.scope === "VENDOR" && c.vendorId === g.vendorId);
    const vendorDiscountMinor = vc ? couponDiscount(vc, g.subtotalMinor) : 0;
    return { ...g, vendorDiscountMinor, commissionBaseMinor: g.subtotalMinor - vendorDiscountMinor };
  });
  const pc = coupons.find((c) => c.scope === "PLATFORM");
  const platformTotal = pc ? couponDiscount(pc, withVendor.reduce((s, g) => s + g.commissionBaseMinor, 0)) : 0;
  const shares = allocate(platformTotal, withVendor.map((g) => g.commissionBaseMinor));
  const result: VendorGroupTotals[] = withVendor.map((g, i) => ({
    ...g,
    platformDiscountMinor: shares[i],
    totalMinor: g.commissionBaseMinor - shares[i] + g.shippingMinor,
  }));
  const subtotal = result.reduce((s, g) => s + g.subtotalMinor, 0);
  const shipping = result.reduce((s, g) => s + g.shippingMinor, 0);
  const discount = result.reduce((s, g) => s + g.vendorDiscountMinor + g.platformDiscountMinor, 0);
  return {
    groups: result,
    subtotalMinor: subtotal,
    shippingMinor: shipping,
    discountMinor: discount,
    taxMinor: 0, // tax architecture: plug a TaxProvider here
    grandTotalMinor: subtotal + shipping - discount,
  };
}

/** Delivery methods. Fees are currency-keyed minor units — a USD cart must
 * never be charged the PKR fee number as dollars. */
export const DELIVERY_METHODS = {
  STANDARD: { label: "Standard delivery (3–5 days)", days: [3, 5] },
  EXPRESS: { label: "Express delivery (1–2 days)", days: [1, 2] },
  COLLECTION: { label: "Collect from seller", days: [0, 0] },
} as const;
export type DeliveryMethod = keyof typeof DELIVERY_METHODS;

const DELIVERY_FEES_MINOR: Record<string, Record<DeliveryMethod, number>> = {
  PKR: { STANDARD: 25_000, EXPRESS: 60_000, COLLECTION: 0 }, // Rs 250 / Rs 600
  USD: { STANDARD: 500, EXPRESS: 1_200, COLLECTION: 0 }, // $5 / $12
  CAD: { STANDARD: 700, EXPRESS: 1_600, COLLECTION: 0 }, // C$7 / C$16
  GBP: { STANDARD: 400, EXPRESS: 1_000, COLLECTION: 0 }, // £4 / £10
};
const FREE_SHIPPING_THRESHOLDS_MINOR: Record<string, number> = {
  PKR: 1_000_000, // Rs 10,000 per vendor
  USD: 5_000, // $50
  CAD: 7_000, // C$70
  GBP: 4_000, // £40
};
export function deliveryFeeMinor(method: DeliveryMethod, currency: string): number {
  return (DELIVERY_FEES_MINOR[currency] ?? DELIVERY_FEES_MINOR.PKR)[method];
}
export function freeShippingThresholdMinor(currency: string): number {
  return FREE_SHIPPING_THRESHOLDS_MINOR[currency] ?? FREE_SHIPPING_THRESHOLDS_MINOR.PKR;
}
/** @deprecated PKR-only; use freeShippingThresholdMinor(currency). */
export const FREE_SHIPPING_THRESHOLD_MINOR = FREE_SHIPPING_THRESHOLDS_MINOR.PKR;
