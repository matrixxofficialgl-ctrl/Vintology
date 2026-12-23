import "server-only";
import { db } from "@/server/db";
import { requireActor, requirePermission, type Actor } from "@/server/auth/actor";
import { forbidden, invalid, notFound } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { publicListingSelect } from "./listing-shapes";
import { notifyUsers, notifyVendor } from "./notifications";
import type { ReportTarget, ReviewTarget, Prisma } from "@/generated/prisma/client";
import { SR_FLOW } from "@/domain/service-requests";

// ------------------------------------------------------------- wishlist & follows

export async function toggleWishlist(actor: Actor, listingId: string) {
  const existing = await db.wishlistItem.findUnique({ where: { userId_listingId: { userId: actor.userId, listingId } } });
  if (existing) {
    await db.wishlistItem.delete({ where: { userId_listingId: { userId: actor.userId, listingId } } });
    return false;
  }
  const l = await db.listing.findFirst({ where: { id: listingId, deletedAt: null }, select: { price: true, salePrice: true } });
  if (!l) throw notFound("Listing");
  await db.wishlistItem.create({ data: { userId: actor.userId, listingId, priceAtSave: l.salePrice ?? l.price } });
  return true;
}

export async function listWishlist(actor: Actor) {
  const rows = await db.wishlistItem.findMany({ where: { userId: actor.userId, listing: { deletedAt: null } }, orderBy: { createdAt: "desc" }, select: { priceAtSave: true, listing: { select: publicListingSelect } } });
  return rows;
}

export async function wishlistIds(userId: string) {
  return new Set((await db.wishlistItem.findMany({ where: { userId }, select: { listingId: true } })).map((r) => r.listingId));
}

export async function toggleFollow(actor: Actor, vendorId: string) {
  if (actor.vendorIds.includes(vendorId)) throw invalid("You can't follow your own store.");
  const key = { userId_vendorId: { userId: actor.userId, vendorId } };
  const existing = await db.follow.findUnique({ where: key });
  return db.$transaction(async (tx) => {
    if (existing) {
      await tx.follow.delete({ where: key });
      await tx.store.updateMany({ where: { vendorId }, data: { followersCount: { decrement: 1 } } });
      return false;
    }
    await tx.follow.create({ data: { userId: actor.userId, vendorId } });
    await tx.store.updateMany({ where: { vendorId }, data: { followersCount: { increment: 1 } } });
    return true;
  });
}

export async function listFollowing(actor: Actor) {
  return db.follow.findMany({ where: { userId: actor.userId }, include: { vendor: { select: { verificationStatus: true, trustLevel: true, trustBadges: true, ratingAvg: true, store: true } } }, orderBy: { createdAt: "desc" } });
}

export async function saveSearch(actor: Actor, name: string, query: Record<string, string>) {
  const n = await db.savedSearch.count({ where: { userId: actor.userId } });
  if (n >= 25) throw invalid("You can save up to 25 searches.");
  return db.savedSearch.create({ data: { userId: actor.userId, name: name.slice(0, 60) || "Saved search", query } });
}

export async function deleteSavedSearch(actor: Actor, id: string) {
  await db.savedSearch.deleteMany({ where: { id, userId: actor.userId } });
}

// ------------------------------------------------------------- reviews

async function recalcRatings(listingId: string | null, vendorId: string) {
  if (listingId) {
    const a = await db.review.aggregate({ where: { listingId, status: "PUBLISHED", target: { in: ["PRODUCT", "SERVICE"] } }, _avg: { rating: true }, _count: true });
    await db.listing.update({ where: { id: listingId }, data: { ratingAvg: a._avg.rating ?? 0, ratingCount: a._count } });
  }
  const v = await db.review.aggregate({ where: { vendorId, status: "PUBLISHED" }, _avg: { rating: true }, _count: true });
  await db.vendor.update({ where: { id: vendorId }, data: { ratingAvg: v._avg.rating ?? 0, ratingCount: v._count } });
}

