import "server-only";
import { cache } from "react";
import { z } from "zod";
import { db, type Tx } from "@/server/db";
import { assertVendorMember, requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, forbidden, invalid, notFound } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { fromMinor, toMinor } from "@/lib/money";
import { canMovePromotion, needsCategory, needsListing, needsStore, OPEN_STATUSES, openKey, PLACEMENT_KEYS, PROMOTION_STATUS, promotionEnd, type PlacementKey, type PromotionStatusKey } from "@/domain/promotions";
import { Prisma } from "@/generated/prisma/client";
import { moneyInput } from "@/schemas/listing";
import { PUBLIC_LISTING_WHERE, publicListingSelect } from "./listing-shapes";
import { audit } from "./audit";
import { notifyVendor } from "./notifications";

/**
 * Paid placements. Two switches, both off by default and Super Admin only:
 *  - promotions.enabled: sellers can see plans and ask; running promotions show on the site
 *  - promotions.manualPayments: staff may ask for and confirm payments
 * With the second off nothing can be paid for, so nothing can start (the database
 * also refuses a scheduled promotion without a verified payment).
 */
const ENABLED = "promotions.enabled";
const PAYMENTS = "promotions.manualPayments";
const INSTRUCTIONS = "promotions.paymentInstructions";

export const promotionSwitches = cache(async () => {
  const rows = await db.platformSetting.findMany({ where: { key: { in: [ENABLED, PAYMENTS, INSTRUCTIONS] } } });
  const get = (key: string) => rows.find((r) => r.key === key)?.value;
  const text = get(INSTRUCTIONS);
  return { enabled: get(ENABLED) === true, payments: get(PAYMENTS) === true, instructions: typeof text === "string" ? text : "" };
});

/** Prices, publishing and the switches wait for the owner: only Super Admin holds role.manage. */
const requireOwner = (actor: Actor) => {
  if (!actor.permissions.has("role.manage")) throw forbidden("Only a Super Admin can do this.");
};

export async function setPromotionSwitches(actor: Actor, input: { enabled: boolean; payments: boolean; instructions?: string }) {
  requireOwner(actor);
  const instructions = (input.instructions ?? "").trim().slice(0, 1000);
  if (input.payments && !instructions) throw invalid("Write how sellers should pay first.", { instructions: ["Write how sellers should pay."] });
  if (input.enabled && (await db.promotionPlan.count({ where: { status: "PUBLISHED" } })) === 0) throw invalid("Publish at least one plan before opening promotions to sellers.");
  const next = { [ENABLED]: input.enabled, [PAYMENTS]: input.payments, [INSTRUCTIONS]: instructions };
  await db.$transaction(async (tx) => {
    const before = await tx.platformSetting.findMany({ where: { key: { in: Object.keys(next) } } });
    for (const [key, value] of Object.entries(next)) {
      const old = before.find((b) => b.key === key)?.value;
      if (old === value) continue;
      await tx.platformSetting.upsert({ where: { key }, create: { key, value, updatedBy: actor.userId }, update: { value, updatedBy: actor.userId } });
      await audit(tx, { actorId: actor.userId, action: "setting.update", entityType: "setting", entityId: key, before: old, after: value });
    }
  });
  await syncPromotions();
}

// ------------------------------------------------------------------ plans and campaigns

const wholeOrEmpty = (min: number, max: number) =>
  z.union([z.literal("").transform(() => null), z.null(), z.coerce.number().int("Use a whole number.").min(min).max(max)]);

const planInput = z.object({
  name: z.string().trim().min(3, "Use at least 3 characters.").max(80),
  description: z.string().trim().max(300).nullish().transform((v) => v || null),
  placements: z.array(z.enum(PLACEMENT_KEYS as [PlacementKey, ...PlacementKey[]])).transform((v) => [...new Set(v)]),
  durationDays: wholeOrEmpty(1, 365),
  maxListings: z.coerce.number().int().min(1).max(50),
  slots: wholeOrEmpty(1, 1000),
  price: z.union([z.literal("").transform(() => null), z.null(), moneyInput]).refine((v) => v !== 0, "Enter a price above zero."),
});

const planFacts = (p: { name: string; price: { toString(): string } | null; durationDays: number | null; placements: string[]; maxListings: number; slots: number | null; status: string }) => ({
  name: p.name, price: p.price?.toString() ?? null, durationDays: p.durationDays, placements: p.placements, maxListings: p.maxListings, slots: p.slots, status: p.status,
});

