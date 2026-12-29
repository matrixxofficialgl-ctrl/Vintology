import "server-only";
import { db } from "@/server/db";
import { can, requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, forbidden, invalid } from "@/server/errors";
import { chatChanged } from "@/server/chat-bus";
import { CHAT_SOURCE, isTicketPriority, staffTicketPath, ticketCustomer } from "@/domain/support";
import { asksPrivate, CHAT_LIMITS, cleanTag, isChatTopic, maskPrivate, ONLINE_MS, type ChatTab } from "@/domain/live-chat";
import { after, chatEvent, chatLine, chatSettings, CHAT_SETTING_KEYS, firstName, higher, lockChat, messagePart, type Chat, type ChatMessage, type ChatSettings, type Tx } from "./live-chat";
import { canHandle, workable } from "./support";
import { notifyUsers } from "./notifications";
import { audit } from "./audit";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Live chat, team side. Every function checks support.handle, and workable() keeps
 * people out of their own chats. Muse uses assignTo, escalate and label from here
 * with its own identity and its own checks (./muse-support.ts).
 */

/** Who does it: an agent, or Muse's service account. */
export type By = { id: string; via?: string };

/** Runs a change on a locked chat, then tells the open windows. */
export async function onChat<T>(id: string, run: (tx: Tx, t: Chat, now: Date) => Promise<T>): Promise<T> {
  const r = await db.$transaction(async (tx) => run(tx, await lockChat(tx, id), new Date()));
  await chatChanged(id);
  return r;
}
const asAgent = <T,>(actor: Actor, id: string, run: (tx: Tx, t: Chat, now: Date) => Promise<T>) =>
  onChat(id, async (tx, t, now) => {
    await workable(tx, actor, id);
    return run(tx, t, now);
  });

const log = (tx: Tx, by: By, action: string, id: string, after?: Record<string, unknown>, before?: unknown) =>
  audit(tx, { actorId: by.id, action: `chat.${action}`, entityType: "support_ticket", entityId: id, before, after: by.via || after ? { ...after, ...(by.via ? { via: by.via } : {}) } : undefined });

/** Closing for good and opening closed chats: the agent whose chat it is, or an administrator. */
const mayClose = (actor: Actor, assigneeId: string | null) => assigneeId === actor.userId || can(actor, "admin.dashboard");
const ended = (t: Chat) => t.status === "CLOSED" || t.status === "RESOLVED";

// ------------------------------------------------------------------ at the desk

/** Heartbeat from an open Support Centre. `available` only changes when the agent switches it. */
export async function presence(actor: Actor, available?: boolean) {
  requirePermission(actor, "support.handle");
  const seenAt = new Date();
  const p = await db.supportPresence.upsert({ where: { userId: actor.userId }, create: { userId: actor.userId, available: available ?? false, seenAt }, update: { seenAt, ...(available === undefined ? {} : { available }) } });
  const waiting = await db.liveChat.count({ where: { mode: "WAITING", ticket: { status: "OPEN" } } });
  return { available: p.available, waiting };
}

/** Is this agent switched to available? For the first paint; the page then keeps it up to date. */
export async function myPresence(actor: Actor) {
  requirePermission(actor, "support.handle");
  return (await db.supportPresence.findUnique({ where: { userId: actor.userId }, select: { available: true } }))?.available ?? false;
}

/** The team with their status, for transfers and for the overview. */
export async function agentStatus(now = new Date()) {
  const [agents, desk, load] = await Promise.all([
    db.user.findMany({ where: canHandle, orderBy: { name: "asc" }, take: 100, select: { id: true, name: true } }),
    db.supportPresence.findMany(),
    db.supportTicket.groupBy({ by: ["assigneeId"], where: { source: CHAT_SOURCE, assigneeId: { not: null }, status: { in: ["OPEN", "PENDING"] } }, _count: { _all: true } }),
  ]);
  return agents.map((a) => {
    const p = desk.find((d) => d.userId === a.id);
    return { ...a, online: !!p?.available && now.getTime() - p.seenAt.getTime() < ONLINE_MS, openChats: load.find((l) => l.assigneeId === a.id)?._count._all ?? 0 };
  });
}

// ------------------------------------------------------------------ lists

