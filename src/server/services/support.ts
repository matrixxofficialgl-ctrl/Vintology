import "server-only";
import { db, type DbOrTx } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, forbidden, invalid, notFound } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { CHAT_SOURCE, EMAIL_SOURCE, staffTicketPath, isEnquirySource, isTicketCategory, isTicketPriority, isTicketStatus, REPLY_TARGET_MS, type TicketPriority, type TicketStatusKey } from "@/domain/support";
import { notifyUsers } from "./notifications";
import { audit } from "./audit";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Support desk. Two sides with separate functions, so neither can borrow the
 * other's access:
 *  - customer: own tickets only, never sees staff notes or who is assigned
 *  - staff:    needs support.handle, and can't work on their own ticket
 *
 * Tickets with a `source` are enquiries from our other websites (./enquiries.ts).
 * Their sender has no account, so nothing here can reach them: staff answer by
 * email or WhatsApp and record what they sent.
 * Tickets with source EMAIL belong to the support mailbox (./email-support.ts), those
 * with source CHAT to the live chat (./live-chat.ts).
 *
 * Status: OPEN = our turn, PENDING = customer's turn, RESOLVED = done (a new
 * customer reply reopens it), CLOSED = final.
 */

const MAX_BODY = 4000;
const THREAD_LIMIT = 200; // newest messages shown per thread
export const TICKETS_PER_PAGE = 20;

function cleanBody(body: string, min = 1) {
  const b = body.trim();
  if (b.length < min) throw invalid(min > 1 ? "Describe the issue in a little more detail." : "Write a message first.", { body: [min > 1 ? `Write at least ${min} characters.` : "Write a message first."] });
  if (b.length > MAX_BODY) throw invalid(`Keep it under ${MAX_BODY.toLocaleString("en")} characters.`, { body: ["This message is too long."] });
  return b;
}

export const canHandle: Prisma.UserWhereInput = {
  status: "ACTIVE",
  deletedAt: null,
  roles: { some: { role: { OR: [{ key: "super_admin" }, { permissions: { some: { permission: { key: "support.handle" } } } }] } } },
};

export async function agentIds(tx: DbOrTx, exceptUserId?: string) {
  const staff = await tx.user.findMany({ where: { ...canHandle, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) }, select: { id: true } });
  return staff.map((s) => s.id);
}

/** Newest messages, returned oldest first. */
const thread = { orderBy: { createdAt: "desc" }, take: THREAD_LIMIT } as const;

const pageOf = (page: number) => (Number.isInteger(page) && page > 0 ? Math.min(page, 10_000) : 1);

// ------------------------------------------------------------------ customer

export async function openTicket(actor: Actor, subject: string, category: string, body: string, orderId?: string) {
  await rateLimit("support", actor.userId);
  const title = subject.trim();
  if (title.length < 4) throw invalid("Add a short subject.", { subject: ["Write at least 4 characters."] });
  if (!isTicketCategory(category)) throw invalid("Choose a topic.", { category: ["Choose a topic."] });
  const text = cleanBody(body, 10);
  if (orderId && !(await db.order.count({ where: { id: orderId, buyerId: actor.userId } }))) throw notFound("Order");

  return db.$transaction(async (tx) => {
    const now = new Date();
    const ticket = await tx.supportTicket.create({
      data: {
        userId: actor.userId,
        subject: title.slice(0, 120),
        category,
        orderId: orderId || null,
        waitingSince: now,
        messages: { create: { authorId: actor.userId, body: text, createdAt: now } },
      },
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
        createdAt: new Date(now.getTime() + 1), // after the customer's message in thread order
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
      link: `/account/support/${ticket.id}`,
      email: true,
    });
    await notifyUsers(tx, await agentIds(tx, actor.userId), {
      category: "SECURITY",
      title: "New support ticket",
      body: `${ticket.subject} (ticket ${ticket.id})`,
      link: `/admin/support/${ticket.id}`,
      email: true,
    });
    return ticket;
  });
}

export async function listMyTickets(actor: Actor, page = 1) {
  const where = { userId: actor.userId, source: null };
  const p = pageOf(page);
  const [total, rows] = await Promise.all([
    db.supportTicket.count({ where }),
    db.supportTicket.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (p - 1) * TICKETS_PER_PAGE,
      take: TICKETS_PER_PAGE,
      select: { id: true, subject: true, category: true, status: true, createdAt: true, updatedAt: true },
    }),
  ]);
  return { rows, total, page: p, pages: Math.max(1, Math.ceil(total / TICKETS_PER_PAGE)) };
}