export async function savePlan(actor: Actor, id: string, input: unknown) {
  requirePermission(actor, "marketing.manage");
  const d = planInput.parse(input);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM promotion_plans WHERE id = ${id} FOR UPDATE`;
    const before = await tx.promotionPlan.findUnique({ where: { id } });
    if (!before) throw notFound("Plan");
    if (before.status === "PUBLISHED") {
      requireOwner(actor);
      if (d.price === null || d.durationDays === null || d.placements.length === 0) throw invalid("A published plan needs a price, a duration and a placement. Move it back to draft first.");
    }
    const after = await tx.promotionPlan.update({ where: { id }, data: { ...d, price: d.price === null ? null : fromMinor(d.price) } });
    await audit(tx, { actorId: actor.userId, action: "promotion.plan_update", entityType: "promotion_plan", entityId: id, before: planFacts(before), after: planFacts(after) });
  });
}

export async function setPlanStatus(actor: Actor, id: string, status: "DRAFT" | "PUBLISHED" | "ARCHIVED") {
  requirePermission(actor, "marketing.manage");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM promotion_plans WHERE id = ${id} FOR UPDATE`;
    const p = await tx.promotionPlan.findUnique({ where: { id } });
    if (!p) throw notFound("Plan");
    if (status === "PUBLISHED") {
      requireOwner(actor);
      if (p.price === null || p.durationDays === null || p.placements.length === 0) throw invalid("Set a price, a duration and at least one placement before publishing.");
    }
    await tx.promotionPlan.update({ where: { id }, data: { status } });
    await audit(tx, { actorId: actor.userId, action: "promotion.plan_status", entityType: "promotion_plan", entityId: id, before: { status: p.status }, after: { status } });
  });
}

const campaignInput = z
  .object({
    title: z.string().trim().min(3, "Use at least 3 characters.").max(60),
    subtitle: z.string().trim().max(140).nullish().transform((v) => v || null),
    startsAt: z.date({ error: "Choose a start date." }),
    endsAt: z.date({ error: "Choose an end date." }),
    isActive: z.boolean(),
  })
  .refine((c) => c.endsAt > c.startsAt, { path: ["endsAt"], message: "The end must be after the start." });

export async function saveCampaign(actor: Actor, id: string | null, input: unknown) {
  requirePermission(actor, "marketing.manage");
  const d = campaignInput.parse(input);
  await db.$transaction(async (tx) => {
    const before = id ? await tx.promotionCampaign.findUnique({ where: { id } }) : null;
    if (id && !before) throw notFound("Campaign");
    const c = id ? await tx.promotionCampaign.update({ where: { id }, data: d }) : await tx.promotionCampaign.create({ data: d });
    await audit(tx, { actorId: actor.userId, action: id ? "promotion.campaign_update" : "promotion.campaign_create", entityType: "promotion_campaign", entityId: c.id, before, after: d });
  });
}

// ------------------------------------------------------------------ status changes

async function lockRequest(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM promotion_requests WHERE id = ${id} FOR UPDATE`;
  const r = await tx.promotionRequest.findUnique({ where: { id }, include: { placements: true } });
  if (!r) throw notFound("Promotion");
  return r;
}
type Locked = Awaited<ReturnType<typeof lockRequest>>;

/** Every status change goes through here, so each one is checked and leaves a history line. */
async function move(tx: Tx, r: Locked, to: PromotionStatusKey, by: "admin" | "seller" | "job", actorId: string | null, data: Prisma.PromotionRequestUncheckedUpdateInput = {}, note?: string) {
  if (!canMovePromotion(r.status, to, by)) throw conflict(`This promotion is “${PROMOTION_STATUS[r.status].label.toLowerCase()}”, so that isn't possible any more.`);
  await tx.promotionRequest.update({ where: { id: r.id }, data: { ...data, status: to } });
  if (!OPEN_STATUSES.includes(to)) await tx.promotionPlacement.updateMany({ where: { requestId: r.id }, data: { openKey: null } });
  await tx.promotionEvent.create({ data: { requestId: r.id, fromStatus: r.status, toStatus: to, actorId, note } });
  if (by === "admin") await audit(tx, { actorId, action: "promotion.status", entityType: "promotion_request", entityId: r.id, before: { status: r.status }, after: { status: to, note } });
  if (by !== "seller") await notifyVendor(tx, r.vendorId, { category: "PROMOTION", title: `${PROMOTION_STATUS[to].label}: ${r.planName}`, body: note ?? "See the details in Seller Centre.", link: "/seller/promotions" });
}