const live: Prisma.SupportTicketWhereInput = { status: { in: ["OPEN", "PENDING"] } };
export const tabWhere = (tab: ChatTab, me: string): Prisma.SupportTicketWhereInput => ({
  source: CHAT_SOURCE,
  ...({
    live,
    unassigned: { ...live, assigneeId: null, liveChat: { mode: { not: "AI" } } },
    mine: { ...live, assigneeId: me },
    waiting: { status: "OPEN", liveChat: { mode: "WAITING" } },
    ai: { ...live, liveChat: { mode: "AI" } },
    human: { ...live, liveChat: { mode: "HUMAN" } },
    escalated: { ...live, liveChat: { escalatedAt: { not: null } } },
    unread: { status: "OPEN", liveChat: { mode: { not: "AI" }, OR: [{ agentReadAt: null }, { agentReadAt: { lt: db.liveChat.fields.lastCustomerAt } }] } },
    resolved: { status: { in: ["RESOLVED", "CLOSED"] } },
    reopened: { ...live, liveChat: { reopenedAt: { not: null } } },
  } satisfies Record<ChatTab, Prisma.SupportTicketWhereInput>)[tab],
});

export const CHATS_PER_PAGE = 25;
export async function chatList(actor: Actor, tab: ChatTab, q = "", page = 1) {
  requirePermission(actor, "support.handle");
  const search = q.trim().slice(0, 80);
  const contains = { contains: search, mode: "insensitive" as const };
  const where: Prisma.SupportTicketWhereInput = { AND: [tabWhere(tab, actor.userId), search ? { OR: [{ subject: contains }, { externalRef: contains }, { contactName: contains }, { user: { name: contains } }, { liveChat: { tags: { has: search.toLowerCase() } } }] } : {}] };
  const total = await db.supportTicket.count({ where });
  const pages = Math.max(1, Math.ceil(total / CHATS_PER_PAGE));
  const at = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  const rows = await db.supportTicket.findMany({
    where,
    // Longest wait first, so that "people ahead of you" in the widget is the order we work in.
    orderBy: tab === "waiting" ? { liveChat: { requestedHumanAt: "asc" } } : { liveChat: { lastCustomerAt: "desc" } },
    skip: (at - 1) * CHATS_PER_PAGE, take: CHATS_PER_PAGE,
    include: { liveChat: true, user: { select: { name: true } }, assignee: { select: { name: true } } },
  });
  return { rows, total, page: at, pages };
}

export async function chatCounts(actor: Actor) {
  requirePermission(actor, "support.handle");
  const tabs = ["live", "unassigned", "mine", "waiting", "ai", "human", "escalated", "unread", "reopened"] as const;
  const n = await Promise.all(tabs.map((t) => db.supportTicket.count({ where: tabWhere(t, actor.userId) })));
  return Object.fromEntries(tabs.map((t, i) => [t, n[i]!])) as Record<(typeof tabs)[number], number>;
}

// ------------------------------------------------------------------ one chat

/** The conversation, for the live part of the page. Opening it counts as read. */
export async function agentState(actor: Actor, id: string, o: { since?: Date | null; visible?: boolean } = {}) {
  await workable(db, actor, id);
  const now = new Date();
  const t = await db.supportTicket.findFirstOrThrow({ where: { id, source: CHAT_SOURCE }, include: { liveChat: { include: { _count: { select: { drafts: { where: { status: "PENDING" } } } } } }, assignee: { select: { name: true } } } });
  const c = t.liveChat!;
  const rows = (await db.supportMessage.findMany({ where: { ticketId: id, ...(o.since ? { createdAt: { gte: after(o.since, -10_000) } } : {}) }, orderBy: { createdAt: "desc" }, take: CHAT_LIMITS.page, ...messagePart })).reverse();
  if (o.visible && (!c.agentReadAt || c.agentReadAt < c.lastCustomerAt)) {
    await db.liveChat.update({ where: { ticketId: id }, data: { agentReadAt: now } });
    await chatChanged(id);
  }
  return {
    id, status: t.status, mode: c.mode, mine: t.assigneeId === actor.userId, assignee: t.assignee?.name ?? null,
    deliveredAt: c.customerDeliveredAt?.toISOString() ?? null, readAt: c.customerReadAt?.toISOString() ?? null,
    /** Changes when the panels around the conversation need to be loaded again. */
    version: [t.status, c.mode, t.assigneeId, t.priority, c.topic, c.tags.length, c.language, c.aiSummary?.length, c.escalatedAt?.getTime(), c.rating, c._count.drafts].join(),
    messages: rows.map((m): ChatMessage => ({
      id: m.id, from: m.kind ? "event" : !m.isStaff ? "me" : m.isAutomated ? "ai" : "agent", name: m.isStaff && !m.isAutomated ? (m.author?.name ?? null) : null,
      body: m.body, at: m.createdAt.toISOString(), clientId: null, file: m.attachment,
    })),
    now: now.toISOString(),
  };
}
export type AgentState = Awaited<ReturnType<typeof agentState>>;

