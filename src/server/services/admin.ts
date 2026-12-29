import "server-only";
import { cache } from "react";
import { storage } from "@/server/storage";
import { db } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, forbidden, invalid, notFound } from "@/server/errors";
import { fromMinor, toMinor } from "@/lib/money";
import { slugify } from "@/lib/slug";
import type { PermissionKey, RoleKey } from "@/domain/permissions";
import { platformTotals } from "./ledger";
import { notifyUsers, notifyVendor } from "./notifications";
import { audit } from "./audit";
import { setStaffRole } from "./staff";
import { search } from "@/server/search";
import type { CommissionScope, CommissionType, Prisma, VendorStatus, VerificationStatus } from "@/generated/prisma/client";

// ------------------------------------------------------------------ dashboard

function dayBuckets(days: number) {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) out.push(new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10));
  return out;
}

export async function adminDashboard(actor: Actor, days = 30) {
  requirePermission(actor, "admin.dashboard");
  const since = new Date(Date.now() - days * 86_400_000);
  const [gmv, orders, customers, activeVendors, products, activeBargains, pendingVendors, pendingListings, refunds, disputes, pendingPayouts, totals, completedOrders, newListings, featuredListings, promotionPaid, series] = await Promise.all([
    db.order.aggregate({ where: { currency: "PKR", status: { notIn: ["CANCELLED"] } }, _sum: { grandTotal: true } }),
    db.order.count(),
    db.user.count({ where: { deletedAt: null } }),
    db.vendor.count({ where: { status: "APPROVED", deletedAt: null } }),
    db.listing.count({ where: { status: "ACTIVE", deletedAt: null } }),
    db.offer.count({ where: { status: { in: ["PENDING", "COUNTERED"] } } }),
    db.vendor.count({ where: { status: "PENDING" } }),
    db.listing.count({ where: { status: "PENDING_REVIEW", deletedAt: null } }),
    db.refund.count({ where: { status: "REQUESTED" } }),
    db.dispute.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] } } }),
    db.payout.aggregate({ where: { status: { in: ["PENDING", "UNDER_REVIEW", "APPROVED", "PROCESSING"] } }, _sum: { amount: true }, _count: true }),
    actor.permissions.has("finance.view") ? platformTotals() : Promise.resolve(null),
    db.order.count({ where: { status: "COMPLETED" } }),
    db.listing.count({ where: { publishedAt: { gte: since }, status: "ACTIVE", deletedAt: null } }),
    db.listing.count({ where: { featuredUntil: { gt: new Date() }, status: "ACTIVE", deletedAt: null } }),
    actor.permissions.has("finance.view") ? db.promotionRequest.aggregate({ where: { paymentVerifiedAt: { not: null }, currency: "PKR" }, _sum: { price: true }, _count: true }) : null,
    db.$queryRaw<{ d: string; gmv: string; orders: bigint }[]>`
      SELECT to_char(date_trunc('day', "placedAt"), 'YYYY-MM-DD') AS d,
             COALESCE(SUM("grandTotal"), 0)::text AS gmv, COUNT(*)::bigint AS orders
      FROM orders WHERE "placedAt" >= ${since} AND status <> 'CANCELLED' AND currency = 'PKR'
      GROUP BY 1 ORDER BY 1`,
  ]);
  const byDay = new Map(series.map((r) => [r.d, r]));
  return {
    gmvMinor: toMinor(gmv._sum.grandTotal ?? 0),
    commissionMinor: totals?.commissionMinor ?? null,
    promotionsMinor: totals?.promotionsMinor ?? null,
    orders,
    completedOrders,
    newListings,
    featuredListings,
    promotionPaid: promotionPaid && { minor: toMinor(promotionPaid._sum.price ?? 0), count: promotionPaid._count },
    customers,
    activeVendors,
    products,
    activeBargains,
    pendingVendors,
    pendingListings,
    refunds,
    disputes,
    pendingPayoutsMinor: toMinor(pendingPayouts._sum.amount ?? 0),
    pendingPayoutsCount: pendingPayouts._count,
    series: dayBuckets(days).map((d) => ({ date: d, gmvMinor: toMinor(byDay.get(d)?.gmv ?? 0), orders: Number(byDay.get(d)?.orders ?? 0) })),
  };
}