/** Only verified purchasers of a delivered/completed item can review it (once per target). */
export async function writeReview(actor: Actor, input: { orderItemId: string; target: ReviewTarget; rating: number; title?: string; body: string }) {
  requirePermission(actor, "review.write");
  await rateLimit("review", actor.userId);
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) throw invalid("Choose a rating from 1 to 5 stars.");
  if (input.body.trim().length < 10) throw invalid("Write at least 10 characters.");
  const item = await db.orderItem.findUnique({ where: { id: input.orderItemId }, include: { vendorOrder: { include: { order: true } }, listing: { select: { kind: true } } } });
  if (!item || item.vendorOrder.order.buyerId !== actor.userId) throw notFound("Purchase");
  if (!["DELIVERED", "COMPLETED"].includes(item.vendorOrder.status)) throw invalid("You can review this once it has been delivered.");
  if (input.target === "PRODUCT" && item.listing.kind === "SERVICE") input.target = "SERVICE";
  const exists = await db.review.findUnique({ where: { orderItemId_target: { orderItemId: item.id, target: input.target } } });
  if (exists) throw invalid("You've already reviewed this.");
  const review = await db.review.create({
    data: {
      authorId: actor.userId,
      target: input.target,
      listingId: input.target === "SELLER" ? null : item.listingId,
      vendorId: item.vendorOrder.vendorId,
      orderItemId: item.id,
      rating: input.rating,
      title: input.title?.trim().slice(0, 100) || null,
      body: input.body.trim().slice(0, 3000),
    },
  });
  await recalcRatings(review.listingId, review.vendorId);
  await notifyVendor(db, review.vendorId, { category: "REVIEW", title: "New review", body: `${input.rating}★ — “${review.body.slice(0, 80)}”`, link: "/seller/reviews" });
  return review;
}

export async function respondToReview(actor: Actor, reviewId: string, response: string) {
  const r = await db.review.findUnique({ where: { id: reviewId } });
  if (!r) throw notFound("Review");
  if (!actor.vendorIds.includes(r.vendorId)) throw forbidden();
  if (!response.trim()) throw invalid("Write a response.");
  await db.review.update({ where: { id: reviewId }, data: { sellerResponse: response.trim().slice(0, 1500), sellerRespondedAt: new Date() } });
}

export async function voteHelpful(actor: Actor, reviewId: string) {
  const r = await db.review.findUnique({ where: { id: reviewId }, select: { authorId: true } });
  if (!r) throw notFound("Review");
  if (r.authorId === actor.userId) throw invalid("You can't vote on your own review.");
  await db.$transaction(async (tx) => {
    const created = await tx.reviewVote.createMany({ data: [{ reviewId, userId: actor.userId }], skipDuplicates: true });
    if (created.count) await tx.review.update({ where: { id: reviewId }, data: { helpfulCount: { increment: 1 } } });
  });
}

export async function moderateReview(actor: Actor, reviewId: string, status: "PUBLISHED" | "HIDDEN", reason?: string) {
  requirePermission(actor, "review.moderate");
  const r = await db.review.update({ where: { id: reviewId }, data: { status } });
  await db.moderationAction.create({ data: { moderatorId: actor.userId, targetType: "review", targetId: reviewId, action: status === "HIDDEN" ? "HIDE" : "RESTORE", reason } });
  await recalcRatings(r.listingId, r.vendorId);
}

// ------------------------------------------------------------- reports

