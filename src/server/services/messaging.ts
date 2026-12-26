import "server-only";
import { EventEmitter } from "node:events";
import { db, type DbOrTx } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { forbidden, invalid, notFound } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import type { MessageType, Prisma } from "@/generated/prisma/client";
import { notifyUsers } from "./notifications";

/**
 * Real-time bus. The in-process emitter powers the SSE endpoint
 * (/api/conversations/[id]/stream) on a single instance; swap for a Redis
 * pub/sub or WebSocket gateway implementation when scaling out.
 */
export interface MessageBus {
  publish(conversationId: string, payload: { id: string }): void;
  subscribe(conversationId: string, fn: (payload: { id: string }) => void): () => void;
}
class LocalBus implements MessageBus {
  private e = new EventEmitter().setMaxListeners(1000);
  publish(id: string, payload: { id: string }) {
    this.e.emit(id, payload);
  }
  subscribe(id: string, fn: (p: { id: string }) => void) {
    this.e.on(id, fn);
    return () => void this.e.off(id, fn);
  }
}
const g = globalThis as unknown as { __vtBus?: MessageBus };
export const bus: MessageBus = (g.__vtBus ??= new LocalBus());

const MAX_LEN = 2000;

async function isBlockedBetween(tx: DbOrTx, a: string, b: string) {
  const n = await tx.userBlock.count({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] } });
  return n > 0;
}

/** Find or create the conversation between a buyer and a vendor about a listing. */
export async function ensureListingConversation(tx: DbOrTx, p: { buyerId: string; vendorId: string; listingId: string; subject: string }) {
  const sellerUserId = (await tx.vendor.findUniqueOrThrow({ where: { id: p.vendorId }, select: { ownerId: true } })).ownerId;
  if (sellerUserId === p.buyerId) throw invalid("You can't message yourself.");
  const existing = await tx.conversation.findFirst({
    where: { listingId: p.listingId, AND: [{ participants: { some: { userId: p.buyerId } } }, { participants: { some: { userId: sellerUserId } } }] },
  });
  if (existing) return existing;
  return tx.conversation.create({
    data: {
      listingId: p.listingId,
      subject: p.subject,
      participants: { create: [{ userId: p.buyerId }, { userId: sellerUserId, vendorId: p.vendorId }] },
    },
  });
}

export async function postMessage(
  tx: DbOrTx,
  m: { conversationId: string; senderId: string | null; type: MessageType; body: string; metadata?: Prisma.InputJsonValue },
) {
  const msg = await tx.message.create({ data: { ...m, body: m.body.slice(0, MAX_LEN) } });
  await tx.conversation.update({ where: { id: m.conversationId }, data: { lastMessageAt: msg.createdAt } });
  if (m.senderId) await tx.conversationParticipant.updateMany({ where: { conversationId: m.conversationId, userId: m.senderId }, data: { lastReadAt: msg.createdAt, archivedAt: null } });
  bus.publish(m.conversationId, { id: msg.id });
  return msg;
}

async function participantOrThrow(conversationId: string, userId: string) {
  const p = await db.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId } } });
  if (!p) throw notFound("Conversation"); // don't reveal existence to non-participants
  return p;
}

export async function startConversation(actor: Actor, listingId: string, body: string) {
  requirePermission(actor, "message.send");
  await rateLimit("message", actor.userId);
  const text = body.trim();
  if (!text) throw invalid("Write a message.");
  const listing = await db.listing.findFirst({ where: { id: listingId, deletedAt: null }, select: { id: true, title: true, vendorId: true, vendor: { select: { ownerId: true } } } });
  if (!listing) throw notFound("Listing");
  if (await isBlockedBetween(db, actor.userId, listing.vendor.ownerId)) throw forbidden("You can't message this seller.");
  return db.$transaction(async (tx) => {
    const convo = await ensureListingConversation(tx, { buyerId: actor.userId, vendorId: listing.vendorId, listingId, subject: listing.title });
    const hasCard = await tx.message.count({ where: { conversationId: convo.id, type: "LISTING_CARD" } });
    if (!hasCard) await postMessage(tx, { conversationId: convo.id, senderId: null, type: "LISTING_CARD", body: listing.title, metadata: { listingId } });
    await postMessage(tx, { conversationId: convo.id, senderId: actor.userId, type: "TEXT", body: text });
    await notifyUsers(tx, [listing.vendor.ownerId], { category: "MESSAGE", title: "New message", body: `${actor.name}: ${text.slice(0, 80)}`, link: `/messages/${convo.id}` });
    return convo;
  });
}