export async function getMyTicket(actor: Actor, ticketId: string) {
  const t = await db.supportTicket.findFirst({
    where: { id: ticketId, userId: actor.userId, source: null },
    select: {
      id: true, subject: true, category: true, status: true, createdAt: true,
      order: { select: { id: true, number: true } },
      messages: { ...thread, select: { id: true, body: true, isStaff: true, isAutomated: true, createdAt: true } },
    },
  });
  if (!t) throw notFound("Ticket");
  return { ...t, messages: t.messages.reverse() };
}

/** Orders a customer can attach to a new request. */
export async function recentOrdersForTicket(actor: Actor) {
  return db.order.findMany({ where: { buyerId: actor.userId }, orderBy: { placedAt: "desc" }, take: 20, select: { id: true, number: true, placedAt: true } });
}

export async function replyAsCustomer(actor: Actor, ticketId: string, body: string) {
  const text = cleanBody(body);
  await rateLimit("support", actor.userId);
  await db.$transaction(async (tx) => {
    const t = await tx.supportTicket.findFirst({ where: { id: ticketId, userId: actor.userId, source: null }, select: { subject: true, assigneeId: true, waitingSince: true } });
    if (!t) throw notFound("Ticket");
    const now = new Date();
    // status in the WHERE clause: an agent may close it while the customer types
    const r = await tx.supportTicket.updateMany({
      where: { id: ticketId, status: { not: "CLOSED" } },
      data: { status: "OPEN", resolvedAt: null, waitingSince: t.waitingSince ?? now },
    });
    if (!r.count) throw conflict("This request is closed. Please open a new one.");
    await tx.supportMessage.create({ data: { ticketId, authorId: actor.userId, body: text, createdAt: now } });
    await notifyUsers(tx, t.assigneeId ? [t.assigneeId] : await agentIds(tx, actor.userId), {
      category: "SECURITY",
      title: "Customer replied",
      body: t.subject,
      link: `/admin/support/${ticketId}`,
    });
  });
}

export async function resolveMyTicket(actor: Actor, ticketId: string) {
  const r = await db.supportTicket.updateMany({
    where: { id: ticketId, userId: actor.userId, source: null, status: { in: ["OPEN", "PENDING"] } },
    data: { status: "RESOLVED", resolvedAt: new Date(), waitingSince: null },
  });
  if (!r.count) throw notFound("Open request");
}

// ------------------------------------------------------------------ staff

export interface TicketFilter {
  status?: string; // a status, or "ALL"; default: everything still open on either side
  priority?: string;
  category?: string;
  assignee?: string; // "me" | "none"
  source?: string; // an enquiry source, or "VINTOLOGY" for our own customers
  q?: string;
  page?: number;
}