export async function fileReport(actor: Actor | null, input: { targetType: ReportTarget; targetId: string; reason: string; details?: string }) {
  const a = requireActor(actor);
  await rateLimit("report", a.userId);
  if (!input.reason.trim()) throw invalid("Choose a reason.");
  await db.report.create({ data: { reporterId: a.userId, targetType: input.targetType, targetId: input.targetId, reason: input.reason.slice(0, 80), details: input.details?.slice(0, 2000) } });
  // A review is hidden only after 3 distinct reporters — one competitor
  // account must not be able to suppress a review. Below that it stays
  // public and the report waits in the moderation queue.
  const distinctReporters = input.targetType === "REVIEW"
    ? (await db.report.findMany({ where: { targetType: "REVIEW", targetId: input.targetId, status: "OPEN" }, select: { reporterId: true }, distinct: ["reporterId"] })).length
    : 0;
  if (input.targetType === "REVIEW" && distinctReporters >= 3) {
    const flagged = await db.review.updateMany({ where: { id: input.targetId, status: "PUBLISHED" }, data: { status: "FLAGGED" } });
    if (flagged.count) {
      const r = await db.review.findUnique({ where: { id: input.targetId }, select: { listingId: true, vendorId: true } });
      if (r) await recalcRatings(r.listingId, r.vendorId);
    }
  }
  // repeated reports raise a fraud flag for moderators
  const count = await db.report.count({ where: { targetType: input.targetType, targetId: input.targetId, status: "OPEN" } });
  if (count === 3) await db.fraudFlag.create({ data: { targetType: input.targetType, targetId: input.targetId, reason: "Reported by 3+ users", severity: "HIGH" } });
}

// ------------------------------------------------------------- services marketplace

export async function requestService(actor: Actor, input: { listingId: string; brief: string; budgetMinor?: number | null; preferredDate?: Date | null }) {
  requirePermission(actor, "order.place");
  const l = await db.listing.findFirst({ where: { id: input.listingId, kind: "SERVICE", status: "ACTIVE", deletedAt: null, vendor: { status: "APPROVED" } } });
  if (!l) throw notFound("Service");
  if (actor.vendorIds.includes(l.vendorId)) throw invalid("You can't request your own service.");
  if (input.brief.trim().length < 20) throw invalid("Describe what you need in at least 20 characters.");
  const req = await db.serviceRequest.create({
    data: { listingId: l.id, buyerId: actor.userId, vendorId: l.vendorId, brief: input.brief.trim().slice(0, 3000), budget: input.budgetMinor ? (input.budgetMinor / 100).toFixed(2) : null, preferredDate: input.preferredDate ?? null },
  });
  await notifyVendor(db, l.vendorId, { category: "ORDER", title: "New service request", body: `${actor.name} requested “${l.title}”.`, link: "/seller/services", email: true });
  return req;
}



/** Service-specific lifecycle: request → quote → accept → in progress → delivered → completed. */
export async function updateServiceRequest(actor: Actor, id: string, to: string, quotedMinor?: number) {
  const r = await db.serviceRequest.findUnique({ where: { id }, include: { listing: { select: { title: true } } } });
  if (!r) throw notFound("Request");
  const role = r.buyerId === actor.userId ? "BUYER" : actor.vendorIds.includes(r.vendorId) ? "SELLER" : null;
  if (!role) throw notFound("Request");
  const step = SR_FLOW[r.status]?.find((s) => s.to === to && s.by === role);
  if (!step) throw invalid("That action isn't available right now.");
  if (to === "QUOTED" && (!quotedMinor || quotedMinor <= 0)) throw invalid("Enter your quote.");
  await db.serviceRequest.update({ where: { id }, data: { status: to as never, ...(to === "QUOTED" ? { quotedPrice: (quotedMinor! / 100).toFixed(2) } : {}) } });
  const msg = { category: "ORDER" as const, title: `Service request ${to.toLowerCase().replace("_", " ")}`, body: `“${r.listing.title}”`, link: role === "SELLER" ? "/account/services" : "/seller/services" };
  if (role === "SELLER") await notifyUsers(db, [r.buyerId], msg);
  else await notifyVendor(db, r.vendorId, msg);
}