export async function sendMessage(actor: Actor, conversationId: string, body: string) {
  requirePermission(actor, "message.send");
  await rateLimit("message", actor.userId);
  const text = body.trim();
  if (!text) throw invalid("Write a message.");
  if (text.length > MAX_LEN) throw invalid(`Messages are limited to ${MAX_LEN} characters.`);
  await participantOrThrow(conversationId, actor.userId);
  const others = await db.conversationParticipant.findMany({ where: { conversationId, userId: { not: actor.userId } }, select: { userId: true } });
  for (const o of others) if (await isBlockedBetween(db, actor.userId, o.userId)) throw forbidden("You can't message this user.");
  return db.$transaction(async (tx) => {
    const msg = await postMessage(tx, { conversationId, senderId: actor.userId, type: "TEXT", body: text });
    await notifyUsers(tx, others.map((o) => o.userId), { category: "MESSAGE", title: "New message", body: `${actor.name}: ${text.slice(0, 80)}`, link: `/messages/${conversationId}` });
    return msg;
  });
}

export async function listConversations(actor: Actor, q?: string) {
  const rows = await db.conversationParticipant.findMany({
    where: {
      userId: actor.userId,
      archivedAt: null,
      ...(q
        ? {
            conversation: {
              OR: [
                { subject: { contains: q, mode: "insensitive" } },
                { messages: { some: { body: { contains: q, mode: "insensitive" } } } },
              ],
            },
          }
        : {}),
    },
    orderBy: { conversation: { lastMessageAt: "desc" } },
    take: 100,
    include: {
      conversation: {
        include: {
          listing: { select: { title: true, slug: true, images: { take: 1, orderBy: { sortOrder: "asc" }, select: { url: true } } } },
          participants: { where: { userId: { not: actor.userId } }, include: { user: { select: { id: true, name: true } } } },
          messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, type: true, createdAt: true, senderId: true } },
        },
      },
    },
  });
  return rows.map((r) => {
    const last = r.conversation.messages[0];
    return {
      id: r.conversationId,
      subject: r.conversation.subject,
      listing: r.conversation.listing,
      others: r.conversation.participants.map((p) => p.user),
      last,
      unread: !!last && last.senderId !== actor.userId && (!r.lastReadAt || last.createdAt > r.lastReadAt),
      lastMessageAt: r.conversation.lastMessageAt,
    };
  });
}

export async function getConversation(actor: Actor, conversationId: string) {
  await participantOrThrow(conversationId, actor.userId);
  const convo = await db.conversation.findUniqueOrThrow({
    where: { id: conversationId },
    include: {
      listing: { select: { id: true, title: true, slug: true, price: true, salePrice: true, currency: true, images: { take: 1, orderBy: { sortOrder: "asc" }, select: { url: true } } } },
      participants: { include: { user: { select: { id: true, name: true } } } },
      messages: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 500, include: { sender: { select: { id: true, name: true } } } },
    },
  });
  await db.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId: actor.userId } }, data: { lastReadAt: new Date() } });
  const otherIds = convo.participants.filter((p) => p.userId !== actor.userId).map((p) => p.userId);
  const blocked = await db.userBlock.findMany({ where: { blockerId: actor.userId, blockedId: { in: otherIds } }, select: { blockedId: true } });
  // Counterparty trust: a vendor-side participant shows the store's seller
  // reputation; anyone else shows their buyer reputation. Level/badges only.
  const others = convo.participants.filter((p) => p.userId !== actor.userId);
  const vendorIds = others.map((p) => p.vendorId).filter((v): v is string => !!v);
  const [vendors, users] = await Promise.all([
    db.vendor.findMany({ where: { id: { in: vendorIds } }, select: { id: true, trustLevel: true, trustBadges: true } }),
    db.user.findMany({ where: { id: { in: others.filter((p) => !p.vendorId).map((p) => p.userId) } }, select: { id: true, trustLevel: true, trustBadges: true } }),
  ]);
  const trust: Record<string, { level: string; badges: string[] }> = {};
  for (const p of others) {
    const t = p.vendorId ? vendors.find((v) => v.id === p.vendorId) : users.find((u) => u.id === p.userId);
    if (t) trust[p.userId] = { level: t.trustLevel, badges: t.trustBadges };
  }
  convo.messages.reverse(); // fetched newest first so a long thread keeps its latest messages
  return { ...convo, blockedIds: blocked.map((b) => b.blockedId), trust };
}

export async function setBlocked(actor: Actor, targetUserId: string, blocked: boolean) {
  if (targetUserId === actor.userId) throw invalid("You can't block yourself.");
  if (blocked) {
    await db.userBlock.upsert({ where: { blockerId_blockedId: { blockerId: actor.userId, blockedId: targetUserId } }, create: { blockerId: actor.userId, blockedId: targetUserId }, update: {} });
  } else {
    await db.userBlock.deleteMany({ where: { blockerId: actor.userId, blockedId: targetUserId } });
  }
}

export async function assertParticipant(actor: Actor, conversationId: string) {
  await participantOrThrow(conversationId, actor.userId);
}