export async function chatDetail(actor: Actor, id: string) {
  await workable(db, actor, id);
  const t = await db.supportTicket.findFirst({
    where: { id, source: CHAT_SOURCE },
    include: {
      liveChat: { include: { events: { orderBy: { createdAt: "asc" }, take: 200 }, drafts: { where: { status: { in: ["PENDING", "APPROVED"] } }, orderBy: { createdAt: "desc" }, take: 5 } } },
      user: { select: { id: true, name: true, createdAt: true, vendorMemberships: { select: { vendor: { select: { id: true, status: true, store: { select: { name: true } } } } } } } },
      assignee: { select: { id: true, name: true } },
      notes: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
    },
  });
  if (!t?.liveChat) throw invalid("This is not a live chat.");
  const { events, drafts, ...chat } = t.liveChat;
  const [agents, earlier] = await Promise.all([
    agentStatus(),
    t.userId ? db.supportTicket.findMany({ where: { userId: t.userId, id: { not: id } }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, subject: true, status: true, source: true, createdAt: true } }) : [],
  ]);
  const ids = [...new Set([...events.flatMap((e) => [e.actorId, e.targetId]), ...drafts.map((d) => d.createdById)].filter((x): x is string => !!x))];
  const names = new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return {
    id: t.id, subject: t.subject, status: t.status, priority: t.priority, createdAt: t.createdAt, resolvedAt: t.resolvedAt, firstResponseAt: t.firstResponseAt, waitingSince: t.waitingSince,
    customer: ticketCustomer(t), guestEmail: t.userId ? null : t.contactEmail, account: t.user, assignee: t.assignee, notes: t.notes, chat, drafts: drafts.map((d) => ({ ...d, by: names.get(d.createdById) ?? "Unknown" })),
    events: events.map((e) => ({ id: e.id, type: e.type, at: e.createdAt, detail: e.type === "REPLY" || e.type === "FIRST_REPLY" ? null : e.detail, actor: e.actorId ? (names.get(e.actorId) ?? "Unknown") : null, target: e.targetId ? (names.get(e.targetId) ?? "Unknown") : null })),
    agents: agents.filter((a) => a.id !== t.userId), earlier, mine: t.assigneeId === actor.userId, mayClose: mayClose(actor, t.assigneeId),
  };
}

// ------------------------------------------------------------------ working on a chat

export const takeOver = (actor: Actor, id: string) =>
  asAgent(actor, id, async (tx, t, now) => {
    if (ended(t)) throw conflict("This chat has ended. Reopen it first.");
    if (t.liveChat.mode === "HUMAN" && t.assigneeId === actor.userId) return;
    if (t.liveChat.mode === "HUMAN" && t.assigneeId && !can(actor, "admin.dashboard")) throw forbidden("A colleague is in this chat. Ask them to transfer it to you.");
    await tx.supportTicket.update({ where: { id }, data: { assigneeId: actor.userId } });
    await tx.liveChat.update({ where: { ticketId: id }, data: { mode: "HUMAN", takenAt: now, aiOffersHuman: false, aiFailures: 0, requestedHumanAt: t.liveChat.requestedHumanAt ?? now, agentReadAt: now } });
    await chatLine(tx, t, "joined", now, firstName(actor.name));
    await chatEvent(tx, id, "TAKEN", { actorId: actor.userId, targetId: actor.userId, at: now });
    await log(tx, { id: actor.userId }, "take_over", id, { assigneeId: actor.userId }, { assigneeId: t.assigneeId, mode: t.liveChat.mode });
  });