const snapshotViews = (tx: Tx, requestId: string, column: "viewsStart" | "viewsEnd") =>
  tx.$executeRaw`UPDATE promotion_placements p SET ${Prisma.raw(`"${column}"`)} = l."viewCount" FROM listings l WHERE p."requestId" = ${requestId} AND l.id = p."listingId"`;

/**
 * Starts and ends promotions that are due, then makes the "featured" marks on
 * listings and stores match what is really running. Safe to run at any time.
 */
export async function syncPromotions(now = new Date()) {
  const due = await db.promotionRequest.findMany({ where: { OR: [{ status: "APPROVED", startsAt: { lte: now } }, { status: "ACTIVE", endsAt: { lte: now } }] }, select: { id: true }, take: 200 });
  let changed = 0;
  for (const { id } of due) {
    await db.$transaction(async (tx) => {
      let r = await lockRequest(tx, id);
      if (r.status === "APPROVED" && r.startsAt! <= now) {
        await move(tx, r, "ACTIVE", "job", null);
        await snapshotViews(tx, id, "viewsStart");
        changed++;
        r = { ...r, status: "ACTIVE" };
      }
      if (r.status === "ACTIVE" && r.endsAt! <= now) {
        await move(tx, r, "EXPIRED", "job", null);
        await snapshotViews(tx, id, "viewsEnd");
        changed++;
      }
    });
  }
  // read directly: the cached switches may be older than a change made in this request
  const on = (await db.platformSetting.findUnique({ where: { key: ENABLED } }))?.value === true;
  await mark("listings", "listingId", "PRODUCT_FEATURED", on, now);
  await mark("stores", "storeId", "STORE_FEATURED", on, now);
  return changed;
}

/** Raw SQL so "updatedAt" (used by the sitemap) doesn't move. */
const mark = (table: "listings" | "stores", column: "listingId" | "storeId", type: PlacementKey, on: boolean, now: Date) => db.$executeRaw`
  WITH running AS (
    SELECT p.${Prisma.raw(`"${column}"`)} AS id, MAX(r."endsAt") AS until
    FROM promotion_placements p JOIN promotion_requests r ON r.id = p."requestId"
    WHERE ${on} AND p.type = ${type}::"PlacementType" AND r.status = 'ACTIVE' AND r."endsAt" > ${now}
    GROUP BY 1)
  UPDATE ${Prisma.raw(table)} t SET "featuredUntil" = want.until
  FROM (SELECT x.id, running.until FROM ${Prisma.raw(table)} x LEFT JOIN running ON running.id = x.id WHERE x."featuredUntil" IS NOT NULL OR running.id IS NOT NULL) want
  WHERE t.id = want.id AND t."featuredUntil" IS DISTINCT FROM want.until`;

// ------------------------------------------------------------------ sellers

const requestInput = z.object({
  planId: z.string().min(1),
  listingIds: z.array(z.string().min(1)).max(50).transform((v) => [...new Set(v)]),
  categoryId: z.string().nullish().transform((v) => v || null),
  note: z.string().trim().max(500).nullish().transform((v) => v || null),
  idempotencyKey: z.string().min(8).max(80),
});

