import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { assertVendorMember, requirePermission, requireActor, type Actor } from "@/server/auth/actor";
import { invalid, notFound } from "@/server/errors";
import { audit } from "./audit";
import {
  BADGE_INFO,
  CRITERIA,
  POINTS,
  POLICY_VERSION,
  levelFor,
  nextLevel,
  userBadges,
  vendorBadges,
  type BadgeKey,
  type EarlyAdopterWindow,
  type Subject,
  type UserMetrics,
  type VendorMetrics,
} from "@/domain/reputation";

/**
 * Trust & reputation engine.
 *
 * 1. syncReputationEvents(): derives events from verified records with
 *    set-based INSERT … SELECT … ON CONFLICT ("idempotencyKey") DO NOTHING.
 *    Re-running it never adds a fact twice. Reversals (hidden reviews, revoked
 *    verification) are compensating events; reputation_events is append-only
 *    (enforced by a database trigger).
 * 2. recomputeSubject(): score = SUM(points); metrics from indexed aggregates;
 *    level and badges from src/domain/reputation.ts. Deterministic and idempotent.
 *
 * Runs from the scheduled job (cf/worker.mjs → /api/internal/cron), never as
 * fire-and-forget work inside a user request.
 */

type Touched = { subject: Subject; subjectId: string };
const V = POLICY_VERSION;

/** Orders where the buyer is a member of the selling vendor never count. */
const NOT_SELF_DEALT_VO = `NOT EXISTS (SELECT 1 FROM "vendor_members" vm WHERE vm."vendorId" = vo."vendorId" AND vm."userId" = o."buyerId")`;
const NOT_SELF_DEALT_SR = `NOT EXISTS (SELECT 1 FROM "vendor_members" vm WHERE vm."vendorId" = sr."vendorId" AND vm."userId" = sr."buyerId")`;

function ins(select: string) {
  return `INSERT INTO "reputation_events" ("id", "subject", "subjectId", "type", "points", "sourceType", "sourceId", "idempotencyKey", "metadata", "policyVersion")
${select}
ON CONFLICT ("idempotencyKey") DO NOTHING
RETURNING "subject"::text AS subject, "subjectId"`;
}

/** Award/revoke pair for facts that can flip (verification, review visibility). */
function toggle(opts: { table: string; alias: string; subject: Subject; subjectExpr: string; sourceType: string; on: string; awardType: string; revokeType: string; awardPoints: string; extraFrom?: string }) {
  const { table, alias: a, subject, subjectExpr, sourceType, on, awardType, revokeType, awardPoints, extraFrom = "" } = opts;
  const count = (t: string) => `(SELECT count(*) FROM "reputation_events" e WHERE e."sourceType" = '${sourceType}' AND e."sourceId" = ${a}."id" AND e."type" = '${t}')`;
  const net = `(${count(awardType)} - ${count(revokeType)})`;
  const award = ins(`SELECT gen_random_uuid()::text, '${subject}'::"ReputationSubject", ${subjectExpr}, '${awardType}'::"ReputationEventType", ${awardPoints}, '${sourceType}', ${a}."id",
  '${awardType}:' || ${a}."id" || ':' || (${count(awardType)} + 1), NULL, ${V}
FROM "${table}" ${a} ${extraFrom} WHERE (${on}) AND ${net} = 0`);
  // The revocation reverses exactly what the last award granted.
  const lastAwardPoints = `(SELECT e."points" FROM "reputation_events" e WHERE e."sourceType" = '${sourceType}' AND e."sourceId" = ${a}."id" AND e."type" = '${awardType}' ORDER BY e."createdAt" DESC LIMIT 1)`;
  const revoke = ins(`SELECT gen_random_uuid()::text, '${subject}'::"ReputationSubject", ${subjectExpr}, '${revokeType}'::"ReputationEventType", -${lastAwardPoints}, '${sourceType}', ${a}."id",
  '${revokeType}:' || ${a}."id" || ':' || (${count(revokeType)} + 1), NULL, ${V}
FROM "${table}" ${a} ${extraFrom} WHERE NOT (${on}) AND ${net} = 1`);
  return [award, revoke];
}

const reviewPoints = `CASE r."rating" ${Object.entries(POINTS.REVIEW_BY_RATING).map(([k, v]) => `WHEN ${k} THEN ${v}`).join(" ")} ELSE 0 END`;