function queueWhere(actor: Actor, f: TicketFilter): Prisma.SupportTicketWhereInput {
  const q = typeof f.q === "string" ? f.q.trim().slice(0, 80) : ""; // ?q=a&q=b arrives as an array
  return {
    status: isTicketStatus(f.status) ? f.status : f.status === "ALL" ? undefined : { in: ["OPEN", "PENDING"] },
    priority: isTicketPriority(f.priority) ? f.priority : undefined,
    category: isTicketCategory(f.category) ? f.category : undefined,
    source: isEnquirySource(f.source) || f.source === EMAIL_SOURCE || f.source === CHAT_SOURCE ? f.source : f.source === "VINTOLOGY" ? null : undefined,
    assigneeId: f.assignee === "me" ? actor.userId : f.assignee === "none" ? null : undefined,
    ...(q
      ? {
          OR: [
            { id: q },
            { subject: { contains: q, mode: "insensitive" } },
            { user: { name: { contains: q, mode: "insensitive" } } },
            { user: { email: { contains: q, mode: "insensitive" } } },
            { contactName: { contains: q, mode: "insensitive" } },
            { contactEmail: { contains: q, mode: "insensitive" } },
            { contactPhone: { contains: q } },
            { externalRef: { contains: q, mode: "insensitive" } },
            { order: { number: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}

/** Staff queue: whoever has waited longest comes first. */
export async function ticketQueue(actor: Actor, f: TicketFilter = {}) {
  requirePermission(actor, "support.handle");
  const where = queueWhere(actor, f);
  const p = pageOf(f.page ?? 1);
  const [total, rows] = await Promise.all([
    db.supportTicket.count({ where }),
    db.supportTicket.findMany({
      where,
      orderBy: [{ waitingSince: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
      skip: (p - 1) * TICKETS_PER_PAGE,
      take: TICKETS_PER_PAGE,
      select: {
        id: true, subject: true, category: true, status: true, priority: true, waitingSince: true, createdAt: true, updatedAt: true, source: true, contactName: true,
        user: { select: { name: true } },
        assignee: { select: { id: true, name: true } },
        _count: { select: { messages: true, notes: true } },
      },
    }),
  ]);
  return { rows, total, page: p, pages: Math.max(1, Math.ceil(total / TICKETS_PER_PAGE)) };
}

/** `customersOnly` leaves out enquiries from our other websites. */
export async function ticketStats(actor: Actor, { customersOnly = false } = {}) {
  requirePermission(actor, "support.handle");
  const since = new Date(Date.now() - 30 * 86_400_000);
  const from = customersOnly ? { source: null } : {};
  const active = { ...from, status: { in: ["OPEN", "PENDING"] as TicketStatusKey[] } };
  const [needsReply, urgent, unassigned, mine, waitedOverADay, response] = await Promise.all([
    db.supportTicket.count({ where: { ...from, status: "OPEN" } }),
    db.supportTicket.count({ where: { ...active, priority: "URGENT" } }),
    db.supportTicket.count({ where: { ...active, assigneeId: null } }),
    db.supportTicket.count({ where: { ...active, assigneeId: actor.userId } }),
    db.supportTicket.count({ where: { ...from, status: "OPEN", waitingSince: { lt: new Date(Date.now() - REPLY_TARGET_MS) } } }),
    db.$queryRaw<{ hours: number | null }[]>`
      SELECT (percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM ("firstResponseAt" - "createdAt")) / 3600))::float8 AS hours
      FROM support_tickets WHERE "createdAt" >= ${since} AND "firstResponseAt" IS NOT NULL AND (NOT ${customersOnly}::boolean OR source IS NULL)`,
  ]);
  return { needsReply, urgent, unassigned, mine, waitedOverADay, medianFirstResponseHours: response[0]?.hours ?? null };
}

export async function getStaffTicket(actor: Actor, ticketId: string) {
  requirePermission(actor, "support.handle");
  const t = await db.supportTicket.findUnique({
    where: { id: ticketId },
    include: {
      user: { select: { id: true, name: true, email: true, createdAt: true, status: true, _count: { select: { tickets: true, orders: true } } } },
      assignee: { select: { id: true, name: true } },
      order: { select: { id: true, number: true, status: true } },
      messages: { ...thread, include: { author: { select: { name: true } } } },
      notes: { orderBy: { createdAt: "desc" }, take: 100, include: { author: { select: { name: true } } } },
    },
  });
  if (!t) throw notFound("Ticket");
  return { ...t, messages: t.messages.reverse(), isOwn: t.userId === actor.userId };
}

export async function supportAgents(actor: Actor) {
  requirePermission(actor, "support.handle");
  return db.user.findMany({ where: canHandle, orderBy: { name: "asc" }, take: 100, select: { id: true, name: true } });
}

/** Load a ticket this agent may work on. */
export async function workable(tx: DbOrTx, actor: Actor, ticketId: string) {
  requirePermission(actor, "support.handle");
  const t = await tx.supportTicket.findUnique({ where: { id: ticketId } });
  if (!t) throw notFound("Ticket");
  const own = t.userId === actor.userId || (t.source === EMAIL_SOURCE && (await tx.emailCase.count({ where: { ticketId, customerId: actor.userId } })) > 0);
  if (own) throw forbidden("This is your own request. Another team member has to handle it.");
  return t;
}

export async function replyAsStaff(actor: Actor, ticketId: string, body: string, opts: { resolve?: boolean; via?: string } = {}) {
  const text = cleanBody(body);
  await db.$transaction(async (tx) => {
    const t = await workable(tx, actor, ticketId);
    if (t.source === EMAIL_SOURCE) throw invalid("Answer this one from Email support, so the customer receives it.");
    if (t.source === CHAT_SOURCE) throw invalid("Answer this one from Live chat.");
    const now = new Date();
    const r = await tx.supportTicket.updateMany({
      where: { id: ticketId, status: { not: "CLOSED" } },
      data: {
        status: opts.resolve ? "RESOLVED" : "PENDING",
        resolvedAt: opts.resolve ? now : null,
        waitingSince: null,
        firstResponseAt: t.firstResponseAt ?? now,
        assigneeId: t.assigneeId ?? actor.userId, // whoever answers first owns it
      },
    });
    if (!r.count) throw conflict("This ticket is closed. Reopen it before replying.");
    const m = await tx.supportMessage.create({ data: { ticketId, authorId: actor.userId, body: text, isStaff: true, createdAt: now } });
    await audit(tx, { actorId: actor.userId, action: "support.reply", entityType: "support_ticket", entityId: ticketId, after: { messageId: m.id, resolved: !!opts.resolve, ...(opts.via ? { via: opts.via } : {}) } });
    if (t.userId) await notifyUsers(tx, [t.userId], {
      category: "SECURITY",
      title: opts.resolve ? "Support replied and resolved your request" : "Support replied",
      body: t.subject,
      link: `/account/support/${ticketId}`,
      email: true,
    });
  });
}

export async function addTicketNote(actor: Actor, ticketId: string, body: string, via?: string) {
  const text = cleanBody(body);
  await db.$transaction(async (tx) => {
    await workable(tx, actor, ticketId);
    const n = await tx.supportNote.create({ data: { ticketId, authorId: actor.userId, body: text } });
    await audit(tx, { actorId: actor.userId, action: "support.note", entityType: "support_ticket", entityId: ticketId, after: { noteId: n.id, ...(via ? { via } : {}) } });
  });
}

/** Change status, priority or assignee. Omitted fields stay as they are. */
export async function updateTicket(actor: Actor, ticketId: string, change: { status?: string; priority?: string; assigneeId?: string | null }, via?: string) {
  if (change.status !== undefined && !isTicketStatus(change.status)) throw invalid("Choose a valid status.");
  if (change.priority !== undefined && !isTicketPriority(change.priority)) throw invalid("Choose a valid priority.");
  await db.$transaction(async (tx) => {
    const t = await workable(tx, actor, ticketId);
    if (t.source === CHAT_SOURCE) throw invalid("Change this one from Live chat.");
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const data: Prisma.SupportTicketUncheckedUpdateManyInput = {};

    if (change.priority !== undefined && change.priority !== t.priority) {
      before.priority = t.priority;
      after.priority = data.priority = change.priority as TicketPriority;
    }
    if (change.assigneeId !== undefined && (change.assigneeId || null) !== t.assigneeId) {
      const next = change.assigneeId || null;
      if (next === t.userId) throw invalid("A ticket can't be assigned to the person who opened it.");
      if (next && !(await tx.user.count({ where: { ...canHandle, id: next } }))) throw invalid("Choose someone from the support team.");
      before.assigneeId = t.assigneeId;
      after.assigneeId = data.assigneeId = next;
    }
    if (change.status !== undefined && change.status !== t.status) {
      const status = change.status as TicketStatusKey;
      const now = new Date();
      before.status = t.status;
      after.status = data.status = status;
      data.resolvedAt = status === "RESOLVED" || status === "CLOSED" ? (t.resolvedAt ?? now) : null;
      data.waitingSince = status === "OPEN" ? (t.waitingSince ?? now) : null;
    }
    if (!Object.keys(after).length) return;

    const r = await tx.supportTicket.updateMany({ where: { id: ticketId, updatedAt: t.updatedAt }, data });
    if (!r.count) throw conflict("This ticket was just updated. Refresh and try again.");
    await audit(tx, { actorId: actor.userId, action: "support.update", entityType: "support_ticket", entityId: ticketId, before, after: via ? { ...after, via } : after });
    if (typeof after.assigneeId === "string" && after.assigneeId !== actor.userId) {
      await notifyUsers(tx, [after.assigneeId], { category: "SECURITY", title: "Support ticket assigned to you", body: t.subject, link: staffTicketPath(t) });
    }
    if (t.userId && (after.status === "RESOLVED" || after.status === "CLOSED")) {
      await notifyUsers(tx, [t.userId], { category: "SECURITY", title: `Support request ${after.status === "RESOLVED" ? "resolved" : "closed"}`, body: t.subject, link: `/account/support/${ticketId}` });
    }
  });
}