/** Admin pages with a queue, and the permission that page needs. */
const QUEUES = {
  "/admin/listings": "listing.moderate",
  "/admin/vendors": "vendor.approve",
  "/admin/disputes": "dispute.resolve",
  "/admin/finance": "finance.view",
  "/admin/payments": "finance.view",
  "/admin/payouts": "payout.approve",
  "/admin/support": "support.handle",
  "/admin/reports": "report.handle",
  "/admin/promotions": "marketing.manage",
} satisfies Record<string, PermissionKey>;

/**
 * How many things are waiting for staff, keyed by admin page. Only pages the
 * actor may open are included. One query, because the menu asks on every admin
 * page; cached per request, so the dashboard shares the menu's answer.
 */
export const adminWaiting = cache(async (actor: Actor): Promise<Partial<Record<string, number>>> => {
  const allowed = Object.entries(QUEUES).filter(([, permission]) => actor.permissions.has(permission));
  if (allowed.length === 0) return {};
  const [row] = await db.$queryRaw<Record<string, number>[]>`
    SELECT (SELECT COUNT(*)::int FROM listings WHERE status = 'PENDING_REVIEW' AND "deletedAt" IS NULL) AS "/admin/listings",
           (SELECT COUNT(*)::int FROM vendors WHERE status = 'PENDING' AND "deletedAt" IS NULL) AS "/admin/vendors",
           (SELECT COUNT(*)::int FROM disputes WHERE status NOT IN ('RESOLVED', 'CLOSED')) AS "/admin/disputes",
           (SELECT COUNT(*)::int FROM refunds WHERE status = 'REQUESTED') AS "/admin/finance",
           (SELECT COUNT(*)::int FROM payments WHERE "needsReview") AS "/admin/payments",
           (SELECT COUNT(*)::int FROM payouts WHERE status NOT IN ('PAID', 'REJECTED')) AS "/admin/payouts",
           (SELECT COUNT(*)::int FROM support_tickets WHERE status = 'OPEN') AS "/admin/support",
           (SELECT COUNT(*)::int FROM reports WHERE status = 'OPEN') AS "/admin/reports",
           (SELECT COUNT(*)::int FROM promotion_requests WHERE status IN ('REQUESTED', 'PAYMENT_VERIFIED')) AS "/admin/promotions"`;
  return Object.fromEntries(allowed.map(([href]) => [href, row[href]]));
});

// ------------------------------------------------------------------ listing moderation

export async function moderationQueue(actor: Actor, status: "PENDING_REVIEW" | "REJECTED" | "ACTIVE" | "SUSPENDED" = "PENDING_REVIEW", kind?: "PRODUCT" | "CLASSIFIED" | "SERVICE") {
  requirePermission(actor, "listing.moderate");
  const rows = await db.listing.findMany({
    where: { status, deletedAt: null, ...(kind ? { kind } : {}) },
    orderBy: { updatedAt: "asc" },
    take: 100,
    include: { images: { take: 1, orderBy: { sortOrder: "asc" } }, category: { select: { name: true } }, vendor: { select: { id: true, status: true, verificationStatus: true, store: { select: { name: true, slug: true } } } } },
  });
  // Keyword-screening flags (category only) so moderators see why it queued.
  const flags = rows.length
    ? await db.fraudFlag.findMany({
        where: { targetType: "LISTING", targetId: { in: rows.map((r) => r.id) }, status: "OPEN", reason: { startsWith: "Keyword screening:" } },
        select: { targetId: true, reason: true },
      })
    : [];
  const byListing = new Map<string, string[]>();
  for (const f of flags) {
    const cats = f.reason.replace("Keyword screening: ", "").split(", ").filter(Boolean);
    byListing.set(f.targetId, [...new Set([...(byListing.get(f.targetId) ?? []), ...cats])]);
  }
  return rows.map((r) => ({ ...r, screeningCategories: byListing.get(r.id) ?? [] }));
}