/** Every statement is idempotent; order doesn't matter. Static SQL only (no user input). */
const SYNC_STATEMENTS: string[] = [
  // completed orders: seller and buyer facts
  ins(`SELECT gen_random_uuid()::text, 'VENDOR'::"ReputationSubject", vo."vendorId", 'SALE_COMPLETED'::"ReputationEventType", ${POINTS.SALE_COMPLETED}, 'vendor_order', vo."id", 'SALE_COMPLETED:' || vo."id", NULL, ${V}
FROM "vendor_orders" vo JOIN "orders" o ON o."id" = vo."orderId" WHERE vo."status" = 'COMPLETED' AND ${NOT_SELF_DEALT_VO}`),
  ins(`SELECT gen_random_uuid()::text, 'USER'::"ReputationSubject", o."buyerId", 'PURCHASE_COMPLETED'::"ReputationEventType", ${POINTS.PURCHASE_COMPLETED}, 'vendor_order', vo."id", 'PURCHASE_COMPLETED:' || vo."id", NULL, ${V}
FROM "vendor_orders" vo JOIN "orders" o ON o."id" = vo."orderId" WHERE vo."status" = 'COMPLETED' AND ${NOT_SELF_DEALT_VO}`),
  // negotiated orders count once they complete (an accepted offer alone earns nothing)
  ...(["VENDOR", "USER"] as const).map((s) =>
    ins(`SELECT gen_random_uuid()::text, '${s}'::"ReputationSubject", ${s === "VENDOR" ? `vo."vendorId"` : `o."buyerId"`}, 'BARGAIN_COMPLETED'::"ReputationEventType", ${POINTS.BARGAIN_COMPLETED}, 'vendor_order', vo."id", 'BARGAIN_COMPLETED:${s}:' || vo."id", NULL, ${V}
FROM "vendor_orders" vo JOIN "orders" o ON o."id" = vo."orderId"
WHERE vo."status" = 'COMPLETED' AND ${NOT_SELF_DEALT_VO} AND EXISTS (SELECT 1 FROM "order_items" oi WHERE oi."vendorOrderId" = vo."id" AND oi."offerId" IS NOT NULL)`),
  ),
  // completed services
  ins(`SELECT gen_random_uuid()::text, 'VENDOR'::"ReputationSubject", sr."vendorId", 'SERVICE_COMPLETED'::"ReputationEventType", ${POINTS.SERVICE_COMPLETED}, 'service_request', sr."id", 'SERVICE_COMPLETED:' || sr."id", NULL, ${V}
FROM "service_requests" sr WHERE sr."status" = 'COMPLETED' AND ${NOT_SELF_DEALT_SR}`),
  ins(`SELECT gen_random_uuid()::text, 'USER'::"ReputationSubject", sr."buyerId", 'PURCHASE_COMPLETED'::"ReputationEventType", ${POINTS.PURCHASE_COMPLETED}, 'service_request', sr."id", 'PURCHASE_COMPLETED:sr:' || sr."id", NULL, ${V}
FROM "service_requests" sr WHERE sr."status" = 'COMPLETED' AND ${NOT_SELF_DEALT_SR}`),
  // published reviews (always tied to a verified purchase); hiding one reverses it
  ...toggle({
    table: "reviews", alias: "r", subject: "VENDOR", subjectExpr: `r."vendorId"`, sourceType: "review",
    on: `r."status" = 'PUBLISHED' AND r."authorId" NOT IN (SELECT vm."userId" FROM "vendor_members" vm WHERE vm."vendorId" = r."vendorId")`,
    awardType: "REVIEW_RECEIVED", revokeType: "REVIEW_REMOVED", awardPoints: reviewPoints,
  }),
  // identity/business verification decided by staff
  ...toggle({
    table: "vendors", alias: "v", subject: "VENDOR", subjectExpr: `v."id"`, sourceType: "vendor",
    on: `v."verificationStatus" = 'VERIFIED'`, awardType: "IDENTITY_VERIFIED", revokeType: "VERIFICATION_REVOKED", awardPoints: String(POINTS.IDENTITY_VERIFIED),
  }),
  // problems
  ins(`SELECT gen_random_uuid()::text, 'VENDOR'::"ReputationSubject", vo."vendorId", 'ORDER_REFUNDED'::"ReputationEventType", ${POINTS.ORDER_REFUNDED}, 'refund', rf."id", 'ORDER_REFUNDED:' || rf."id", NULL, ${V}
FROM "refunds" rf JOIN "vendor_orders" vo ON vo."id" = rf."vendorOrderId" WHERE rf."status" IN ('APPROVED', 'PROCESSED')`),
  ins(`SELECT gen_random_uuid()::text, 'VENDOR'::"ReputationSubject", vo."vendorId", 'DISPUTE_RESOLVED'::"ReputationEventType", ${POINTS.DISPUTE_RESOLVED}, 'dispute', d."id", 'DISPUTE_RESOLVED:' || d."id", NULL, ${V}
FROM "disputes" d JOIN "vendor_orders" vo ON vo."id" = d."vendorOrderId" WHERE d."status" IN ('RESOLVED', 'CLOSED') AND COALESCE(d."refundAmount", 0) > 0`),
];