export async function requestPromotion(actor: Actor, vendorId: string, input: unknown) {
  assertVendorMember(actor, vendorId);
  await rateLimit("promotion", actor.userId);
  if (!(await promotionSwitches()).enabled) throw forbidden("Promotions aren't open yet.");
  const d = requestInput.parse(input);
  const same = () => db.promotionRequest.findFirst({ where: { idempotencyKey: d.idempotencyKey, vendorId }, select: { id: true } });
  const repeated = await same();
  if (repeated) return repeated;
  try {
    return await db.$transaction(async (tx) => {
      const [plan, vendor] = await Promise.all([tx.promotionPlan.findUnique({ where: { id: d.planId } }), tx.vendor.findUnique({ where: { id: vendorId }, include: { store: { select: { id: true } } } })]);
      if (!plan || plan.status !== "PUBLISHED" || !plan.price || !plan.durationDays) throw invalid("Choose one of the plans on offer.", { planId: ["Choose a plan."] });
      if (!vendor || vendor.deletedAt || vendor.status !== "APPROVED") throw forbidden("Your seller account has to be approved before you can promote anything.");
      const types = plan.placements as PlacementKey[];
      if (needsListing(types)) {
        if (d.listingIds.length === 0) throw invalid("Choose what to promote.", { listingIds: ["Choose at least one listing."] });
        if (d.listingIds.length > plan.maxListings) throw invalid(`This plan covers ${plan.maxListings} ${plan.maxListings === 1 ? "listing" : "listings"}.`, { listingIds: ["Too many listings for this plan."] });
        const ok = await tx.listing.count({ where: { AND: [PUBLIC_LISTING_WHERE, { id: { in: d.listingIds }, vendorId }] } });
        if (ok !== d.listingIds.length) throw invalid("Only your own live listings can be promoted.", { listingIds: ["Choose a live listing of yours."] });
      }
      if (needsStore(types) && (!vendor.store || vendor.type === "INDIVIDUAL")) throw invalid("This plan is for stores and service providers.");
      if (needsCategory(types) && !(d.categoryId && (await tx.category.count({ where: { id: d.categoryId, isActive: true } })))) throw invalid("Choose a category.", { categoryId: ["Choose a category."] });

      const placements = types.flatMap((type): Prisma.PromotionPlacementUncheckedCreateWithoutRequestInput[] =>
        type === "PRODUCT_FEATURED" || type === "PRODUCT_HOMEPAGE"
          ? d.listingIds.map((listingId) => ({ type, listingId, openKey: openKey(type, listingId) }))
          : [{ type, storeId: vendor.store!.id, categoryId: type === "STORE_CATEGORY" ? d.categoryId : null, openKey: openKey(type, vendor.store!.id, type === "STORE_CATEGORY" ? d.categoryId : null) }],
      );
      return tx.promotionRequest.create({
        data: {
          vendorId, planId: plan.id, requestedById: actor.userId, planName: plan.name, price: plan.price, currency: plan.currency, durationDays: plan.durationDays,
          sellerNote: d.note, idempotencyKey: d.idempotencyKey, placements: { create: placements }, events: { create: { toStatus: "REQUESTED", actorId: actor.userId } },
        },
        select: { id: true },
      });
    });
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    const raced = await same();
    if (raced) return raced;
    throw conflict("You already have an open promotion like this. Wait for it to end, or cancel it first.");
  }
}

export async function cancelPromotion(actor: Actor, requestId: string) {
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, requestId);
    assertVendorMember(actor, r.vendorId);
    await move(tx, r, "CANCELLED", "seller", actor.userId);
  });
}

const placementShape = { select: { type: true, viewsStart: true, viewsEnd: true, listing: { select: { id: true, title: true, slug: true, kind: true, viewCount: true, status: true } }, store: { select: { name: true, slug: true } }, category: { select: { name: true } } } } as const;

type WithPlacements = { id: string; status: PromotionStatusKey; placements: { viewsStart: number | null; viewsEnd: number | null; listing: { id: string; viewCount: number } | null }[] };

/** Views of the promoted listings while promoted, plus views of the store page for store placements. Null before the start. */
async function viewsFor(rows: WithPlacements[]) {
  const started = rows.filter((r) => r.status === "ACTIVE" || r.status === "EXPIRED");
  const store = started.length
    ? await db.$queryRaw<{ id: string; views: number }[]>`
        SELECT r.id, COALESCE(SUM(a.count), 0)::int AS views
        FROM promotion_requests r
        LEFT JOIN analytics_daily a ON a.metric = 'store_view' AND a.dimension = 'v:' || r."vendorId"
          AND a.day BETWEEN (r."startsAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Karachi')::date AND (r."endsAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Karachi')::date
        WHERE r.id = ANY(${started.map((r) => r.id)}) AND EXISTS (SELECT 1 FROM promotion_placements p WHERE p."requestId" = r.id AND p."storeId" IS NOT NULL)
        GROUP BY r.id`
    : [];
  return new Map(
    started.map((r) => {
      // a package can place one listing twice; its views count once
      const perListing = new Map(r.placements.flatMap((p) => (p.listing ? [[p.listing.id, Math.max(0, (p.viewsEnd ?? p.listing.viewCount) - (p.viewsStart ?? 0))] as const] : [])));
      return [r.id, [...perListing.values()].reduce((a, b) => a + b, 0) + (store.find((s) => s.id === r.id)?.views ?? 0)];
    }),
  );
}

