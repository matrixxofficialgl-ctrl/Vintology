/**
 * Commission engine — pure rule resolution and calculation (integer minor units).
 * Precedence: VENDOR > CATEGORY (deepest match first) > SERVICE (service listings) > GLOBAL.
 */
import { percentOf } from "@/lib/money";

export type CommissionScope = "GLOBAL" | "CATEGORY" | "VENDOR" | "SERVICE";
export type CommissionType = "PERCENT" | "FIXED" | "PERCENT_PLUS_FIXED";

export interface CommissionRuleInput {
  id: string;
  scope: CommissionScope;
  categoryId: string | null;
  vendorId: string | null;
  type: CommissionType;
  percent: number; // e.g. 8.5
  fixedMinor: number;
  isActive: boolean;
}

export interface CommissionContext {
  vendorId: string;
  /** category ids from the listing's own category up to the root: [child, sub, root] */
  categoryPath: string[];
  isService: boolean;
}

export function resolveCommissionRule(rules: CommissionRuleInput[], ctx: CommissionContext): CommissionRuleInput | null {
  const active = rules.filter((r) => r.isActive);
  const vendorRule = active.find((r) => r.scope === "VENDOR" && r.vendorId === ctx.vendorId);
  if (vendorRule) return vendorRule;
  for (const catId of ctx.categoryPath) {
    const rule = active.find((r) => r.scope === "CATEGORY" && r.categoryId === catId);
    if (rule) return rule;
  }
  if (ctx.isService) {
    const serviceRule = active.find((r) => r.scope === "SERVICE");
    if (serviceRule) return serviceRule;
  }
  return active.find((r) => r.scope === "GLOBAL") ?? null;
}

/** Commission on `baseMinor`, clamped to [0, base]. */
export function computeCommission(rule: CommissionRuleInput | null, baseMinor: number): number {
  if (!rule || baseMinor <= 0) return 0;
  let amount = 0;
  if (rule.type === "PERCENT" || rule.type === "PERCENT_PLUS_FIXED") amount += percentOf(baseMinor, rule.percent);
  if (rule.type === "FIXED" || rule.type === "PERCENT_PLUS_FIXED") amount += rule.fixedMinor;
  return Math.min(Math.max(amount, 0), baseMinor);
}

/**
 * Proportional commission reversal for a refund of `refundMinor` against a vendor
 * order whose buyer-paid total was `paidMinor` and commission `commissionMinor`.
 */
export function commissionReversal(commissionMinor: number, refundMinor: number, paidMinor: number): number {
  if (paidMinor <= 0 || refundMinor <= 0) return 0;
  const r = Math.round((commissionMinor * Math.min(refundMinor, paidMinor)) / paidMinor);
  return Math.min(r, commissionMinor);
}