export async function syncReputationEvents(): Promise<Touched[]> {
  const touched = new Map<string, Touched>();
  for (const sql of SYNC_STATEMENTS) {
    const rows = await db.$queryRawUnsafe<{ subject: Subject; subjectId: string }[]>(sql);
    for (const r of rows) touched.set(`${r.subject}:${r.subjectId}`, { subject: r.subject, subjectId: r.subjectId });
  }
  return [...touched.values()];
}

// ------------------------------------------------------------------ metrics

async function earlyAdopterWindow(): Promise<EarlyAdopterWindow> {
  const s = await db.platformSetting.findUnique({ where: { key: "trust.earlyAdopterWindow" } });
  const v = s?.value as { from?: string; until?: string } | null | undefined;
  return v?.from && v?.until ? { from: v.from, until: v.until } : null;
}

async function eventTotals(subject: Subject, subjectId: string) {
  const rows = await db.reputationEvent.groupBy({ by: ["type"], where: { subject, subjectId }, _sum: { points: true }, _count: { _all: true } });
  const count = (t: string) => rows.find((r) => r.type === t)?._count._all ?? 0;
  const score = rows.reduce((s, r) => s + (r._sum.points ?? 0), 0);
  return { score, count };
}

async function vendorMetrics(vendorId: string): Promise<{ score: number; metrics: VendorMetrics }> {
  const vendor = await db.vendor.findUnique({ where: { id: vendorId }, select: { verificationStatus: true, createdAt: true } });
  if (!vendor) throw notFound("Vendor");
  const { score, count } = await eventTotals("VENDOR", vendorId);
  const ratings = await db.review.aggregate({ where: { vendorId, status: "PUBLISHED" }, _avg: { rating: true }, _count: { _all: true } });
  const fr = CRITERIA.FAST_RESPONDER;
  // Buyer-started conversations with this vendor; answered by any vendor-side member within the window.
  const [resp] = await db.$queryRaw<{ eligible: number; responded: number }[]>`
    WITH conv AS (
      SELECT DISTINCT c."id" FROM "conversations" c
      JOIN "conversation_participants" p ON p."conversationId" = c."id" AND p."vendorId" = ${vendorId}
      WHERE c."createdAt" > now() - make_interval(days => ${fr.lookbackDays})
    ), firsts AS (
      SELECT DISTINCT ON (m."conversationId") m."conversationId", m."senderId", m."createdAt"
      FROM "messages" m JOIN conv ON conv."id" = m."conversationId"
      WHERE m."senderId" IS NOT NULL AND m."deletedAt" IS NULL
      ORDER BY m."conversationId", m."createdAt"
    ), eligible AS (
      SELECT f.* FROM firsts f
      WHERE NOT EXISTS (SELECT 1 FROM "conversation_participants" p WHERE p."conversationId" = f."conversationId" AND p."userId" = f."senderId" AND p."vendorId" = ${vendorId})
    )
    SELECT count(*)::int AS eligible,
      count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM "messages" r
        JOIN "conversation_participants" p ON p."conversationId" = r."conversationId" AND p."userId" = r."senderId" AND p."vendorId" = ${vendorId}
        WHERE r."conversationId" = e."conversationId" AND r."createdAt" > e."createdAt" AND r."createdAt" <= e."createdAt" + make_interval(hours => ${fr.windowHours})
      ))::int AS responded
    FROM eligible e`;
  return {
    score,
    metrics: {
      completedSales: count("SALE_COMPLETED") + count("SERVICE_COMPLETED"),
      negotiatedDeals: count("BARGAIN_COMPLETED"),
      reviewCount: ratings._count._all,
      ratingAverage: Math.round((ratings._avg.rating ?? 0) * 100) / 100,
      refunds: count("ORDER_REFUNDED"),
      disputesLost: count("DISPUTE_RESOLVED"),
      verified: vendor.verificationStatus === "VERIFIED",
      responseEligible: resp?.eligible ?? 0,
      respondedInWindow: resp?.responded ?? 0,
      joinedAt: vendor.createdAt.toISOString(),
    },
  };
}