export async function moderateListing(actor: Actor, listingId: string, decision: "APPROVE" | "REJECT" | "SUSPEND", reason?: string) {
  requirePermission(actor, "listing.moderate");
  if (decision !== "APPROVE" && !reason?.trim()) throw invalid("Give the seller a reason.");
  await db.$transaction(async (tx) => {
    const l = await tx.listing.findUnique({ where: { id: listingId }, include: { vendor: true } });
    if (!l || l.deletedAt) throw notFound("Listing");
    if (decision === "APPROVE" && l.vendor.status !== "APPROVED") throw invalid("The seller's account isn't approved, so this listing can't go live.");
    if (decision === "APPROVE" && l.status !== "PENDING_REVIEW" && l.status !== "SUSPENDED") throw invalid("Only listings pending review or suspended can be approved.");
    if (decision === "SUSPEND" && l.status === "SUSPENDED") throw invalid("This listing is already suspended.");
    // SUSPENDED can only be lifted by a moderator (APPROVE); sellers can't change it.
    const status = decision === "APPROVE" ? "ACTIVE" : decision === "REJECT" ? "REJECTED" : "SUSPENDED";
    await tx.listing.update({ where: { id: listingId }, data: { status, moderationNote: reason ?? null, publishedAt: decision === "APPROVE" ? (l.publishedAt ?? new Date()) : decision === "SUSPEND" ? null : l.publishedAt } });
    await tx.moderationAction.create({ data: { moderatorId: actor.userId, targetType: "listing", targetId: listingId, action: decision, reason } });
    await audit(tx, { actorId: actor.userId, action: `listing.${decision.toLowerCase()}`, entityType: "listing", entityId: listingId, before: { status: l.status }, after: { status, reason } });
    await notifyVendor(tx, l.vendorId, {
      category: "VERIFICATION",
      title: decision === "APPROVE" ? "Listing approved" : decision === "REJECT" ? "Listing needs changes" : "Listing suspended",
      body: decision === "APPROVE" ? `“${l.title}” is now live.` : `“${l.title}”: ${reason}`,
      link: `/seller/listings/${listingId}`,
    });
  });
  if (decision === "APPROVE") await search.indexListing(listingId);
  else await search.removeListing(listingId);
}

// ------------------------------------------------------------------ vendors

