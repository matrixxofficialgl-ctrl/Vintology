import "server-only";
import { db } from "@/server/db";
import { assertVendorMember, type Actor } from "@/server/auth/actor";
import { invalid } from "@/server/errors";
import { toMinor } from "@/lib/money";
import { isMediaUrl } from "@/lib/media-url";
import { audit } from "./audit";
import { vendorBalances } from "./ledger";
import { notifyVendor } from "./notifications";
import type { Prisma } from "@/generated/prisma/client";

/** Seller control centre statistics — strictly scoped to the given vendor. */
export async function vendorDashboard(actor: Actor, vendorId: string, days = 30) {
  assertVendorMember(actor, vendorId);
  const since = new Date(Date.now() - days * 86_400_000);
  const [vendor, revenue, orders, pending, products, lowStock, pendingOffers, acceptedBargains, refunds, balances, series, topProducts] = await Promise.all([
    db.vendor.findUniqueOrThrow({ where: { id: vendorId }, include: { store: true } }),
    db.vendorOrder.aggregate({ where: { vendorId, status: { notIn: ["CANCELLED", "PENDING_PAYMENT"] } }, _sum: { total: true } }),
    db.vendorOrder.count({ where: { vendorId } }),
    db.vendorOrder.count({ where: { vendorId, status: { in: ["PENDING_PAYMENT", "PAID", "CONFIRMED", "PROCESSING", "READY_TO_SHIP", "CANCELLATION_REQUESTED"] } } }),
    db.listing.count({ where: { vendorId, deletedAt: null, status: { in: ["ACTIVE", "PAUSED", "OUT_OF_STOCK", "PENDING_REVIEW"] } } }),
    db.$queryRaw<{ id: string; name: string; stock: number; title: string; listingId: string }[]>`
      SELECT v.id, v.name, v.stock, l.title, l.id AS "listingId" FROM listing_variants v JOIN listings l ON l.id = v."listingId"
      WHERE l."vendorId" = ${vendorId} AND l."deletedAt" IS NULL AND v."isActive" AND v.stock <= v."lowStockAt" AND l.kind <> 'SERVICE'
      ORDER BY v.stock ASC LIMIT 10`,
    db.offer.count({ where: { vendorId, status: "PENDING" } }).then(async (p) => p + (await db.offer.count({ where: { vendorId, status: "COUNTERED", awaiting: "SELLER" } }))),
    db.offer.count({ where: { vendorId, status: { in: ["ACCEPTED", "CONVERTED"] } } }),
    db.refund.count({ where: { vendorOrder: { vendorId } } }),
    vendorBalances(vendorId),
    db.$queryRaw<{ d: string; revenue: string; orders: bigint }[]>`
      SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS d, COALESCE(SUM(total),0)::text AS revenue, COUNT(*)::bigint AS orders
      FROM vendor_orders WHERE "vendorId" = ${vendorId} AND "createdAt" >= ${since} AND status NOT IN ('CANCELLED', 'PENDING_PAYMENT')
      GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ title: string; units: bigint; revenue: string }[]>`
      SELECT oi."titleSnapshot" AS title, SUM(oi.quantity)::bigint AS units, SUM(oi."lineTotal")::text AS revenue
      FROM order_items oi JOIN vendor_orders vo ON vo.id = oi."vendorOrderId"
      WHERE vo."vendorId" = ${vendorId} AND vo.status NOT IN ('CANCELLED', 'PENDING_PAYMENT')
      GROUP BY 1 ORDER BY SUM(oi."lineTotal") DESC LIMIT 5`,
  ]);
  const byDay = new Map(series.map((r) => [r.d, r]));
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) dates.push(new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10));
  return {
    vendor,
    revenueMinor: toMinor(revenue._sum.total ?? 0),
    orders,
    pendingOrders: pending,
    products,
    lowStock,
    pendingOffers,
    acceptedBargains,
    refunds,
    rating: { avg: vendor.ratingAvg, count: vendor.ratingCount },
    balances,
    series: dates.map((d) => ({ date: d, revenueMinor: toMinor(byDay.get(d)?.revenue ?? 0), orders: Number(byDay.get(d)?.orders ?? 0) })),
    topProducts: topProducts.map((t) => ({ title: t.title, units: Number(t.units), revenueMinor: toMinor(t.revenue) })),
  };
}

export async function updateStoreSettings(
  actor: Actor,
  vendorId: string,
  input: { name: string; tagline?: string; description?: string; city?: string; logoUrl?: string; bannerUrl?: string; returnPolicy?: string; shippingPolicy?: string; handlingDays?: number; payoutBank?: string; payoutTitle?: string; payoutIbanLast4?: string; contactPhone?: string },
) {
  assertVendorMember(actor, vendorId);
  if (input.name.trim().length < 2) throw invalid("Store name is too short.");
  if (input.payoutIbanLast4 && !/^\d{4}$/.test(input.payoutIbanLast4)) throw invalid("Enter the last 4 digits of your account only.");
  const payoutMethod: Prisma.InputJsonValue | undefined =
    input.payoutBank && input.payoutTitle ? { type: "bank", bankName: input.payoutBank.slice(0, 60), accountTitle: input.payoutTitle.slice(0, 80), last4: input.payoutIbanLast4 ?? "" } : undefined;
  const okUrl = (u?: string) => (u && isMediaUrl(u) ? u : undefined);
  await db.$transaction(async (tx) => {
    const before = (await tx.vendorSettings.findUnique({ where: { vendorId }, select: { payoutMethod: true } }))?.payoutMethod as Record<string, string> | null | undefined;
    // An emptied field arrives as undefined, which Prisma would skip: store null so it's really cleared.
    // Logo and banner aren't on the settings form, so for those "not sent" does mean "keep".
    await tx.store.update({
      where: { vendorId },
      data: { name: input.name.trim().slice(0, 60), tagline: input.tagline?.slice(0, 120) ?? null, description: input.description?.slice(0, 3000) ?? null, city: input.city?.slice(0, 60) ?? null, logoUrl: okUrl(input.logoUrl), bannerUrl: okUrl(input.bannerUrl) },
    });
    await tx.vendorSettings.upsert({
      where: { vendorId },
      create: { vendorId, returnPolicy: input.returnPolicy ?? null, shippingPolicy: input.shippingPolicy ?? null, handlingDays: input.handlingDays ?? 2, ...(payoutMethod ? { payoutMethod } : {}) },
      update: { returnPolicy: input.returnPolicy ?? null, shippingPolicy: input.shippingPolicy ?? null, handlingDays: input.handlingDays ?? 2, ...(payoutMethod ? { payoutMethod } : {}) },
    });
    await tx.vendor.update({ where: { id: vendorId }, data: { contactPhone: input.contactPhone?.slice(0, 30) ?? null } });
    // Where the money goes is worth a trail and a warning: a hijacked session would change exactly this.
    const after = payoutMethod as Record<string, string> | undefined;
    if (after && ["bankName", "accountTitle", "last4"].some((k) => (before?.[k] ?? "") !== after[k])) {
      await audit(tx, { actorId: actor.userId, action: "vendor.payout_method", entityType: "vendor", entityId: vendorId, before: before ?? undefined, after });
      await notifyVendor(tx, vendorId, { category: "PAYOUT", title: "Payout details changed", body: "The bank details for your payouts were changed. If this wasn't you, change your password and contact support right away.", link: "/seller/settings", email: true });
    }
  });
}

export async function submitVerification(actor: Actor, vendorId: string, input: { legalName: string; businessRegNo?: string; documents: { type: string; storageKey: string }[] }) {
  assertVendorMember(actor, vendorId);
  if (input.legalName.trim().length < 2) throw invalid("Enter the legal/business name.");
  if (input.documents.length === 0) throw invalid("Upload at least one document.");
  // Ownership: private upload keys are bound to the uploader (see storage.ts).
  if (input.documents.some((d) => !d.storageKey.startsWith(`private/${actor.userId}/`))) throw invalid("Upload your documents again, then resubmit.");
  await db.$transaction([
    db.vendor.update({ where: { id: vendorId }, data: { legalName: input.legalName.trim(), businessRegNo: input.businessRegNo?.trim() || null, verificationStatus: "SUBMITTED" } }),
    db.vendorDocument.createMany({ data: input.documents.map((d) => ({ vendorId, type: d.type, storageKey: d.storageKey })) }),
  ]);
}

export async function vendorCustomers(actor: Actor, vendorId: string) {
  assertVendorMember(actor, vendorId);
  return db.$queryRaw<{ buyerId: string; name: string; orders: bigint; spent: string; last: Date }[]>`
    SELECT o."buyerId", u.name, COUNT(DISTINCT vo.id)::bigint AS orders, SUM(vo.total)::text AS spent, MAX(vo."createdAt") AS last
    FROM vendor_orders vo JOIN orders o ON o.id = vo."orderId" JOIN users u ON u.id = o."buyerId"
    WHERE vo."vendorId" = ${vendorId} AND vo.status <> 'CANCELLED'
    GROUP BY 1, 2 ORDER BY MAX(vo."createdAt") DESC LIMIT 200`;
}

export async function vendorReviews(actor: Actor, vendorId: string) {
  assertVendorMember(actor, vendorId);
  return db.review.findMany({ where: { vendorId }, orderBy: { createdAt: "desc" }, take: 100, include: { author: { select: { name: true } }, listing: { select: { title: true, slug: true } } } });
}

export async function vendorCoupons(actor: Actor, vendorId: string) {
  assertVendorMember(actor, vendorId);
  return db.coupon.findMany({ where: { vendorId }, orderBy: { createdAt: "desc" } });
}

export async function createVendorCoupon(actor: Actor, vendorId: string, input: { code: string; type: "PERCENT" | "FIXED"; value: number; minSubtotalMinor?: number | null; endsAt?: Date | null; usageLimit?: number | null }) {
  assertVendorMember(actor, vendorId);
  if (!actor.permissions.has("vendor.coupons")) throw invalid("Coupons are available to professional vendors.");
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,30}$/.test(code)) throw invalid("Use 3–30 letters, numbers or dashes.");
  if (input.type === "PERCENT" && !(input.value >= 1 && input.value <= 90)) throw invalid("Percentage must be between 1 and 90.");
  if (input.type === "FIXED" && !(input.value > 0)) throw invalid("Enter a discount amount.");
  if (input.endsAt && !(input.endsAt.getTime() > Date.now())) throw invalid("Choose an end date in the future.");
  if (input.usageLimit != null && !(Number.isInteger(input.usageLimit) && input.usageLimit > 0)) throw invalid("The usage limit must be a whole number above zero.");
  if (await db.coupon.findUnique({ where: { code } })) throw invalid("That code is already taken.");
  return db.coupon.create({
    data: {
      code,
      scope: "VENDOR",
      vendorId,
      type: input.type,
      value: input.type === "PERCENT" ? input.value.toFixed(2) : (input.value / 100).toFixed(2),
      minSubtotal: input.minSubtotalMinor ? (input.minSubtotalMinor / 100).toFixed(2) : null,
      endsAt: input.endsAt ?? null,
      usageLimit: input.usageLimit ?? null,
    },
  });
}

export async function toggleVendorCoupon(actor: Actor, couponId: string) {
  const c = await db.coupon.findUnique({ where: { id: couponId } });
  if (!c || !c.vendorId) throw invalid("Coupon not found.");
  assertVendorMember(actor, c.vendorId);
  await db.coupon.update({ where: { id: couponId }, data: { isActive: !c.isActive } });
}