async function userMetrics(userId: string): Promise<{ score: number; metrics: UserMetrics }> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
  if (!user) throw notFound("User");
  const { score, count } = await eventTotals("USER", userId);
  return { score, metrics: { completedPurchases: count("PURCHASE_COMPLETED"), negotiatedDeals: count("BARGAIN_COMPLETED"), joinedAt: user.createdAt.toISOString() } };
}

// ------------------------------------------------------------------ recompute

export async function recomputeSubject(subject: Subject, subjectId: string, early?: EarlyAdopterWindow) {
  const window = early === undefined ? await earlyAdopterWindow() : early;
  const { score, metrics } = subject === "VENDOR" ? await vendorMetrics(subjectId) : await userMetrics(subjectId);
  const decisions = subject === "VENDOR" ? vendorBadges(metrics as VendorMetrics, window) : userBadges(metrics as UserMetrics, window);
  const level = levelFor(score);
  const badges = decisions.map((d) => d.badge);
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.reputationSnapshot.upsert({
      where: { subject_subjectId: { subject, subjectId } },
      create: { subject, subjectId, score, level, metrics, policyVersion: V, computedAt: now },
      update: { score, level, metrics, policyVersion: V, computedAt: now },
    });
    const current = await tx.badgeAssignment.findMany({ where: { subject, subjectId } });
    for (const d of decisions) {
      const row = current.find((c) => c.badge === d.badge);
      if (!row) await tx.badgeAssignment.create({ data: { subject, subjectId, badge: d.badge, reason: d.reason, policyVersion: V } });
      else if (row.revokedAt) await tx.badgeAssignment.update({ where: { subject_subjectId_badge: { subject, subjectId, badge: d.badge } }, data: { revokedAt: null, awardedAt: now, reason: d.reason, policyVersion: V } });
      else if (row.reason !== d.reason) await tx.badgeAssignment.update({ where: { subject_subjectId_badge: { subject, subjectId, badge: d.badge } }, data: { reason: d.reason } });
    }
    for (const row of current) {
      if (!row.revokedAt && !badges.includes(row.badge as BadgeKey))
        await tx.badgeAssignment.update({ where: { subject_subjectId_badge: { subject, subjectId, badge: row.badge } }, data: { revokedAt: now } });
    }
    const cache = { trustScore: score, trustLevel: level, trustBadges: badges };
    if (subject === "VENDOR") await tx.vendor.update({ where: { id: subjectId }, data: cache });
    else await tx.user.update({ where: { id: subjectId }, data: cache });
  });
  return { score, level, badges, metrics };
}

/** Scheduled: new facts → events → recompute only the subjects that changed. */
export async function runReputationSync() {
  const touched = await syncReputationEvents();
  const early = await earlyAdopterWindow();
  for (const t of touched) await recomputeSubject(t.subject, t.subjectId, early);
  return touched.length;
}

/**
 * Full deterministic recomputation, in bounded batches: every vendor (badges
 * such as FAST_RESPONDER change without events), and every user who has events,
 * badges or joined inside the early-adopter window.
 */