export async function listVendors(actor: Actor, status?: VendorStatus, verification?: VerificationStatus) {
  requirePermission(actor, "vendor.approve");
  return db.vendor.findMany({
    where: { deletedAt: null, ...(status ? { status } : {}), ...(verification ? { verificationStatus: verification } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { store: true, owner: { select: { name: true, email: true } }, _count: { select: { listings: true, vendorOrders: true } } },
  });
}

export async function setVendorStatus(actor: Actor, vendorId: string, status: VendorStatus, reason?: string) {
  requirePermission(actor, "vendor.approve");
  if ((status === "SUSPENDED" || status === "REJECTED") && !reason?.trim()) throw invalid("A reason is required.");
  await db.$transaction(async (tx) => {
    const v = await tx.vendor.findUnique({ where: { id: vendorId } });
    if (!v) throw notFound("Vendor");
    await tx.vendor.update({ where: { id: vendorId }, data: { status, suspendedReason: status === "SUSPENDED" ? reason : null } });
    if (status === "SUSPENDED") {
      // suspended sellers lose all live listings immediately
      await tx.listing.updateMany({ where: { vendorId, status: "ACTIVE" }, data: { status: "PAUSED", moderationNote: "Seller suspended" } });
    }
    await tx.moderationAction.create({ data: { moderatorId: actor.userId, targetType: "vendor", targetId: vendorId, action: status, reason } });
    await audit(tx, { actorId: actor.userId, action: `vendor.${status.toLowerCase()}`, entityType: "vendor", entityId: vendorId, before: { status: v.status }, after: { status, reason } });
    await notifyVendor(tx, vendorId, { category: "VERIFICATION", title: `Seller account ${status.toLowerCase()}`, body: reason ?? (status === "APPROVED" ? "You can now publish listings." : ""), link: "/seller", email: true });
  });
}

export async function setVerificationStatus(actor: Actor, vendorId: string, status: VerificationStatus, note?: string) {
  requirePermission(actor, "vendor.verify");
  await db.$transaction(async (tx) => {
    const v = await tx.vendor.findUnique({ where: { id: vendorId } });
    if (!v) throw notFound("Vendor");
    await tx.vendor.update({ where: { id: vendorId }, data: { verificationStatus: status } });
    await tx.vendorDocument.updateMany({ where: { vendorId, status: { in: ["SUBMITTED", "UNDER_REVIEW"] } }, data: { status, reviewedBy: actor.userId, reviewedAt: new Date(), note } });
    await audit(tx, { actorId: actor.userId, action: "vendor.verification", entityType: "vendor", entityId: vendorId, before: { verificationStatus: v.verificationStatus }, after: { verificationStatus: status, note } });
    await notifyVendor(tx, vendorId, { category: "VERIFICATION", title: `Verification: ${status.toLowerCase().replace("_", " ")}`, body: note ?? "", link: "/seller/settings", email: true });
  });
}

/** Sensitive: verification documents (strict permission). */
export async function vendorVerificationDetail(actor: Actor, vendorId: string) {
  requirePermission(actor, "vendor.verify");
  const v = await db.vendor.findUnique({ where: { id: vendorId }, include: { documents: true, store: true, owner: { select: { name: true, email: true, phone: true } } } });
  if (!v) throw notFound("Vendor");
  await audit(db, { actorId: actor.userId, action: "vendor.documents.view", entityType: "vendor", entityId: vendorId });
  // Short-lived signed URLs where the storage backend can sign (S3). On
  // R2/local this is null and the page shows the key instead of a link.
  const documents = await Promise.all(
    v.documents.map(async (d) => ({ ...d, viewUrl: await storage.presign(d.storageKey, 900).catch(() => null) })),
  );
  return { ...v, documents };
}

// ------------------------------------------------------------------ users

export async function listUsers(actor: Actor, q?: string, role?: RoleKey) {
  requirePermission(actor, "user.manage");
  return db.user.findMany({
    where: {
      deletedAt: null,
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
      ...(role ? { roles: { some: { role: { key: role } } } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, name: true, email: true, status: true, createdAt: true, lastLoginAt: true, isDemo: true, roles: { select: { role: { select: { key: true } } } } },
  });
}

export async function setUserStatus(actor: Actor, userId: string, status: "ACTIVE" | "SUSPENDED", reason?: string) {
  requirePermission(actor, "user.manage");
  if (userId === actor.userId) throw invalid("You can't change your own status.");
  await db.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: userId }, include: { roles: { include: { role: true } } } });
    if (!u) throw notFound("User");
    if (u.roles.some((r) => r.role.key === "super_admin") && !actor.roles.includes("super_admin")) throw forbidden("Only a super admin can change another super admin.");
    await tx.user.update({ where: { id: userId }, data: { status } });
    if (status === "SUSPENDED") await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.moderationAction.create({ data: { moderatorId: actor.userId, targetType: "user", targetId: userId, action: status === "SUSPENDED" ? "SUSPEND" : "RESTORE", reason } });
    await audit(tx, { actorId: actor.userId, action: `user.${status.toLowerCase()}`, entityType: "user", entityId: userId, before: { status: u.status }, after: { status, reason } });
  });
}

/** Kept for the Users page; all rules live in services/staff.ts. */
export async function setUserRole(actor: Actor, userId: string, role: RoleKey, grant: boolean) {
  await setStaffRole(actor, { userId }, role, grant);
}

// ------------------------------------------------------------------ commission & finance

export async function listCommissionRules(actor: Actor) {
  requirePermission(actor, "finance.view");
  return db.commissionRule.findMany({ orderBy: [{ scope: "asc" }, { createdAt: "asc" }], include: { category: { select: { name: true } }, vendor: { select: { store: { select: { name: true } } } } } });
}

