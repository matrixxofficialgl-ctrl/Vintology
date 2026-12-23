import "server-only";
import { randomUUID } from "node:crypto";
import { db, type DbOrTx, type Tx } from "@/server/db";
import { fromMinor, toMinor } from "@/lib/money";
import { commissionReversal, resolveCommissionRule, computeCommission, type CommissionRuleInput } from "@/domain/commission";
import type { LedgerAccount } from "@/generated/prisma/client";

/**
 * Double-entry, append-only ledger. Every posting is a group of entries whose
 * amounts sum to zero. Balances are always derived by summing entries — there
 * is no editable balance column anywhere.
 */
interface Posting {
  account: LedgerAccount;
  vendorId?: string | null;
  amountMinor: number;
}

export async function post(
  tx: Tx,
  meta: { entryType: string; refType: string; refId: string; memo?: string; createdById?: string | null; currency?: string },
  postings: Posting[],
) {
  const nonZero = postings.filter((p) => p.amountMinor !== 0);
  const sum = nonZero.reduce((s, p) => s + p.amountMinor, 0);
  if (sum !== 0) throw new Error(`Unbalanced ledger posting (${meta.entryType} ${meta.refId}): ${sum}`);
  if (nonZero.length === 0) return;
  const txnGroupId = randomUUID();
  await tx.ledgerEntry.createMany({
    data: nonZero.map((p) => ({
      txnGroupId,
      account: p.account,
      vendorId: p.vendorId ?? null,
      amount: fromMinor(p.amountMinor),
      currency: meta.currency ?? "PKR",
      entryType: meta.entryType,
      refType: meta.refType,
      refId: meta.refId,
      memo: meta.memo,
      createdById: meta.createdById ?? null,
    })),
  });
}

async function alreadyPosted(tx: DbOrTx, entryType: string, refType: string, refId: string) {
  return (await tx.ledgerEntry.count({ where: { entryType, refType, refId } })) > 0;
}

// ------------------------------------------------------------------ commission

export async function loadCommissionRules(tx: DbOrTx): Promise<CommissionRuleInput[]> {
  const rules = await tx.commissionRule.findMany({ where: { isActive: true } });
  return rules.map((r) => ({
    id: r.id,
    scope: r.scope,
    categoryId: r.categoryId,
    vendorId: r.vendorId,
    type: r.type,
    percent: Number(r.percent.toString()),
    fixedMinor: toMinor(r.fixed),
    isActive: r.isActive,
  }));
}

export async function categoryIdPath(tx: DbOrTx, categoryId: string) {
  const ids: string[] = [];
  let cur: string | null = categoryId;
  for (let i = 0; cur && i < 5; i++) {
    ids.push(cur);
    const c: { parentId: string | null } | null = await tx.category.findUnique({ where: { id: cur }, select: { parentId: true } });
    cur = c?.parentId ?? null;
  }
  return ids;
}

/**
 * Commission for one vendor order, computed purely from server data.
 * Lines may span categories, so each line's base share is charged at its own
 * resolved rule; fixed fees apply once per vendor order (from the dominant rule).
 */
export async function computeVendorOrderCommission(
  tx: DbOrTx,
  vendorId: string,
  lines: { categoryId: string; kind: string; lineMinor: number }[],
  commissionBaseMinor: number,
) {
  const rules = await loadCommissionRules(tx);
  const subtotal = lines.reduce((s, l) => s + l.lineMinor, 0);
  let total = 0;
  let dominant: { rule: CommissionRuleInput | null; weight: number } = { rule: null, weight: -1 };
  for (const l of lines) {
    const rule = resolveCommissionRule(rules, { vendorId, categoryPath: await categoryIdPath(tx, l.categoryId), isService: l.kind === "SERVICE" });
    const share = subtotal > 0 ? Math.round((commissionBaseMinor * l.lineMinor) / subtotal) : 0;
    if (rule && rule.type !== "FIXED") total += computeCommission({ ...rule, type: "PERCENT", fixedMinor: 0 }, share);
    if (l.lineMinor > dominant.weight) dominant = { rule, weight: l.lineMinor };
  }
  if (dominant.rule && dominant.rule.type !== "PERCENT") total += dominant.rule.fixedMinor;
  const amount = Math.min(Math.max(total, 0), commissionBaseMinor);
  return { amountMinor: amount, rule: dominant.rule };
}

// ------------------------------------------------------------------ order money flows

/**
 * Record a vendor order sale once funds are captured (card at checkout, COD on
 * delivery, bank transfer on confirmation). Idempotent.
 */
export async function recordSale(tx: Tx, vendorOrderId: string, actorId: string | null = null) {
  if (await alreadyPosted(tx, "SALE", "vendor_order", vendorOrderId)) return;
  const vo = await tx.vendorOrder.findUniqueOrThrow({ where: { id: vendorOrderId }, include: { order: { select: { currency: true } } } });
  const buyerPaid = toMinor(vo.total);
  const commission = toMinor(vo.commissionAmount);
  const earnings = toMinor(vo.sellerEarnings);
  const platformFunded = earnings + commission - buyerPaid; // platform-coupon share
  await post(tx, { entryType: "SALE", refType: "vendor_order", refId: vo.id, currency: vo.order.currency, createdById: actorId, memo: "Sale captured" }, [
    { account: "PAYMENT_CLEARING", amountMinor: -buyerPaid },
    { account: "PLATFORM_PROMOTIONS", amountMinor: -platformFunded },
    { account: "VENDOR_PENDING", vendorId: vo.vendorId, amountMinor: earnings },
    { account: "PLATFORM_COMMISSION", amountMinor: commission },
  ]);
}