export async function recomputeAll() {
  await syncReputationEvents();
  const early = await earlyAdopterWindow();
  let n = 0;
  for (let cursor: string | undefined; ; ) {
    const vendors = await db.vendor.findMany({ where: { deletedAt: null }, select: { id: true }, orderBy: { id: "asc" }, take: 200, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (vendors.length === 0) break;
    for (const v of vendors) await recomputeSubject("VENDOR", v.id, early);
    n += vendors.length;
    cursor = vendors.at(-1)!.id;
  }
  const userWhere = {
    OR: [
      { id: { in: (await db.reputationEvent.findMany({ where: { subject: "USER" }, distinct: ["subjectId"], select: { subjectId: true } })).map((e) => e.subjectId) } },
      { id: { in: (await db.badgeAssignment.findMany({ where: { subject: "USER", revokedAt: null }, select: { subjectId: true } })).map((b) => b.subjectId) } },
      ...(early ? [{ createdAt: { gte: new Date(early.from), lte: new Date(early.until) } }] : []),
    ],
  };
  for (let cursor: string | undefined; ; ) {
    const users = await db.user.findMany({ where: userWhere, select: { id: true }, orderBy: { id: "asc" }, take: 200, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (users.length === 0) break;
    for (const u of users) await recomputeSubject("USER", u.id, early);
    n += users.length;
    cursor = users.at(-1)!.id;
  }
  return n;
}

// ------------------------------------------------------------------ admin

export async function requestRecalculation(actor: Actor) {
  requirePermission(actor, "reputation.manage");
  const count = await recomputeAll();
  await audit(db, { actorId: actor.userId, action: "reputation.recompute_all", entityType: "reputation", entityId: "all", after: { subjects: count, policyVersion: V } });
  return count;
}

export async function adjustReputation(actor: Actor, subject: Subject, subjectId: string, points: number, reason: string) {
  requirePermission(actor, "reputation.manage");
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 100) throw invalid("Points must be a whole number between -100 and 100, not 0.");
  if (reason.trim().length < 10) throw invalid("Give a reason of at least 10 characters; it is kept in the audit log.");
  const exists = subject === "VENDOR" ? await db.vendor.findUnique({ where: { id: subjectId }, select: { id: true } }) : await db.user.findUnique({ where: { id: subjectId }, select: { id: true } });
  if (!exists) throw notFound(subject === "VENDOR" ? "Vendor" : "User");
  const id = randomUUID();
  await db.$transaction(async (tx) => {
    await tx.reputationEvent.create({
      data: { subject, subjectId, type: "ADMIN_ADJUSTMENT", points, sourceType: "admin", sourceId: actor.userId, idempotencyKey: `ADMIN_ADJUSTMENT:${id}`, metadata: { reason: reason.trim(), actorId: actor.userId }, policyVersion: V },
    });
    await audit(tx, { actorId: actor.userId, action: "reputation.adjust", entityType: subject.toLowerCase(), entityId: subjectId, after: { points, reason: reason.trim() } });
  });
  return recomputeSubject(subject, subjectId);
}

export async function setEarlyAdopterWindow(actor: Actor, window: EarlyAdopterWindow) {
  requirePermission(actor, "reputation.manage");
  if (window && !(new Date(window.from) < new Date(window.until))) throw invalid("The start must be before the end.");
  const before = await earlyAdopterWindow();
  await db.platformSetting.upsert({
    where: { key: "trust.earlyAdopterWindow" },
    create: { key: "trust.earlyAdopterWindow", value: window ?? {}, updatedBy: actor.userId },
    update: { value: window ?? {}, updatedBy: actor.userId },
  });
  await audit(db, { actorId: actor.userId, action: "reputation.early_adopter_window", entityType: "setting", entityId: "trust.earlyAdopterWindow", before, after: window });
  return recomputeAll();
}

export async function trustOverview(actor: Actor) {
  requirePermission(actor, "reputation.manage");
  const [levels, badges, events, lastComputed, window] = await Promise.all([
    db.reputationSnapshot.groupBy({ by: ["subject", "level"], _count: { _all: true } }),
    db.badgeAssignment.groupBy({ by: ["subject", "badge"], where: { revokedAt: null }, _count: { _all: true } }),
    db.reputationEvent.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    db.reputationSnapshot.aggregate({ _max: { computedAt: true } }),
    earlyAdopterWindow(),
  ]);
  return { levels, badges, events, lastComputedAt: lastComputed._max.computedAt, earlyAdopterWindow: window, policyVersion: V };
}

// ------------------------------------------------------------------ read models

async function detail(subject: Subject, subjectId: string) {
  const [snapshot, badges, events] = await Promise.all([
    db.reputationSnapshot.findUnique({ where: { subject_subjectId: { subject, subjectId } } }),
    db.badgeAssignment.findMany({ where: { subject, subjectId, revokedAt: null }, orderBy: { awardedAt: "asc" } }),
    db.reputationEvent.findMany({ where: { subject, subjectId }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, type: true, points: true, createdAt: true } }),
  ]);
  const score = snapshot?.score ?? 0;
  return {
    score,
    level: snapshot?.level ?? "NEW",
    next: nextLevel(score),
    computedAt: snapshot?.computedAt ?? null,
    policyVersion: snapshot?.policyVersion ?? V,
    badges: badges.map((b) => ({ badge: b.badge as BadgeKey, reason: b.reason, awardedAt: b.awardedAt, label: BADGE_INFO[b.badge as BadgeKey].label })),
    events,
  };
}

/** A seller's own trust details (members of that vendor only). */
export async function vendorTrust(actor: Actor, vendorId: string) {
  assertVendorMember(actor, vendorId);
  return detail("VENDOR", vendorId);
}

/** The signed-in user's buyer/account trust. */
export async function myTrust(actor: Actor | null) {
  const a = requireActor(actor);
  return detail("USER", a.userId);
}