export async function upsertCommissionRule(
  actor: Actor,
  input: { id?: string; scope: CommissionScope; categoryId?: string | null; vendorId?: string | null; type: CommissionType; percent: number; fixedMinor: number; isActive: boolean },
) {
  requirePermission(actor, "commission.configure");
  if (input.percent < 0 || input.percent > 50) throw invalid("Percentage must be between 0 and 50.");
  if (input.fixedMinor < 0) throw invalid("Fixed fee can't be negative.");
  if (input.scope === "CATEGORY" && !input.categoryId) throw invalid("Choose a category.");
  if (input.scope === "VENDOR" && !input.vendorId) throw invalid("Choose a vendor.");
  const data = {
    scope: input.scope,
    categoryId: input.scope === "CATEGORY" ? input.categoryId : null,
    vendorId: input.scope === "VENDOR" ? input.vendorId : null,
    type: input.type,
    percent: input.percent.toFixed(3),
    fixed: fromMinor(input.fixedMinor),
    isActive: input.isActive,
  };
  return db.$transaction(async (tx) => {
    const before = input.id ? await tx.commissionRule.findUnique({ where: { id: input.id } }) : null;
    const rule = input.id ? await tx.commissionRule.update({ where: { id: input.id }, data }) : await tx.commissionRule.create({ data });
    await audit(tx, { actorId: actor.userId, action: "commission.update", entityType: "commission_rule", entityId: rule.id, before, after: data });
    return rule;
  });
}

export async function financeOverview(actor: Actor) {
  requirePermission(actor, "finance.view");
  const [totals, entries, payouts, refunds, balances] = await Promise.all([
    platformTotals(),
    db.ledgerEntry.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { vendor: { select: { store: { select: { name: true } } } } } }),
    db.payout.findMany({ orderBy: { requestedAt: "desc" }, take: 100, include: { vendor: { select: { store: { select: { name: true } } } } } }),
    db.refund.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { vendorOrder: { select: { order: { select: { number: true, currency: true } } } } } }),
    db.ledgerEntry.groupBy({ by: ["vendorId", "account"], where: { vendorId: { not: null } }, _sum: { amount: true } }),
  ]);
  const vendorIds = [...new Set(balances.map((b) => b.vendorId!))];
  const stores = await db.store.findMany({ where: { vendorId: { in: vendorIds } }, select: { vendorId: true, name: true } });
  const sellerBalances = vendorIds.map((id) => {
    const of = (a: string) => toMinor(balances.find((b) => b.vendorId === id && b.account === a)?._sum.amount ?? 0);
    return { vendorId: id, store: stores.find((s) => s.vendorId === id)?.name ?? id, pendingMinor: of("VENDOR_PENDING"), availableMinor: of("VENDOR_AVAILABLE"), holdMinor: of("VENDOR_PAYOUT_HOLD"), withdrawnMinor: of("VENDOR_WITHDRAWN") };
  });
  return { totals, entries, payouts, refunds, sellerBalances };
}

// ------------------------------------------------------------------ categories & settings