export async function sellerPromotions(actor: Actor, vendorId: string) {
  assertVendorMember(actor, vendorId);
  const { enabled, instructions, payments } = await promotionSwitches();
  const history = await db.promotionRequest.findMany({
    where: { vendorId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, planName: true, price: true, currency: true, durationDays: true, status: true, decisionNote: true, paymentVerifiedAt: true, startsAt: true, endsAt: true, createdAt: true, placements: placementShape },
  });
  const views = await viewsFor(history);
  const requests = history.map((r) => ({ ...r, views: views.get(r.id) ?? null }));
  // Plans and prices never leave the server while the module is off.
  if (!enabled) return { enabled, requests, instructions: "", plans: [], listings: [], categories: [] };
  const [plans, listings, categories] = await Promise.all([
    db.promotionPlan.findMany({ where: { status: "PUBLISHED" }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, description: true, isPackage: true, placements: true, durationDays: true, maxListings: true, price: true, currency: true } }),
    db.listing.findMany({ where: { AND: [PUBLIC_LISTING_WHERE, { vendorId }] }, orderBy: { publishedAt: "desc" }, take: 200, select: { id: true, title: true } }),
    db.category.findMany({ where: { isActive: true }, orderBy: [{ depth: "asc" }, { sortOrder: "asc" }], select: { id: true, name: true, parent: { select: { name: true } } } }),
  ]);
  return { enabled, requests, instructions: payments ? instructions : "", plans, listings, categories };
}

/** Latest promotion status per listing, for the seller's listing table. Empty while the module is off. */
export async function listingPromotionStatus(actor: Actor, vendorId: string, listingIds: string[]) {
  assertVendorMember(actor, vendorId);
  if (listingIds.length === 0 || !(await promotionSwitches()).enabled) return null;
  const rows = await db.promotionPlacement.findMany({ where: { listingId: { in: listingIds }, request: { vendorId } }, orderBy: { request: { createdAt: "asc" } }, select: { listingId: true, request: { select: { status: true } } } });
  return new Map(rows.map((r) => [r.listingId!, r.request.status as PromotionStatusKey]));
}

// ------------------------------------------------------------------ staff

/** Staff can't decide on a store they belong to. */
const notOwnStore = (actor: Actor, vendorId: string) => {
  if (actor.vendorIds.includes(vendorId)) throw forbidden("You belong to this store, so someone else has to decide.");
};
const requireOpen = async (what: "enabled" | "payments") => {
  if (!(await promotionSwitches())[what]) throw forbidden(what === "enabled" ? "Promotions are switched off." : "Promotion payments are switched off until the owner approves how sellers pay.");
};

/** Step 1: the listing and seller are fine; ask for the money. */
export async function acceptPromotion(actor: Actor, id: string) {
  requirePermission(actor, "marketing.manage");
  await requireOpen("enabled");
  await requireOpen("payments");
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, id);
    notOwnStore(actor, r.vendorId);
    await assertStillEligible(tx, r);
    await move(tx, r, "AWAITING_PAYMENT", "admin", actor.userId);
  });
}

const paymentInput = z.object({
  method: z.string().trim().min(2, "Say how it was paid.").max(60),
  reference: z.string().trim().min(3, "Enter the transfer reference.").max(80),
  amount: moneyInput,
});