export async function agentReply(actor: Actor, id: string, body: string, clientId?: string) {
  const text = body.trim();
  if (!text) throw invalid("Write a message first.");
  if (text.length > CHAT_LIMITS.message) throw invalid(`Keep it under ${CHAT_LIMITS.message.toLocaleString("en")} characters.`);
  if (maskPrivate(text).masked) throw invalid("Leave out card numbers, CNIC numbers, passwords and codes.");
  if (asksPrivate(text)) throw invalid("Never ask for passwords, codes, card, bank or CNIC details in a chat.");
  await asAgent(actor, id, async (tx, t, now) => {
    if (t.liveChat.mode !== "HUMAN" || t.assigneeId !== actor.userId) throw conflict("Take over this chat first.");
    if (ended(t)) throw conflict("This chat has ended. Reopen it first.");
    if (clientId && (await tx.supportMessage.count({ where: { ticketId: id, clientId } }))) return; // sent twice
    await staffMessage(tx, t, { id: actor.userId }, text, now, { clientId });
  });
}

/** A message from our side to the customer, with everything that has to change with it. */
export async function staffMessage(tx: Tx, t: Chat, by: By, body: string, now: Date, o: { clientId?: string; automated?: boolean } = {}) {
  const m = await tx.supportMessage.create({ data: { ticketId: t.id, authorId: by.id, isStaff: true, isAutomated: !!o.automated, body, clientId: o.clientId, createdAt: now } });
  await tx.supportTicket.update({ where: { id: t.id }, data: { status: "PENDING", waitingSince: null, ...(o.automated ? {} : { firstResponseAt: t.firstResponseAt ?? now }) } });
  await tx.liveChat.update({ where: { ticketId: t.id }, data: { lastReplyAt: now, remindedAt: null, ...(o.automated ? {} : { agentReadAt: now }) } });
  // How long the customer waited for this reply, in milliseconds. Follow-ups answer nothing new.
  if (t.waitingSince && !o.automated) await chatEvent(tx, t.id, t.firstResponseAt ? "REPLY" : "FIRST_REPLY", { actorId: by.id, detail: String(Math.max(0, now.getTime() - t.waitingSince.getTime())), at: now });
  await log(tx, by, "reply", t.id, { messageId: m.id });
  const away = !t.liveChat.customerDeliveredAt || now.getTime() - t.liveChat.lastCustomerAt.getTime() > 2 * 60_000;
  if (t.userId && away) await notifyUsers(tx, [t.userId], { category: "MESSAGE", title: "Vintology Support replied in your chat", body: t.liveChat.reference, link: "/?chat=1" });
}

export async function assignTo(tx: Tx, t: Chat, by: By, toId: string, note: string, now: Date) {
  if (ended(t)) throw conflict("This chat has ended. Reopen it first.");
  if (toId === t.userId) throw invalid("A chat can't be given to the customer it belongs to.");
  if (!(await tx.user.count({ where: { AND: [canHandle, { id: toId }] } }))) throw invalid("Choose someone from the support team.");
  if (toId === t.assigneeId) return;
  // The colleague joins when they take over; until then the customer is waiting for a person.
  const moved = t.liveChat.mode !== "WAITING";
  await tx.supportTicket.update({ where: { id: t.id }, data: { assigneeId: toId, ...(moved ? { status: "OPEN", waitingSince: t.waitingSince ?? now } : {}) } });
  if (moved) {
    await tx.liveChat.update({ where: { ticketId: t.id }, data: { mode: "WAITING", requestedHumanAt: now, remindedAt: null, aiOffersHuman: false } });
    await chatLine(tx, t, "waiting", now);
  }
  await chatEvent(tx, t.id, t.assigneeId ? "TRANSFERRED" : "ASSIGNED", { actorId: by.id, targetId: toId, detail: note.trim() || null, at: now });
  await log(tx, by, t.assigneeId ? "transfer" : "assign", t.id, { assigneeId: toId }, { assigneeId: t.assigneeId });
  if (toId !== by.id) await notifyUsers(tx, [toId], { category: "SECURITY", title: "A live chat was given to you", body: `${t.liveChat.reference}${note.trim() ? `: ${note.trim().slice(0, 200)}` : ""}`, link: staffTicketPath(t) });
}
export const transferChat = (actor: Actor, id: string, toId: string, note = "") =>
  asAgent(actor, id, async (tx, t, now) => {
    if (t.assigneeId && t.assigneeId !== actor.userId && !can(actor, "admin.dashboard")) throw forbidden("Only the agent in this chat or an administrator can transfer it.");
    await assignTo(tx, t, { id: actor.userId }, toId, note, now);
  });