export async function listServiceRequests(actor: Actor, as: "buyer" | "vendor") {
  const where: Prisma.ServiceRequestWhereInput = as === "buyer" ? { buyerId: actor.userId } : { vendorId: { in: actor.vendorIds } };
  return db.serviceRequest.findMany({ where, orderBy: { updatedAt: "desc" }, take: 100, include: { listing: { select: { title: true, slug: true } }, buyer: { select: { name: true } }, vendor: { select: { store: { select: { name: true } } } } } });
}

// ------------------------------------------------------------- support

export async function openTicket(actor: Actor, subject: string, category: string, body: string) {
  await rateLimit("support", actor.userId);
  if (subject.trim().length < 4 || body.trim().length < 10) throw invalid("Add a subject and describe the issue.");
  return db.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.create({
      data: { userId: actor.userId, subject: subject.trim().slice(0, 120), category: category.slice(0, 40), messages: { create: { authorId: actor.userId, body: body.trim().slice(0, 4000) } } },
    });
    // Automated first response, then a human takes over. Clearly labelled so
    // nobody mistakes it for a staff reply; authored by the ticket owner row
    // (SupportMessage requires an author) but marked isStaff.
    await tx.supportMessage.create({
      data: {
        ticketId: ticket.id,
        authorId: actor.userId,
        isStaff: true,
        isAutomated: true,
        createdAt: new Date(Date.now() + 1000), // after the buyer's message in thread order
        body: [
          `[Automated message] Thanks for contacting Vintology Support — your ticket reference is ${ticket.id}.`,
          "A member of our support team will reply here within 1 business day. You don't need to open another ticket; just reply to this thread if you have more details.",
          "If this is about an order problem (item not received, damaged, or not as described), you can also use the return/dispute flow on the order itself — open the order in Your Orders and choose Request a return or Open a dispute, so the seller and our team can act on it directly.",
        ].join("\n\n"),
      },
    });
    await notifyUsers(tx, [actor.userId], {
      category: "SECURITY",
      title: "Support ticket received",
      body: `Ticket ${ticket.id}: we've received your message and a support agent will reply within 1 business day.`,
      link: "/account/support",
      email: true,
    });
    // Alert staff who can handle support (in-app + email) so the ticket is
    // picked up by a human; there is no separate support inbox mechanism.
    const staff = await tx.user.findMany({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        id: { not: actor.userId },
        roles: { some: { role: { permissions: { some: { permission: { key: "support.handle" } } } } } },
      },
      select: { id: true },
    });
    await notifyUsers(tx, staff.map((s) => s.id), {
      category: "SECURITY",
      title: "New support ticket",
      body: `${ticket.subject} (ticket ${ticket.id})`,
      link: "/admin/support",
      email: true,
    });
    return ticket;
  });
}

export async function listTickets(actor: Actor) {
  return db.supportTicket.findMany({ where: { userId: actor.userId }, orderBy: { updatedAt: "desc" }, include: { messages: { orderBy: { createdAt: "asc" } } } });
}

export async function replyTicket(actor: Actor, ticketId: string, body: string) {
  const t = await db.supportTicket.findUnique({ where: { id: ticketId } });
  if (!t) throw notFound("Ticket");
  const staff = actor.permissions.has("support.handle");
  if (t.userId !== actor.userId && !staff) throw notFound("Ticket");
  if (!body.trim()) throw invalid("Write a reply.");
  if (!staff) await rateLimit("support", actor.userId);
  await db.$transaction([
    db.supportMessage.create({ data: { ticketId, authorId: actor.userId, body: body.trim().slice(0, 4000), isStaff: staff && t.userId !== actor.userId } }),
    db.supportTicket.update({ where: { id: ticketId }, data: { status: staff && t.userId !== actor.userId ? "PENDING" : "OPEN" } }),
  ]);
  if (staff && t.userId !== actor.userId) await notifyUsers(db, [t.userId], { category: "SECURITY", title: "Support replied", body: t.subject, link: "/account/support" });
}
