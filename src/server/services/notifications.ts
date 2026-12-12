import "server-only";
import { db, type DbOrTx } from "@/server/db";
import type { Actor } from "@/server/auth/actor";

export type NotificationCategory =
  | "ORDER"
  | "OFFER"
  | "MESSAGE"
  | "PAYMENT"
  | "PAYOUT"
  | "RETURN"
  | "REVIEW"
  | "VERIFICATION"
  | "SECURITY"
  | "PROMOTION";

interface NotifyInput {
  category: NotificationCategory;
  title: string;
  body: string;
  link?: string;
  /** also queue an email (delivered by a background worker / provider adapter) */
  email?: boolean;
}

/**
 * In-app notification + optional outbound channels (email/SMS/push are queued
 * in outbound_messages and delivered by a worker — see src/server/jobs).
 */
export async function notifyUsers(tx: DbOrTx, userIds: string[], n: NotifyInput) {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return;
  await tx.notification.createMany({
    data: unique.map((userId) => ({ userId, category: n.category, title: n.title, body: n.body, link: n.link })),
  });
  if (n.email) {
    const users = await tx.user.findMany({ where: { id: { in: unique } }, select: { email: true } });
    await tx.outboundMessage.createMany({
      data: users.map((u) => ({ channel: "EMAIL", to: u.email, subject: n.title, body: `${n.body}${n.link ? `\n\n${n.link}` : ""}` })),
    });
  }
}

export async function vendorUserIds(tx: DbOrTx, vendorId: string) {
  const members = await tx.vendorMember.findMany({ where: { vendorId }, select: { userId: true } });
  return members.map((m) => m.userId);
}

export async function notifyVendor(tx: DbOrTx, vendorId: string, n: NotifyInput) {
  await notifyUsers(tx, await vendorUserIds(tx, vendorId), n);
}

export async function listNotifications(actor: Actor, take = 50) {
  return db.notification.findMany({ where: { userId: actor.userId }, orderBy: { createdAt: "desc" }, take });
}

export async function unreadCounts(userId: string) {
  const [notifications, rows] = await Promise.all([
    db.notification.count({ where: { userId, readAt: null } }),
    // parameterised raw query: unread = a message from someone else after my lastReadAt
    db.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(DISTINCT p."conversationId")::bigint AS n
      FROM conversation_participants p
      JOIN messages m ON m."conversationId" = p."conversationId"
      WHERE p."userId" = ${userId}
        AND p."archivedAt" IS NULL
        AND m."senderId" IS DISTINCT FROM ${userId}
        AND (p."lastReadAt" IS NULL OR m."createdAt" > p."lastReadAt")`,
  ]);
  return { notifications, conversations: Number(rows[0]?.n ?? 0) };
}

export async function markAllRead(actor: Actor) {
  await db.notification.updateMany({ where: { userId: actor.userId, readAt: null }, data: { readAt: new Date() } });
}

export async function markRead(actor: Actor, id: string) {
  // ownership enforced in the where clause
  await db.notification.updateMany({ where: { id, userId: actor.userId }, data: { readAt: new Date() } });
}