/** The only way back to the AI after a person was asked for. */
export const resumeAi = (actor: Actor, id: string) =>
  asAgent(actor, id, async (tx, t, now) => {
    if (ended(t)) throw conflict("This chat has ended. Reopen it first.");
    if (t.liveChat.mode === "AI") return;
    if (t.assigneeId && t.assigneeId !== actor.userId && !can(actor, "admin.dashboard")) throw forbidden("Only the agent in this chat or an administrator can give it back.");
    if (t.waitingSince) throw invalid("Answer the customer's last message first. The AI only takes new questions.");
    await tx.supportTicket.update({ where: { id }, data: { assigneeId: null } });
    await tx.liveChat.update({ where: { ticketId: id }, data: { mode: "AI", takenAt: null, requestedHumanAt: null, aiFailures: 0, aiOffersHuman: false } });
    await chatLine(tx, t, "aiBack", now);
    await chatEvent(tx, id, "AI_RESUMED", { actorId: actor.userId, at: now });
    await log(tx, { id: actor.userId }, "resume_ai", id, { mode: "AI" }, { mode: t.liveChat.mode, assigneeId: t.assigneeId });
  });

export async function escalate(tx: Tx, t: Chat, by: By, reason: string, now: Date) {
  const why = reason.trim();
  if (why.length < 5) throw invalid("Say why this needs a supervisor.", { reason: ["Write at least 5 characters."] });
  if (ended(t)) throw conflict("This chat has ended. Reopen it first.");
  await tx.supportTicket.update({ where: { id: t.id }, data: { priority: higher(t.priority, "HIGH") } });
  await tx.liveChat.update({ where: { ticketId: t.id }, data: { escalatedAt: now, escalatedReason: why.slice(0, 500) } });
  await chatEvent(tx, t.id, "ESCALATED", { actorId: by.id, detail: why, at: now });
  await log(tx, by, "escalate", t.id, { reason: why.slice(0, 500) });
  const bosses = await tx.user.findMany({ where: { AND: [canHandle, { roles: { some: { role: { key: { in: ["admin", "super_admin"] } } } } }, { id: { notIn: [by.id, ...(t.userId ? [t.userId] : [])] } }] }, select: { id: true } });
  await notifyUsers(tx, bosses.map((b) => b.id), { category: "SECURITY", title: "A live chat was escalated", body: `${t.liveChat.reference}: ${why.slice(0, 200)}`, link: staffTicketPath(t), email: true });
}
export const escalateChat = (actor: Actor, id: string, reason: string) => asAgent(actor, id, (tx, t, now) => escalate(tx, t, { id: actor.userId }, reason, now));