/** Move pending earnings (net of refunds) to available when the order completes. Idempotent. */
export async function releaseEarnings(tx: Tx, vendorOrderId: string) {
  if (!(await alreadyPosted(tx, "SALE", "vendor_order", vendorOrderId))) return;
  if (await alreadyPosted(tx, "RELEASE", "vendor_order", vendorOrderId)) return;
  const vo = await tx.vendorOrder.findUniqueOrThrow({ where: { id: vendorOrderId }, include: { order: { select: { currency: true } } } });
  const pendingForOrder = await tx.ledgerEntry.aggregate({
    where: { vendorId: vo.vendorId, account: "VENDOR_PENDING", OR: [{ refType: "vendor_order", refId: vo.id }, { refType: "refund", memo: `vo:${vo.id}` }] },
    _sum: { amount: true },
  });
  const amount = toMinor(pendingForOrder._sum.amount ?? 0);
  if (amount <= 0) return;
  await post(tx, { entryType: "RELEASE", refType: "vendor_order", refId: vo.id, currency: vo.order.currency, memo: "Order completed — funds released" }, [
    { account: "VENDOR_PENDING", vendorId: vo.vendorId, amountMinor: -amount },
    { account: "VENDOR_AVAILABLE", vendorId: vo.vendorId, amountMinor: amount },
  ]);
}

/**
 * Refund `refundMinor` of a vendor order to the buyer. The seller bears the
 * refund net of a proportional commission reversal, which the platform bears.
 */
export async function recordRefund(tx: Tx, refundId: string, actorId: string | null) {
  if (await alreadyPosted(tx, "REFUND", "refund", refundId)) return;
  const refund = await tx.refund.findUniqueOrThrow({ where: { id: refundId }, include: { vendorOrder: { include: { order: { select: { currency: true } } } } } });
  const vo = refund.vendorOrder;
  const sold = await alreadyPosted(tx, "SALE", "vendor_order", vo.id);
  if (!sold) return; // nothing was captured (e.g. unpaid COD) — no money to move
  const refundMinor = toMinor(refund.amount);
  const totalMinor = toMinor(vo.total);
  const reversal = commissionReversal(toMinor(vo.commissionAmount), refundMinor, totalMinor);
  // Platform-funded coupon share must reverse too, or the vendor keeps the
  // platform discount on a refunded order.
  const platformFunded = Math.max(0, toMinor(vo.sellerEarnings) + toMinor(vo.commissionAmount) - totalMinor);
  const promoReversal = totalMinor > 0 ? Math.round((platformFunded * refundMinor) / totalMinor) : 0;
  const released = await alreadyPosted(tx, "RELEASE", "vendor_order", vo.id);
  await post(tx, { entryType: "REFUND", refType: "refund", refId: refund.id, currency: vo.order.currency, memo: `vo:${vo.id}`, createdById: actorId }, [
    { account: "PAYMENT_CLEARING", amountMinor: refundMinor },
    { account: released ? "VENDOR_AVAILABLE" : "VENDOR_PENDING", vendorId: vo.vendorId, amountMinor: -(refundMinor - reversal + promoReversal) },
    { account: "PLATFORM_COMMISSION", amountMinor: -reversal },
    { account: "PLATFORM_PROMOTIONS", amountMinor: promoReversal },
  ]);
}

// ------------------------------------------------------------------ balances

/** Balances are per-currency: USD earnings must never merge into a PKR
 * withdrawable balance. vendorBalances() is the PKR payout view. */
export async function vendorBalancesByCurrency(vendorId: string, tx: DbOrTx = db) {
  const rows = await tx.ledgerEntry.groupBy({ by: ["currency", "account"], where: { vendorId }, _sum: { amount: true } });
  const out: Record<string, { pendingMinor: number; availableMinor: number; onHoldMinor: number; withdrawnMinor: number }> = {};
  for (const r of rows) {
    out[r.currency] ??= { pendingMinor: 0, availableMinor: 0, onHoldMinor: 0, withdrawnMinor: 0 };
    const v = toMinor(r._sum.amount ?? 0);
    if (r.account === "VENDOR_PENDING") out[r.currency].pendingMinor = v;
    if (r.account === "VENDOR_AVAILABLE") out[r.currency].availableMinor = v;
    if (r.account === "VENDOR_PAYOUT_HOLD") out[r.currency].onHoldMinor = v;
    if (r.account === "VENDOR_WITHDRAWN") out[r.currency].withdrawnMinor = v;
  }
  return out;
}

export async function vendorBalances(vendorId: string, tx: DbOrTx = db, currency = "PKR") {
  const rows = await tx.ledgerEntry.groupBy({ by: ["account"], where: { vendorId, currency }, _sum: { amount: true } });
  const get = (a: LedgerAccount) => toMinor(rows.find((r) => r.account === a)?._sum.amount ?? 0);
  return {
    pendingMinor: get("VENDOR_PENDING"),
    availableMinor: get("VENDOR_AVAILABLE"),
    onHoldMinor: get("VENDOR_PAYOUT_HOLD"),
    withdrawnMinor: get("VENDOR_WITHDRAWN"),
  };
}

export async function platformTotals(tx: DbOrTx = db, currency = "PKR") {
  const rows = await tx.ledgerEntry.groupBy({ by: ["account"], where: { currency }, _sum: { amount: true } });
  const get = (a: LedgerAccount) => toMinor(rows.find((r) => r.account === a)?._sum.amount ?? 0);
  return { commissionMinor: get("PLATFORM_COMMISSION"), promotionsMinor: -get("PLATFORM_PROMOTIONS"), clearingMinor: get("PAYMENT_CLEARING") };
}