export async function saveCategory(actor: Actor, input: { id?: string; name: string; parentId?: string | null; sortOrder?: number; isActive?: boolean }) {
  requirePermission(actor, "category.manage");
  const name = input.name.trim();
  if (name.length < 2) throw invalid("Name is too short.");
  const parent = input.parentId ? await db.category.findUnique({ where: { id: input.parentId } }) : null;
  if (input.parentId && !parent) throw invalid("Parent category not found.");
  if (parent && parent.depth >= 2) throw invalid("Categories can be nested at most three levels deep.");
  if (input.id && input.parentId === input.id) throw invalid("A category can't be its own parent.");
  // Moving a category moves everything under it: no loops, and nothing may end up deeper than three levels.
  const below: string[][] = [];
  if (input.id) {
    const all = await db.category.findMany({ select: { id: true, parentId: true } });
    for (let level = [input.id]; level.length && below.length < 5; ) {
      level = all.filter((c) => c.parentId && level.includes(c.parentId)).map((c) => c.id);
      if (level.length) below.push(level);
    }
    if (parent && below.flat().includes(parent.id)) throw invalid("A category can't be moved under one of its own subcategories.");
    if (parent && parent.depth + 1 + below.length > 2) throw invalid("Categories can be nested at most three levels deep.");
  }
  let slug = "";
  if (!input.id) {
    const base = slugify(name);
    if (!base) throw invalid("Use Latin letters or numbers in the name; it becomes the web address.");
    if (await db.category.findFirst({ where: { parentId: parent?.id ?? null, name: { equals: name, mode: "insensitive" } }, select: { id: true } })) throw conflict(`${name} already exists here.`);
    // Addresses are unique across the whole tree; fall back to the parent's full one when the short one is taken.
    const options = parent ? [`${base}-${parent.slug.split("-")[0]}`, `${base}-${parent.slug}`] : [base];
    const taken = new Set((await db.category.findMany({ where: { slug: { in: options } }, select: { slug: true } })).map((c) => c.slug));
    const free = options.find((o) => !taken.has(o));
    if (!free) throw conflict(`The web address “${options[0]}” is already used by another category. Choose a different name.`);
    slug = free;
  }
  const data = { name, parentId: parent?.id ?? null, depth: parent ? parent.depth + 1 : 0, sortOrder: input.sortOrder ?? 0, isActive: input.isActive ?? true };
  const result = input.id
    ? (await db.$transaction([
        db.category.update({ where: { id: input.id }, data }),
        ...below.map((ids, i) => db.category.updateMany({ where: { id: { in: ids } }, data: { depth: data.depth + 1 + i } })),
      ]))[0]
    : await db.category.create({ data: { ...data, slug } });
  await audit(db, { actorId: actor.userId, action: input.id ? "category.update" : "category.create", entityType: "category", entityId: result.id, after: data });
  return result;
}

export async function adminCategories(actor: Actor) {
  requirePermission(actor, "category.manage");
  return db.category.findMany({ orderBy: [{ depth: "asc" }, { sortOrder: "asc" }], include: { _count: { select: { listings: true, children: true } } } });
}

export const DEFAULT_SETTINGS: Record<string, Prisma.InputJsonValue> = {
  "moderation.autoApproveVerified": true,
  "moderation.keywordScreening": true,
  "checkout.guestEnabled": false,
  "bargain.checkoutWindowHours": 48,
  "orders.autoCompleteDays": 7,
  "monetisation.commissions": false,
};

/** Whether new orders are charged commission (read by checkout from the same row). */
export const commissionsCharged = async () => (await db.platformSetting.findUnique({ where: { key: "monetisation.commissions" } }))?.value === true;

export async function getSettings(actor: Actor) {
  requirePermission(actor, "settings.manage");
  const rows = await db.platformSetting.findMany();
  return Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, rows.find((r) => r.key === k)?.value ?? DEFAULT_SETTINGS[k]]));
}

export async function updateSetting(actor: Actor, key: string, value: Prisma.InputJsonValue) {
  requirePermission(actor, "settings.manage");
  if (!Object.hasOwn(DEFAULT_SETTINGS, key)) throw invalid("Unknown setting.");
  if (typeof value !== typeof DEFAULT_SETTINGS[key]) throw invalid("Invalid value type.");
  if (typeof value === "number" && !(Number.isInteger(value) && value >= 1 && value <= 720)) throw invalid("Enter a whole number from 1 to 720.");
  const before = await db.platformSetting.findUnique({ where: { key } });
  await db.platformSetting.upsert({ where: { key }, create: { key, value, updatedBy: actor.userId }, update: { value, updatedBy: actor.userId } });
  await audit(db, { actorId: actor.userId, action: "setting.update", entityType: "setting", entityId: key, before: before?.value, after: value });
}

// ------------------------------------------------------------------ reports, logs, disputes, offers