export async function label(tx: Tx, t: Chat, by: By, change: { priority?: string; topic?: string; tags?: string[] }, now: Date) {
  const before: Record<string, unknown> = {};
  const next: Record<string, unknown> = {};
  if (change.priority !== undefined && change.priority !== t.priority) {
    if (!isTicketPriority(change.priority)) throw invalid("Choose a valid priority.");
    before.priority = t.priority;
    next.priority = change.priority;
    await tx.supportTicket.update({ where: { id: t.id }, data: { priority: change.priority } });
  }
  const data: Prisma.LiveChatUpdateInput = {};
  if (change.topic !== undefined && change.topic !== t.liveChat.topic) {
    if (!isChatTopic(change.topic)) throw invalid("Choose a topic from the list.");
    before.topic = t.liveChat.topic;
    next.topic = data.topic = change.topic;
  }
  if (change.tags !== undefined) {
    const tags = [...new Set(change.tags.map(cleanTag).filter(Boolean))];
    if (tags.length > CHAT_LIMITS.tags) throw invalid(`Use up to ${CHAT_LIMITS.tags} tags.`);
    if (tags.join() !== t.liveChat.tags.join()) {
      before.tags = t.liveChat.tags;
      next.tags = data.tags = tags;
    }
  }
  if (!Object.keys(next).length) return;
  if (Object.keys(data).length) await tx.liveChat.update({ where: { ticketId: t.id }, data });
  await chatEvent(tx, t.id, "CHANGED", { actorId: by.id, detail: Object.entries(next).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") || "none" : v}`).join("; "), at: now });
  await log(tx, by, "update", t.id, next, before);
}
export const labelChat = (actor: Actor, id: string, change: Parameters<typeof label>[3]) => asAgent(actor, id, (tx, t, now) => label(tx, t, { id: actor.userId }, change, now));

/** RESOLVED = the customer's question is answered. CLOSED = ended without that, for example spam. OPEN = open again. */
export const setChatStatus = (actor: Actor, id: string, status: string) =>
  asAgent(actor, id, async (tx, t, now) => {
    if (status !== "RESOLVED" && status !== "CLOSED" && status !== "OPEN") throw invalid("Choose a valid status.");
    if (status === t.status || (status === "OPEN" && t.status === "PENDING")) return;
    const by = { id: actor.userId };
    if (status === "OPEN") {
      if (t.status === "CLOSED" && !mayClose(actor, t.assigneeId)) throw forbidden("Only the agent whose chat it was or an administrator can open a closed chat.");
      await tx.supportTicket.update({ where: { id }, data: { status: "OPEN", resolvedAt: null, waitingSince: now, assigneeId: actor.userId } });
      await tx.liveChat.update({ where: { ticketId: id }, data: { mode: "HUMAN", takenAt: now, reopenedAt: now, resolvedBy: null, remindedAt: null } });
      await chatLine(tx, t, "reopened", now);
      await chatLine(tx, t, "joined", after(now, 1), firstName(actor.name));
      await chatEvent(tx, id, "REOPENED", { actorId: by.id, at: now });
    } else {
      if (status === "CLOSED" && !mayClose(actor, t.assigneeId)) throw forbidden("Only the agent in this chat or an administrator can close it.");
      if (status === "RESOLVED" && !t.liveChat.lastReplyAt) throw invalid("Nobody has answered yet. Answer first, or close the chat.");
      await tx.supportTicket.update({ where: { id }, data: { status, resolvedAt: now, waitingSince: null } });
      await tx.liveChat.update({ where: { ticketId: id }, data: { resolvedBy: status === "RESOLVED" ? (t.firstResponseAt ? "HUMAN" : "AI") : null, aiOffersHuman: false } });
      await chatLine(tx, t, status === "RESOLVED" ? "resolved" : "closed", now);
      await chatEvent(tx, id, status, { actorId: by.id, at: now });
    }
    await log(tx, by, "status", id, { status }, { status: t.status });
  });

// ------------------------------------------------------------------ settings

/** Switches that decide what customers see and what Muse may do. Super Admin only. */
export async function saveChatSetting(actor: Actor, key: keyof ChatSettings, on: boolean) {
  requirePermission(actor, "support.handle");
  if (!can(actor, "role.manage")) throw forbidden("Only a Super Admin can change this.");
  await db.$transaction(async (tx) => {
    const before = (await chatSettings(tx))[key];
    if (before === on) return;
    const k = CHAT_SETTING_KEYS[key];
    await tx.platformSetting.upsert({ where: { key: k }, create: { key: k, value: on, updatedBy: actor.userId }, update: { value: on, updatedBy: actor.userId } });
    await audit(tx, { actorId: actor.userId, action: "setting.update", entityType: "setting", entityId: k, before, after: on });
  });
}

// ------------------------------------------------------------------ reports

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Chats that started in the last `days` days; the numbers about now are marked `now`. */
export async function chatReport(actor: Actor, days = 7) {
  requirePermission(actor, "support.handle");
  return chatNumbers(days);
}

export async function chatNumbers(days: number, now = new Date()) {
  const from = after(now, -Math.min(Math.max(days, 1), 90) * 86_400_000);
  const pk = after(now, 5 * 3_600_000); // Pakistan has no daylight saving time
  const today = after(new Date(Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), pk.getUTCDate())), -5 * 3_600_000);
  const [[sums], [times], topics, events, agents, workload] = await Promise.all([
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT count(*) FILTER (WHERE t."createdAt" >= ${today}) AS today,
             count(*) FILTER (WHERE t."createdAt" >= ${from}) AS total,
             count(*) FILTER (WHERE t."createdAt" >= ${from} AND t.status = 'RESOLVED' AND c."resolvedBy" = 'AI') AS "aiResolved",
             count(*) FILTER (WHERE t."createdAt" >= ${from} AND t.status = 'RESOLVED' AND c."resolvedBy" = 'HUMAN') AS "humanResolved",
             count(*) FILTER (WHERE t."createdAt" >= ${from} AND t.status = 'CLOSED') AS closed,
             count(*) FILTER (WHERE t.status = 'OPEN' AND c.mode = 'WAITING') AS "waitingNow",
             count(*) FILTER (WHERE t.status = 'OPEN') AS "unansweredNow",
             count(*) FILTER (WHERE t."createdAt" >= ${from} AND c."escalatedAt" IS NOT NULL) AS escalated,
             count(*) FILTER (WHERE t."createdAt" >= ${from} AND c."reopenedAt" IS NOT NULL) AS reopened,
             count(*) FILTER (WHERE t."createdAt" >= ${from} AND EXISTS (SELECT 1 FROM live_chat_events e WHERE e."ticketId" = t.id AND e.type = 'HANDOVER')) AS "handedOver",
             avg(c.rating) FILTER (WHERE t."createdAt" >= ${from}) AS rating,
             count(c.rating) FILTER (WHERE t."createdAt" >= ${from}) AS ratings,
             avg(extract(epoch FROM t."resolvedAt" - t."createdAt")) FILTER (WHERE t."createdAt" >= ${from} AND t.status = 'RESOLVED') AS "resolutionSeconds"
      FROM support_tickets t JOIN live_chats c ON c."ticketId" = t.id`,
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT (SELECT avg(extract(epoch FROM r.first - t."createdAt")) FROM support_tickets t
                JOIN LATERAL (SELECT min(m."createdAt") AS first FROM support_messages m WHERE m."ticketId" = t.id AND m."isStaff" AND m.kind IS NULL) r ON r.first IS NOT NULL
                WHERE t.source = ${CHAT_SOURCE} AND t."createdAt" >= ${from}) AS "firstAnswerSeconds",
             (SELECT avg(e.detail::numeric) / 1000 FROM live_chat_events e WHERE e.type IN ('FIRST_REPLY', 'REPLY') AND e."createdAt" >= ${from}) AS "humanReplySeconds"`,
    db.liveChat.groupBy({ by: ["topic"], where: { ticket: { createdAt: { gte: from } } }, _count: { _all: true }, orderBy: { _count: { topic: "desc" } } }),
    db.liveChatEvent.groupBy({ by: ["detail"], where: { type: "HANDOVER", createdAt: { gte: from } }, _count: { _all: true }, orderBy: { _count: { detail: "desc" } }, take: 8 }),
    agentStatus(now),
    db.$queryRaw<{ actorId: string; replies: bigint; seconds: unknown }[]>`
      SELECT "actorId", count(*) AS replies, avg(detail::numeric) / 1000 AS seconds FROM live_chat_events
      WHERE type IN ('FIRST_REPLY', 'REPLY') AND "createdAt" >= ${from} AND "actorId" IS NOT NULL GROUP BY "actorId"`,
  ]);
  const n = (k: string) => num(sums![k]) ?? 0;
  return {
    days, today: n("today"), total: n("total"), aiResolved: n("aiResolved"), humanResolved: n("humanResolved"), closedUnresolved: n("closed"), waitingNow: n("waitingNow"), unansweredNow: n("unansweredNow"),
    escalated: n("escalated"), reopened: n("reopened"), handedOver: n("handedOver"), handoverRate: n("total") ? n("handedOver") / n("total") : null,
    rating: num(sums!.rating), ratings: n("ratings"), resolutionSeconds: num(sums!.resolutionSeconds), firstAnswerSeconds: num(times!.firstAnswerSeconds), humanReplySeconds: num(times!.humanReplySeconds),
    topics: topics.map((t) => ({ topic: t.topic, count: t._count._all })), handoverReasons: events.map((e) => ({ reason: e.detail ?? "Unknown", count: e._count._all })),
    agents: agents.map((a) => { const w = workload.find((x) => x.actorId === a.id); return { ...a, replies: num(w?.replies) ?? 0, replySeconds: num(w?.seconds) }; }),
  };
}

