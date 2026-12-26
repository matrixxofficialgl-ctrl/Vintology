import "server-only";
import { db } from "@/server/db";
import { assertVendorMember, requirePermission, type Actor } from "@/server/auth/actor";
import { forbidden, invalid, notFound } from "@/server/errors";
import { formatMoney, fromMinor, toMinor } from "@/lib/money";
import { post, vendorBalances } from "./ledger";
import { notifyVendor } from "./notifications";
import { audit } from "./audit";
import type { PayoutStatus, Prisma } from "@/generated/prisma/client";

const MIN_PAYOUT_MINOR = 100_000; // Rs 1,000

/** Vendor requests a withdrawal. Funds move AVAILABLE → PAYOUT_HOLD immediately. */
export async function requestPayout(actor: Actor, vendorId: string, amountMinor: number) {
  requirePermission(actor, "vendor.payouts");
  assertVendorMember(actor, vendorId);
  if (!Number.isInteger(amountMinor) || amountMinor < MIN_PAYOUT_MINOR) throw invalid(`The minimum payout is ${formatMoney(fromMinor(MIN_PAYOUT_MINOR))}.`);
  const vendor = await db.vendor.findUniqueOrThrow({ where: { id: vendorId }, include: { settings: true } });
  if (vendor.status !== "APPROVED") throw forbidden("Payouts are unavailable while your account is not active.");
  if (vendor.verificationStatus !== "VERIFIED") throw forbidden("Payouts require completed identity verification (KYC). Finish verification in Store Settings, then request a payout.");
  const method = vendor.settings?.payoutMethod;
  if (!method) throw invalid("Add payout details in Store Settings first.");

  return db.$transaction(async (tx) => {
    // lock the vendor row so concurrent requests can't overdraw
    await tx.$executeRaw`SELECT id FROM vendors WHERE id = ${vendorId} FOR UPDATE`;
    const { availableMinor } = await vendorBalances(vendorId, tx);
    if (amountMinor > availableMinor) throw invalid(`You can withdraw up to ${formatMoney(fromMinor(availableMinor))}.`);
    const payout = await tx.payout.create({ data: { vendorId, amount: fromMinor(amountMinor), method: method as Prisma.InputJsonValue } });
    await post(tx, { entryType: "PAYOUT_REQUEST", refType: "payout", refId: payout.id, createdById: actor.userId }, [
      { account: "VENDOR_AVAILABLE", vendorId, amountMinor: -amountMinor },
      { account: "VENDOR_PAYOUT_HOLD", vendorId, amountMinor },
    ]);
    return payout;
  });
}

const NEXT: Record<string, PayoutStatus[]> = {
  PENDING: ["UNDER_REVIEW", "APPROVED", "REJECTED"],
  UNDER_REVIEW: ["APPROVED", "REJECTED"],
  APPROVED: ["PROCESSING", "PAID", "REJECTED"],
  PROCESSING: ["PAID", "REJECTED"],
};

/** Admin moves a payout through review. PAID and REJECTED write ledger entries. */
export async function updatePayoutStatus(actor: Actor, payoutId: string, to: PayoutStatus, opts: { reference?: string; note?: string } = {}) {
  requirePermission(actor, "payout.approve");
  await db.$transaction(async (tx) => {
    const p = await tx.payout.findUnique({ where: { id: payoutId }, include: { vendor: { select: { verificationStatus: true, status: true } } } });
    if (!p) throw notFound("Payout");
    if (!NEXT[p.status]?.includes(to)) throw invalid(`Can't move a ${p.status.toLowerCase()} payout to ${to.toLowerCase()}.`);
    if (to === "PAID" && !opts.reference?.trim()) throw invalid("Enter the bank/transfer reference.");
    // KYC gate at the point money leaves, not just at request time: a vendor
    // suspended/unverified after requesting must not be paid out.
    if (to === "PAID" && p.vendor.verificationStatus !== "VERIFIED") throw forbidden("This vendor has not completed identity verification (KYC), so the payout cannot be marked paid.");
    if (to === "PAID" && p.vendor.status !== "APPROVED") throw forbidden("This vendor's account is not active, so the payout cannot be marked paid.");
    const r = await tx.payout.updateMany({
      where: { id: payoutId, status: p.status },
      data: { status: to, reviewedById: actor.userId, reviewedAt: new Date(), reference: opts.reference ?? p.reference, note: opts.note ?? p.note, ...(to === "PAID" ? { paidAt: new Date() } : {}) },
    });
    if (r.count !== 1) throw invalid("This payout was just updated.");
    const amount = toMinor(p.amount);
    if (to === "PAID") {
      await post(tx, { entryType: "PAYOUT_PAID", refType: "payout", refId: p.id, createdById: actor.userId }, [
        { account: "VENDOR_PAYOUT_HOLD", vendorId: p.vendorId, amountMinor: -amount },
        { account: "VENDOR_WITHDRAWN", vendorId: p.vendorId, amountMinor: amount },
      ]);
    }
    if (to === "REJECTED") {
      await post(tx, { entryType: "PAYOUT_REJECTED", refType: "payout", refId: p.id, createdById: actor.userId }, [
        { account: "VENDOR_PAYOUT_HOLD", vendorId: p.vendorId, amountMinor: -amount },
        { account: "VENDOR_AVAILABLE", vendorId: p.vendorId, amountMinor: amount },
      ]);
    }
    await audit(tx, { actorId: actor.userId, action: `payout.${to.toLowerCase()}`, entityType: "payout", entityId: p.id, before: { status: p.status }, after: { status: to, reference: opts.reference } });
    await notifyVendor(tx, p.vendorId, { category: "PAYOUT", title: `Payout ${to.toLowerCase().replace("_", " ")}`, body: `${formatMoney(p.amount)} payout is now ${to.toLowerCase().replace("_", " ")}.`, link: "/seller/payouts", email: to === "PAID" || to === "REJECTED" });
  });
}

export async function vendorFinance(actor: Actor, vendorId: string) {
  assertVendorMember(actor, vendorId, "finance.view");
  const [balances, payouts, entries] = await Promise.all([
    vendorBalances(vendorId),
    db.payout.findMany({ where: { vendorId }, orderBy: { requestedAt: "desc" }, take: 50 }),
    db.ledgerEntry.findMany({ where: { vendorId }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  return { balances, payouts, entries, minPayoutMinor: MIN_PAYOUT_MINOR };
}