/** Step 2: the money is really there. Needs access to finance as well. */
export async function verifyPromotionPayment(actor: Actor, id: string, input: unknown) {
  requirePermission(actor, "marketing.manage");
  requirePermission(actor, "finance.view");
  await requireOpen("payments");
  const d = paymentInput.parse(input);
  try {
    await db.$transaction(async (tx) => {
      const r = await lockRequest(tx, id);
      notOwnStore(actor, r.vendorId);
      if (d.amount !== toMinor(r.price)) throw invalid("The amount must match the agreed price.", { amount: ["This isn't the agreed price."] });
      await move(tx, r, "PAYMENT_VERIFIED", "admin", actor.userId, { paymentMethod: d.method, paymentReference: d.reference.toUpperCase(), paymentVerifiedAt: new Date(), paymentVerifiedById: actor.userId });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw conflict("That payment reference was already used for another promotion.");
    throw e;
  }
}

/** Step 3: schedule it. */
export async function approvePromotion(actor: Actor, id: string, input: { startsAt?: Date | null; campaignId?: string | null }) {
  requirePermission(actor, "marketing.manage");
  await requireOpen("enabled");
  await requireOpen("payments");
  const now = new Date();
  if (input.startsAt && Number.isNaN(input.startsAt.getTime())) throw invalid("Choose a valid start date.", { startsAt: ["Choose a valid date."] });
  const startsAt = input.startsAt && input.startsAt > now ? input.startsAt : now;
  if (startsAt.getTime() - now.getTime() > 180 * 86_400_000) throw invalid("Choose a start within six months.", { startsAt: ["Too far ahead."] });
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, id);
    notOwnStore(actor, r.vendorId);
    await assertStillEligible(tx, r);
    const endsAt = promotionEnd(startsAt, r.durationDays);
    if (input.campaignId && !(await tx.promotionCampaign.count({ where: { id: input.campaignId } }))) throw notFound("Campaign");
    // lock the plan so two approvals can't both take the last slot
    const [plan] = await tx.$queryRaw<{ slots: number | null }[]>`SELECT slots FROM promotion_plans WHERE id = ${r.planId} FOR UPDATE`;
    if (plan.slots !== null) {
      const taken = await tx.promotionRequest.count({ where: { planId: r.planId, status: { in: ["APPROVED", "ACTIVE"] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
      if (taken >= plan.slots) throw conflict("Every slot of this plan is taken for those dates. Choose a later start.");
    }
    await move(tx, r, "APPROVED", "admin", actor.userId, { startsAt, endsAt, approvedAt: now, approvedById: actor.userId, campaignId: input.campaignId || null });
  });
  await syncPromotions();
}

/** Turns a request down, or stops one that is scheduled or running. The seller sees the reason. */
export async function endPromotion(actor: Actor, id: string, reason: string | undefined) {
  requirePermission(actor, "marketing.manage");
  const why = reason?.trim().slice(0, 500);
  if (!why || why.length < 5) throw invalid("Give the seller a reason.", { reason: ["Give a reason."] });
  await db.$transaction(async (tx) => {
    const r = await lockRequest(tx, id);
    notOwnStore(actor, r.vendorId);
    const running = r.status === "APPROVED" || r.status === "ACTIVE";
    await move(tx, r, running ? "CANCELLED" : "REJECTED", "admin", actor.userId, { decisionNote: why }, why);
    if (r.status === "ACTIVE") await snapshotViews(tx, id, "viewsEnd");
  });
  await syncPromotions();
}

async function assertStillEligible(tx: Tx, r: Locked) {
  const vendor = await tx.vendor.findUnique({ where: { id: r.vendorId }, select: { status: true, deletedAt: true } });
  if (!vendor || vendor.deletedAt || vendor.status !== "APPROVED") throw conflict("This seller isn't approved at the moment.");
  const ids = [...new Set(r.placements.flatMap((p) => p.listingId ?? []))];
  if (ids.length && (await tx.listing.count({ where: { AND: [PUBLIC_LISTING_WHERE, { id: { in: ids } }] } })) !== ids.length) throw conflict("One of the listings isn't live at the moment.");
}

export async function adminPromotions(actor: Actor) {
  requirePermission(actor, "marketing.manage");
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [switches, plans, campaigns, requests, counts, paid] = await Promise.all([
    promotionSwitches(),
    db.promotionPlan.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { requests: { where: { status: { in: ["APPROVED", "ACTIVE"] } } } } } } }),
    db.promotionCampaign.findMany({ orderBy: { startsAt: "desc" }, take: 50, include: { _count: { select: { requests: true } } } }),
    db.promotionRequest.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        placements: placementShape,
        vendor: { select: { id: true, status: true, verificationStatus: true, store: { select: { name: true, slug: true } } } },
        campaign: { select: { title: true } },
        events: { orderBy: { createdAt: "asc" }, select: { id: true, toStatus: true, note: true, createdAt: true, actor: { select: { name: true } } } },
      },
    }),
    db.promotionRequest.groupBy({ by: ["status"], _count: true }),
    actor.permissions.has("finance.view") ? db.promotionRequest.groupBy({ by: ["currency"], where: { paymentVerifiedAt: { gte: since } }, _sum: { price: true }, _count: true }) : null,
  ]);
  const views = await viewsFor(requests);
  return {
    switches, plans, campaigns, paid,
    requests: requests.map((r) => ({ ...r, views: views.get(r.id) ?? null })),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) as Partial<Record<PromotionStatusKey, number>>,
    canPublish: actor.permissions.has("role.manage"),
    canVerifyPayment: actor.permissions.has("finance.view"),
  };
}

