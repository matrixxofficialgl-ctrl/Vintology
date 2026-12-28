import { describe, expect, it } from "vitest";
import { allocate, formatMoney, fromMinor, toMinor } from "@/lib/money";
import { applyAction, BargainRuleError, evaluateBuyerAmount, suggestedOffers, validateBargainConfig, type BargainConfig, type OfferState } from "@/domain/bargain";
import { commissionReversal, computeCommission, resolveCommissionRule, type CommissionRuleInput } from "@/domain/commission";
import { aggregateOrderStatus, canTransition } from "@/domain/order-state";
import { computeTotals, couponDiscount, resolveUnitPrice } from "@/domain/pricing";

describe("money", () => {
  it("converts exactly between major and minor units", () => {
    expect(toMinor("12000.50")).toBe(1_200_050);
    expect(toMinor("0.1")).toBe(10);
    expect(toMinor(19.99)).toBe(1999);
    expect(toMinor("-5.25")).toBe(-525);
    expect(fromMinor(1_200_050)).toBe("12000.50");
    expect(fromMinor(-7)).toBe("-0.07");
  });
  it("rejects garbage", () => {
    expect(() => toMinor("12abc")).toThrow();
  });
  it("formats rupees", () => {
    expect(formatMoney("12000.00")).toBe("Rs 12,000");
    expect(formatMoney("99.5")).toBe("Rs 99.50");
  });
  it("allocates without losing a paisa", () => {
    const parts = allocate(1000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(allocate(0, [5, 5])).toEqual([0, 0]);
  });
});

const cfg: BargainConfig = { listPrice: 1_200_000, minAcceptable: 1_000_000, autoAcceptAt: 1_150_000, autoRejectBelow: 800_000, offerExpiryHours: 48, maxRounds: 3, allowCounter: true };
const future = new Date(Date.now() + 3_600_000);
const state = (s: Partial<OfferState> = {}): OfferState => ({ status: "PENDING", awaiting: "SELLER", currentAmount: 950_000, lastBuyerAmount: 950_000, round: 1, expiresAt: future, checkoutExpiresAt: null, ...s });

describe("bargaining rules", () => {
  it("validates seller configuration", () => {
    expect(validateBargainConfig(cfg)).toEqual([]);
    expect(validateBargainConfig({ ...cfg, minAcceptable: 1_300_000 })).not.toEqual([]);
    expect(validateBargainConfig({ ...cfg, autoRejectBelow: 1_100_000 })).not.toEqual([]);
    expect(validateBargainConfig({ ...cfg, autoAcceptAt: 900_000 })).not.toEqual([]);
  });
  it("auto-accepts and auto-rejects buyer amounts", () => {
    expect(evaluateBuyerAmount(cfg, 1_150_000)).toBe("AUTO_ACCEPT");
    expect(evaluateBuyerAmount(cfg, 799_999)).toBe("AUTO_REJECT");
    expect(evaluateBuyerAmount(cfg, 950_000)).toBe("AWAIT_SELLER");
  });
  it("seller can counter above the buyer's amount; buyer then responds", () => {
    const t = applyAction(cfg, state(), "SELLER", { type: "COUNTER", amount: 1_100_000 }, new Date());
    expect(t).toMatchObject({ status: "COUNTERED", awaiting: "BUYER", currentAmount: 1_100_000, round: 2 });
    const accept = applyAction(cfg, state({ ...t, status: "COUNTERED", awaiting: "BUYER" }), "BUYER", { type: "ACCEPT" }, new Date());
    expect(accept).toMatchObject({ status: "ACCEPTED", currentAmount: 1_100_000, accepted: true });
  });
  it("enforces turn-taking", () => {
    expect(() => applyAction(cfg, state(), "BUYER", { type: "ACCEPT" }, new Date())).toThrow(BargainRuleError);
  });
  it("enforces counter direction and max rounds", () => {
    expect(() => applyAction(cfg, state(), "SELLER", { type: "COUNTER", amount: 900_000 }, new Date())).toThrow(/higher/);
    expect(() => applyAction(cfg, state(), "SELLER", { type: "COUNTER", amount: 1_300_000 }, new Date())).toThrow(/exceed/);
    expect(() => applyAction(cfg, state({ round: 3 }), "SELLER", { type: "COUNTER", amount: 1_100_000 }, new Date())).toThrow(/maximum/);
    expect(() => applyAction({ ...cfg, allowCounter: false }, state(), "SELLER", { type: "COUNTER", amount: 1_100_000 }, new Date())).toThrow(/counteroffers/);
  });
  it("buyer counter cannot go below their previous offer and applies auto rules", () => {
    const s = state({ status: "COUNTERED", awaiting: "BUYER", currentAmount: 1_100_000, lastBuyerAmount: 950_000, round: 2 });
    expect(() => applyAction(cfg, s, "BUYER", { type: "COUNTER", amount: 900_000 }, new Date())).toThrow(/previous/);
    expect(applyAction(cfg, s, "BUYER", { type: "COUNTER", amount: 1_000_000 }, new Date())).toMatchObject({ status: "COUNTERED", awaiting: "SELLER" });
  });
  it("rejects actions on expired or closed offers; only the buyer can cancel", () => {
    expect(() => applyAction(cfg, state({ expiresAt: new Date(Date.now() - 1000) }), "SELLER", { type: "ACCEPT" }, new Date())).toThrow(/expired/);
    expect(() => applyAction(cfg, state({ status: "ACCEPTED", awaiting: "SYSTEM" }), "SELLER", { type: "REJECT" }, new Date())).toThrow(/no longer open/);
    expect(() => applyAction(cfg, state(), "SELLER", { type: "CANCEL" }, new Date())).toThrow(/Only the buyer/);
    expect(applyAction(cfg, state(), "BUYER", { type: "CANCEL" }, new Date()).status).toBe("CANCELLED");
  });
});

describe("commission engine", () => {
  const rules: CommissionRuleInput[] = [
    { id: "g", scope: "GLOBAL", categoryId: null, vendorId: null, type: "PERCENT", percent: 8, fixedMinor: 0, isActive: true },
    { id: "c", scope: "CATEGORY", categoryId: "electronics", vendorId: null, type: "PERCENT", percent: 5, fixedMinor: 0, isActive: true },
    { id: "v", scope: "VENDOR", categoryId: null, vendorId: "vip", type: "PERCENT_PLUS_FIXED", percent: 3, fixedMinor: 5000, isActive: true },
    { id: "s", scope: "SERVICE", categoryId: null, vendorId: null, type: "FIXED", percent: 0, fixedMinor: 20000, isActive: true },
  ];
  it("resolves by precedence vendor > category (deepest) > service > global", () => {
    expect(resolveCommissionRule(rules, { vendorId: "vip", categoryPath: ["phones", "electronics"], isService: false })?.id).toBe("v");
    expect(resolveCommissionRule(rules, { vendorId: "x", categoryPath: ["phones", "electronics"], isService: false })?.id).toBe("c");
    expect(resolveCommissionRule(rules, { vendorId: "x", categoryPath: ["tailoring"], isService: true })?.id).toBe("s");
    expect(resolveCommissionRule(rules, { vendorId: "x", categoryPath: ["fashion"], isService: false })?.id).toBe("g");
  });
  it("computes percentage, fixed and combined commission clamped to base", () => {
    expect(computeCommission(rules[0], 1_000_000)).toBe(80_000);
    expect(computeCommission(rules[2], 1_000_000)).toBe(35_000);
    expect(computeCommission(rules[3], 10_000)).toBe(10_000);
  });
  it("reverses commission proportionally", () => {
    expect(commissionReversal(80_000, 500_000, 1_000_000)).toBe(40_000);
    expect(commissionReversal(80_000, 2_000_000, 1_000_000)).toBe(80_000);
  });
});

describe("suggested offers", () => {
  it("are a little below the price, rounded, in any price range", () => {
    expect(suggestedOffers(1_200_000)).toEqual([1_140_000, 1_080_000, 1_020_000]); // Rs 12,000
    expect(suggestedOffers(4_500)).toEqual([4_200, 4_000, 3_800]); // $45
    for (const unit of [100, 250, 999, 50_000, 7_777_700]) for (const s of suggestedOffers(unit)) {
      expect(s).toBeGreaterThan(unit * 0.5);
      expect(s).toBeLessThan(unit);
    }
  });
});

describe("order state machine", () => {
  it("only allows role-appropriate transitions", () => {
    expect(canTransition("PAID", "CONFIRMED", "SELLER")).toBe(true);
    expect(canTransition("PAID", "CONFIRMED", "BUYER")).toBe(false);
    expect(canTransition("SHIPPED", "COMPLETED", "SELLER")).toBe(false);
    expect(canTransition("DELIVERED", "COMPLETED", "BUYER")).toBe(true);
    expect(canTransition("COMPLETED", "REFUNDED", "SELLER")).toBe(false);
  });
  it("aggregates multi-vendor status", () => {
    expect(aggregateOrderStatus(["SHIPPED", "SHIPPED"])).toBe("SHIPPED");
    expect(aggregateOrderStatus(["SHIPPED", "PROCESSING"])).toBe("PROCESSING");
    expect(aggregateOrderStatus(["CANCELLED", "DELIVERED"])).toBe("DELIVERED");
    // a refunded part is finished: it must not hold the rest of the order at "processing"
    expect(aggregateOrderStatus(["REFUNDED", "COMPLETED"])).toBe("COMPLETED");
    expect(aggregateOrderStatus(["REFUNDED", "SHIPPED"])).toBe("SHIPPED");
    expect(aggregateOrderStatus(["REFUNDED", "CANCELLED"])).toBe("REFUNDED");
  });
});

describe("pricing", () => {
  it("resolves unit price from variant, sale and list price", () => {
    expect(resolveUnitPrice({ priceMinor: 1000, salePriceMinor: 800, variantOverrideMinor: null })).toBe(800);
    expect(resolveUnitPrice({ priceMinor: 1000, salePriceMinor: 1200, variantOverrideMinor: null })).toBe(1000);
    expect(resolveUnitPrice({ priceMinor: 1000, salePriceMinor: 800, variantOverrideMinor: 1500 })).toBe(1500);
  });
  it("applies vendor and platform coupons with exact totals", () => {
    const totals = computeTotals(
      [
        { vendorId: "a", subtotalMinor: 600_000, shippingMinor: 25_000 },
        { vendorId: "b", subtotalMinor: 400_000, shippingMinor: 0 },
      ],
      [
        { code: "A10", scope: "VENDOR", vendorId: "a", type: "PERCENT", value: 10, minSubtotalMinor: null, maxDiscountMinor: null },
        { code: "ALL", scope: "PLATFORM", vendorId: null, type: "FIXED", value: 10_000, minSubtotalMinor: null, maxDiscountMinor: null },
      ],
    );
    expect(totals.groups[0].vendorDiscountMinor).toBe(60_000);
    expect(totals.groups.reduce((s, g) => s + g.platformDiscountMinor, 0)).toBe(10_000);
    expect(totals.grandTotalMinor).toBe(600_000 + 400_000 + 25_000 - 60_000 - 10_000);
    expect(totals.groups.reduce((s, g) => s + g.totalMinor, 0)).toBe(totals.grandTotalMinor);
  });
  it("respects coupon minimums and caps", () => {
    const c = { code: "X", scope: "PLATFORM" as const, vendorId: null, type: "PERCENT" as const, value: 50, minSubtotalMinor: 100_000, maxDiscountMinor: 20_000 };
    expect(couponDiscount(c, 50_000)).toBe(0);
    expect(couponDiscount(c, 200_000)).toBe(20_000);
  });
});