export async function listReports(actor: Actor, status: "OPEN" | "RESOLVED" | "DISMISSED" = "OPEN") {
  requirePermission(actor, "report.handle");
  const [reports, flags] = await Promise.all([
    db.report.findMany({ where: { status }, orderBy: { createdAt: "desc" }, take: 200, include: { reporter: { select: { name: true } } } }),
    db.fraudFlag.findMany({ where: { status: "OPEN" }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return { reports, flags };
}

export async function handleReport(actor: Actor, reportId: string, status: "RESOLVED" | "DISMISSED") {
  requirePermission(actor, "report.handle");
  await db.report.update({ where: { id: reportId }, data: { status, handledById: actor.userId, handledAt: new Date() } });
  await db.moderationAction.create({ data: { moderatorId: actor.userId, targetType: "report", targetId: reportId, action: status } });
}

export async function auditLogs(actor: Actor, q?: string) {
  requirePermission(actor, "audit.view");
  return db.auditLog.findMany({
    where: q ? { OR: [{ action: { contains: q, mode: "insensitive" } }, { entityId: q }, { entityType: q }] } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { actor: { select: { name: true, email: true } } },
  });
}

export async function adminOrders(actor: Actor, status?: string) {
  requirePermission(actor, "order.manage_all");
  return db.vendorOrder.findMany({
    where: status ? { status: status as never } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { order: { select: { number: true, placedAt: true, currency: true, paymentMethod: true, buyer: { select: { name: true } } } }, vendor: { select: { store: { select: { name: true } } } } },
  });
}

export async function adminDisputes(actor: Actor) {
  requirePermission(actor, "dispute.resolve");
  return db.dispute.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 100,
    include: { vendorOrder: { select: { id: true, total: true, status: true, order: { select: { number: true, currency: true } }, vendor: { select: { store: { select: { name: true } } } } } }, openedBy: { select: { name: true } }, messages: { orderBy: { createdAt: "asc" } } },
  });
}

export async function adminOffers(actor: Actor, statuses: string[]) {
  requirePermission(actor, "admin.dashboard");
  return db.offer.findMany({
    where: { status: { in: statuses as never[] } },
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: { listing: { select: { title: true, slug: true } }, buyer: { select: { name: true } }, vendor: { select: { store: { select: { name: true } } } }, _count: { select: { events: true } } },
  });
}

export async function broadcast(actor: Actor, title: string, body: string) {
  requirePermission(actor, "marketing.manage");
  title = title.trim();
  body = body.trim();
  if (title.length < 3 || body.length < 3) throw invalid("Write a title and a message first.");
  const users = await db.user.findMany({ where: { status: "ACTIVE", deletedAt: null }, select: { id: true } });
  await notifyUsers(db, users.map((u) => u.id), { category: "PROMOTION", title, body });
  await audit(db, { actorId: actor.userId, action: "notification.broadcast", entityType: "notification", entityId: "all", after: { title } });
  return users.length;
}


// ------------------------------------------------------------------ customer account stats (Requirement 9: verified/pending breakdown)

/**
 * Verification and status breakdown for the admin dashboard.
 * Returns actual DB counts, never mock data.
 */
export async function customerAccountStats(actor: Actor) {
  requirePermission(actor, "admin.dashboard");
  const [
    total,
    emailVerified,
    emailUnverified,
    suspended,
    deactivated,
    lastDay,
    lastWeek,
  ] = await Promise.all([
    db.user.count({ where: { deletedAt: null } }),
    db.user.count({ where: { deletedAt: null, emailVerifiedAt: { not: null } } }),
    db.user.count({ where: { deletedAt: null, emailVerifiedAt: null } }),
    db.user.count({ where: { deletedAt: null, status: "SUSPENDED" } }),
    db.user.count({ where: { deletedAt: null, status: "DEACTIVATED" } }),
    db.user.count({ where: { deletedAt: null, createdAt: { gt: new Date(Date.now() - 86_400_000) } } }),
    db.user.count({ where: { deletedAt: null, createdAt: { gt: new Date(Date.now() - 7 * 86_400_000) } } }),
  ]);
  return {
    total,
    emailVerified,
    emailUnverified,
    pendingVerification: emailUnverified, // alias used in dashboard UI
    suspended,
    deactivated,
    active: total - suspended - deactivated,
    newLastDay: lastDay,
    newLastWeek: lastWeek,
  };
}