// ------------------------------------------------------------------ public pages

const running = (now: Date) => ({ status: "ACTIVE", startsAt: { lte: now }, endsAt: { gt: now } }) satisfies Prisma.PromotionRequestWhereInput;
const LIVE_STORE = { vendor: { status: "APPROVED", deletedAt: null } } satisfies Prisma.StoreWhereInput;
export const storeCardInclude = { vendor: { select: { verificationStatus: true, trustLevel: true, trustBadges: true, ratingAvg: true, ratingCount: true, salesCount: true, type: true } } } satisfies Prisma.StoreInclude;

/** Moves the start along every hour, so when more is promoted than fits, everyone gets shown. */
const rotate = <T,>(rows: T[], take: number, now: Date) => {
  const from = rows.length > take ? Math.floor(now.getTime() / 3_600_000) % rows.length : 0;
  return [...rows.slice(from), ...rows.slice(0, from)].slice(0, take);
};

/** What is really promoted on the homepage right now. Nothing at all while the module is off. */
export async function homePlacements(now = new Date()) {
  const none = { products: [], stores: [], campaigns: [] };
  if (!(await promotionSwitches()).enabled) return none;
  // Few queries on purpose: the homepage is close to the Workers limit per request.
  const live = { isActive: true, startsAt: { lte: now }, endsAt: { gt: now } };
  const placed = await db.promotionPlacement.findMany({
    where: { request: running(now), OR: [{ type: { in: ["PRODUCT_HOMEPAGE", "STORE_HOMEPAGE"] } }, { listingId: { not: null }, request: { campaign: live } }] },
    orderBy: { id: "asc" },
    take: 200,
    select: { type: true, listingId: true, storeId: true, request: { select: { campaign: true } } },
  });
  if (placed.length === 0) return none;
  const ids = (rows: typeof placed, key: "listingId" | "storeId") => [...new Set(rows.flatMap((r) => r[key] ?? []))];
  const productIds = rotate(ids(placed.filter((p) => p.type === "PRODUCT_HOMEPAGE"), "listingId"), 10, now);
  const storeIds = rotate(ids(placed.filter((p) => p.type === "STORE_HOMEPAGE"), "storeId"), 8, now);
  const campaigns = [...new Map(placed.flatMap((p) => (p.request.campaign ? [[p.request.campaign.id, p.request.campaign] as const] : []))).values()]
    .filter((c) => c.isActive && c.startsAt <= now && c.endsAt > now)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .slice(0, 2)
    .map((c) => ({ id: c.id, title: c.title, subtitle: c.subtitle, ids: rotate(ids(placed.filter((p) => p.request.campaign?.id === c.id), "listingId"), 10, now) }));
  const listingIds = [...new Set([...productIds, ...campaigns.flatMap((c) => c.ids)])];
  const [listings, stores] = await Promise.all([
    listingIds.length ? db.listing.findMany({ where: { AND: [PUBLIC_LISTING_WHERE, { id: { in: listingIds } }] }, select: publicListingSelect }) : [],
    storeIds.length ? db.store.findMany({ where: { ...LIVE_STORE, id: { in: storeIds } }, include: storeCardInclude }) : [],
  ]);
  const inOrder = <T extends { id: string }>(order: string[], rows: T[]) => order.flatMap((id) => rows.find((r) => r.id === id) ?? []);
  return {
    products: inOrder(productIds, listings),
    stores: inOrder(storeIds, stores),
    campaigns: campaigns.map(({ ids: order, ...c }) => ({ ...c, items: inOrder(order, listings) })).filter((c) => c.items.length > 0),
  };
}

/** Stores promoted on one category page. */
export async function categoryStores(categoryId: string, now = new Date()) {
  if (!(await promotionSwitches()).enabled) return [];
  const stores = await db.store.findMany({ where: { ...LIVE_STORE, placements: { some: { type: "STORE_CATEGORY", categoryId, request: running(now) } } }, take: 40, orderBy: { id: "asc" }, include: storeCardInclude });
  return rotate(stores, 4, now);
}
