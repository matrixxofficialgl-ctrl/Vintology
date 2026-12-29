import "server-only";
import { randomInt } from "node:crypto";
import { db, type DbOrTx } from "@/server/db";
import type { Actor } from "@/server/auth/actor";
import { newToken, sha256 } from "@/server/auth/crypto";
import { AppError, conflict, invalid, notFound } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { chatChanged } from "@/server/chat-bus";
import { sniff, storage } from "@/server/storage";
import { CHAT_SOURCE, staffTicketPath, TICKET_PRIORITIES, type TicketPriority } from "@/domain/support";
import {
  chatLanguage, chatProblems, chatPrompt, CHAT_LIMITS, CHAT_LINES, CHAT_SAY, GUEST_HOURS, IDLE_CLOSE_MS, maskPrivate, MIN_CONFIDENCE, nextLanguage, ONLINE_MS, parseChatAnswer,
  personOnly, REMIND_MINUTES, REMIND_MS, SUMMARY_PROMPT, wantsPerson, type ChatEventType, type Matter,
} from "@/domain/live-chat";
import { askOnce, assistantSettings, buildAccountContext, catalogueContext, defaultModelRunner, logUsage, type ModelRunner } from "./assistant";
import { emailSettings } from "./email-support";
import { agentIds, canHandle } from "./support";
import { notifyUsers } from "./notifications";
import type { LiveChat, Prisma, SupportTicket } from "@/generated/prisma/client";

/**
 * Live chat, customer side: starting, writing, the AI's turn and the handover to a
 * person. Agents work in ./live-chat-staff.ts, Muse in ./muse-support.ts.
 *
 * - A chat is a support ticket with source CHAT plus one live_chats row.
 * - Who may read it: the account it belongs to, or the browser that holds the guest
 *   token. Every function takes a Visitor and looks the chat up through ownedBy().
 * - Every write locks the ticket row first, so messages, answers and handovers of
 *   one chat happen one after the other.
 * - Rule for "resolved": the customer says it is solved, or an agent marks it. An
 *   answer alone, also from the AI, never counts.
 */

export type Tx = Prisma.TransactionClient;
export type Chat = SupportTicket & { liveChat: LiveChat };
/** Who is asking: a signed-in account, a guest's token, or both. */
export type Visitor = { actor: Actor | null; token: string | null };

const HOUR = 3_600_000;
/** The AI has this long before its chat goes to a person. */
const AI_OVERDUE_MS = 2 * 60_000;

// ------------------------------------------------------------------ settings

const KEYS = { enabled: "chat.enabled", museTemplates: "chat.museTemplates", museSuspended: "muse.suspended" } as const;
export type ChatSettings = Record<keyof typeof KEYS, boolean>;
export const CHAT_SETTING_KEYS = KEYS;

/** Everything is off until the owner switches it on. */
export async function chatSettings(tx: DbOrTx = db): Promise<ChatSettings> {
  const rows = await tx.platformSetting.findMany({ where: { key: { in: Object.values(KEYS) } } });
  const on = (k: keyof typeof KEYS) => rows.find((r) => r.key === KEYS[k])?.value === true;
  return { enabled: on("enabled"), museTemplates: on("museTemplates"), museSuspended: on("museSuspended") };
}

// ------------------------------------------------------------------ shared building blocks

const ownedBy = (v: Visitor, now: Date): Prisma.SupportTicketWhereInput => ({
  source: CHAT_SOURCE,
  OR: [
    ...(v.actor ? [{ userId: v.actor.userId }] : []),
    ...(v.token ? [{ userId: null, liveChat: { guestTokenHash: sha256(v.token), guestExpiresAt: { gt: now } } }] : []),
    { id: "" }, // nobody: an empty OR must never match everything
  ],
});

const isChat = (t: SupportTicket & { liveChat: LiveChat | null }): t is Chat => t.liveChat !== null;

async function own(tx: DbOrTx, v: Visitor, id: string, now = new Date()): Promise<Chat> {
  const t = await tx.supportTicket.findFirst({ where: { AND: [{ id }, ownedBy(v, now)] }, include: { liveChat: true } });
  if (!t || !isChat(t)) throw notFound("Chat");
  return t;
}

/** Locks the chat. Take the time after this, so messages keep the order they were stored in. */
export async function lockChat(tx: Tx, id: string): Promise<Chat> {
  await tx.$queryRaw`SELECT "id" FROM "support_tickets" WHERE "id" = ${id} FOR UPDATE`;
  const t = await tx.supportTicket.findFirst({ where: { id, source: CHAT_SOURCE }, include: { liveChat: true } });
  if (!t || !isChat(t)) throw notFound("Chat");
  return t;
}

export const chatEvent = (tx: Tx, ticketId: string, type: ChatEventType, o: { actorId?: string | null; targetId?: string | null; detail?: string | null; at?: Date } = {}) =>
  tx.liveChatEvent.create({ data: { ticketId, type, actorId: o.actorId ?? null, targetId: o.targetId ?? null, detail: o.detail?.slice(0, 500) ?? null, createdAt: o.at } });

/** A line in the conversation about the conversation. Both sides see it. */
export const chatLine = (tx: Tx, t: Chat, line: keyof typeof CHAT_LINES, at: Date, name = "") =>
  tx.supportMessage.create({ data: { ticketId: t.id, kind: "EVENT", isStaff: true, isAutomated: true, body: CHAT_LINES[line][chatLanguage(t.liveChat.language)].replace("{name}", () => name), createdAt: at } });

const say = (tx: Tx, ticketId: string, body: string, at: Date) => tx.supportMessage.create({ data: { ticketId, isStaff: true, isAutomated: true, body, createdAt: at } });

export const after = (d: Date, ms: number) => new Date(d.getTime() + ms);
export const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "Vintology";
export const higher = (a: string, b: string): TicketPriority => {
  const at = (p: string) => Math.max(0, TICKET_PRIORITIES.indexOf(p as TicketPriority)); // highest first
  return TICKET_PRIORITIES[Math.min(at(a), at(b))]!;
};

/** Agents at their desk who may take this customer's chat. */
export async function onlineAgents(tx: DbOrTx, customerId: string | null, now = new Date()): Promise<string[]> {
  const here = await tx.supportPresence.findMany({ where: { available: true, seenAt: { gt: after(now, -ONLINE_MS) } }, select: { userId: true } });
  if (!here.length) return [];
  const staff = await tx.user.findMany({ where: { AND: [canHandle, { id: { in: here.map((h) => h.userId), ...(customerId ? { not: customerId } : {}) } }] }, select: { id: true } });
  return staff.map((s) => s.id);
}

/** The one with the fewest open chats. */
async function leastBusy(tx: Tx, ids: string[]) {
  if (ids.length < 2) return ids[0] ?? null;
  const load = await tx.supportTicket.groupBy({ by: ["assigneeId"], where: { source: CHAT_SOURCE, assigneeId: { in: ids }, status: { in: ["OPEN", "PENDING"] } }, _count: { _all: true } });
  const count = (id: string) => load.find((l) => l.assigneeId === id)?._count._all ?? 0;
  return [...ids].sort((a, b) => count(a) - count(b) || a.localeCompare(b))[0]!;
}

// ------------------------------------------------------------------ handover

/** Readable at once and without the AI. summarise() replaces it when the AI is available. */
async function plainSummary(tx: Tx, ticketId: string, reason: string) {
  const said = await tx.supportMessage.findMany({ where: { ticketId, isStaff: false, kind: null }, orderBy: { createdAt: "desc" }, take: 3, select: { body: true } });
  const quotes = said.reverse().map((m) => `“${m.body.replace(/\s+/g, " ").slice(0, 200) || "(file)"}”`).join(" ");
  return `${reason}. Customer's last messages: ${quotes || "none"}`;
}

/** Gives the chat to a person. The AI stops, except that it may keep helping while nobody is online. */
export async function handover(tx: Tx, t: Chat, reason: string, o: { matter?: Matter | null; actorId?: string | null; now: Date }) {
  const online = await onlineAgents(tx, t.userId, o.now);
  const assignee = t.assigneeId && online.includes(t.assigneeId) ? t.assigneeId : await leastBusy(tx, online);
  const priority = higher(t.priority, o.matter?.priority ?? "NORMAL");
  await tx.supportTicket.update({ where: { id: t.id }, data: { status: "OPEN", resolvedAt: null, waitingSince: t.waitingSince ?? o.now, priority, assigneeId: assignee ?? t.assigneeId } });
  await tx.liveChat.update({
    where: { ticketId: t.id },
    data: { mode: "WAITING", handoverReason: reason.slice(0, 300), requestedHumanAt: o.now, takenAt: null, remindedAt: null, aiOffersHuman: false, aiFailures: 0, aiSummary: await plainSummary(tx, t.id, reason), ...(o.matter ? { topic: o.matter.topic } : {}) },
  });
  await say(tx, t.id, CHAT_SAY[online.length ? "handoverOnline" : "handoverOffline"][chatLanguage(t.liveChat.language)], o.now);
  await chatLine(tx, t, "waiting", after(o.now, 1));
  await chatEvent(tx, t.id, "HANDOVER", { actorId: o.actorId, detail: reason, at: o.now });
  if (assignee && assignee !== t.assigneeId) await chatEvent(tx, t.id, "ASSIGNED", { targetId: assignee, detail: "Automatic", at: after(o.now, 1) });
  await notifyUsers(tx, assignee ? [assignee] : await agentIds(tx, t.userId ?? undefined), {
    category: "SECURITY",
    title: priority === "URGENT" ? "Urgent: a customer is waiting in the live chat" : "A customer is waiting in the live chat",
    body: `${t.liveChat.reference}: ${reason}`,
    link: staffTicketPath(t),
    email: !assignee, // nobody is at their desk
  });
}

/** "Talk to a person". Returns true when the chat was handed over now. */
export async function requestHuman(v: Visitor, id: string): Promise<boolean> {
  await own(db, v, id);
  await rateLimit("chatMessage", limitKey(v, id));
  const done = await db.$transaction(async (tx) => {
    const t = await lockChat(tx, id);
    if (t.status === "CLOSED") throw conflict(ENDED);
    if (t.liveChat.mode !== "AI") return false;
    await handover(tx, t, "Asked for a person", { actorId: v.actor?.userId, now: new Date() });
    return true;
  });
  if (done) await chatChanged(id);
  return done;
}

/** Replaces the plain summary with a short one by the AI. Best effort. */
export async function summarise(id: string, runner: ModelRunner = defaultModelRunner) {
  const settings = await assistantSettings();
  if (!settings.enabled) return;
  const messages = (await db.supportMessage.findMany({ where: { ticketId: id, kind: null, ticket: { source: CHAT_SOURCE } }, orderBy: { createdAt: "desc" }, take: 20 })).reverse();
  if (!messages.length) return;
  try {
    await rateLimit("assistantGlobalDaily", "all");
  } catch {
    return;
  }
  const input = JSON.stringify(messages.map((m) => ({ from: m.isStaff ? (m.isAutomated ? "AI" : "AGENT") : "CUSTOMER", text: m.body.slice(0, 600) })));
  const r = await askOnce(runner, settings.model, [{ role: "system", content: SUMMARY_PROMPT }, { role: "user", content: input }], { maxTokens: 250, timeoutMs: 20_000, maxChars: 1500 });
  await logUsage({ userId: null, role: "CHAT_SUMMARY", model: settings.model, outcome: r.outcome, inputChars: input.length, outputChars: r.text.length, latencyMs: r.latencyMs, ticketId: id });
  const text = maskPrivate(r.text.trim()).text;
  if (r.outcome !== "OK" || text.length < 10) return;
  const { count } = await db.liveChat.updateMany({ where: { ticketId: id, mode: { not: "AI" } }, data: { aiSummary: text.slice(0, 1000) } });
  if (count) await chatChanged(id);
}

// ------------------------------------------------------------------ writing

const ENDED = "This chat has ended. Please start a new one.";
const limitKey = (v: Visitor, id: string) => v.actor?.userId ?? id;
const reference = () => `VC-${Array.from({ length: 6 }, () => "23456789ABCDEFGHJKMNPQRSTUVWXYZ"[randomInt(31)]).join("")}`;
const cleanClientId = (v: string) => {
  if (!/^[\w-]{8,64}$/.test(v)) throw invalid("Please reload the page and try again.");
  return v;
};

function cleanText(body: string) {
  const text = body.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "").trim();
  if (!text) throw invalid("Write a message first.");
  if (text.length > CHAT_LIMITS.message) throw invalid(`Keep it under ${CHAT_LIMITS.message.toLocaleString("en")} characters.`);
  return maskPrivate(text);
}

type NewFile = { name: string; mime: string; size: number; key: string };

/** Stores one customer message. Returns false when it was already stored. */
async function addCustomerMessage(tx: Tx, t: Chat, v: Visitor, m: { body: string; clientId: string; file?: NewFile }): Promise<boolean> {
  if (await tx.supportMessage.count({ where: { ticketId: t.id, clientId: m.clientId } })) return false;
  if (t.status === "CLOSED") throw conflict(ENDED);
  if (m.file && (await tx.supportAttachment.count({ where: { message: { ticketId: t.id } } })) >= CHAT_LIMITS.filesPerChat) throw invalid(`You can send up to ${CHAT_LIMITS.filesPerChat} files in one chat.`);
  const now = new Date();
  const reopened = t.status === "RESOLVED";
  if (reopened) {
    await chatLine(tx, t, "reopened", now);
    await chatEvent(tx, t.id, "REOPENED", { actorId: v.actor?.userId, detail: "The customer wrote again", at: now });
  }
  await tx.supportMessage.create({
    data: { ticketId: t.id, authorId: t.userId, body: m.body, clientId: m.clientId, createdAt: after(now, reopened ? 1 : 0), ...(m.file ? { attachment: { create: m.file } } : {}) },
  });
  await tx.supportTicket.update({ where: { id: t.id }, data: { status: "OPEN", resolvedAt: null, waitingSince: t.waitingSince ?? now } });
  await tx.liveChat.update({
    where: { ticketId: t.id },
    data: {
      lastCustomerAt: now,
      customerReadAt: now,
      customerDeliveredAt: now,
      ...(m.file ? {} : { language: nextLanguage(m.body, t.liveChat.language) }),
      ...(t.liveChat.guestTokenHash ? { guestExpiresAt: after(now, GUEST_HOURS * HOUR) } : {}),
      ...(reopened ? { reopenedAt: now, resolvedBy: null, rating: null, remindedAt: null } : {}),
    },
  });
  // The first unanswered message is announced; the ones after it are seen together with it.
  if (t.liveChat.mode === "HUMAN" && t.assigneeId && !t.waitingSince)
    await notifyUsers(tx, [t.assigneeId], { category: "SECURITY", title: reopened ? "A customer reopened a chat" : "New message in your chat", body: `${t.liveChat.reference}: ${m.body.slice(0, 120) || "Sent a file"}`, link: staffTicketPath(t) });
  return true;
}

export type StartInput = { body: string; clientId: string; name?: string; email?: string };

/**
 * Starts a chat, or continues the open one. `token` is set for a new guest chat: the
 * route puts it in an HttpOnly cookie, and only its hash is stored. Guests must have
 * passed the Turnstile check in the route before this is called.
 */
export async function startChat(v: Visitor, input: StartInput, ip: string): Promise<{ id: string; token: string | null; masked: boolean }> {
  if (!(await chatSettings()).enabled) throw new AppError("UNAVAILABLE", "The live chat isn't available right now. Please use the contact page.", 503);
  const { text, masked } = cleanText(input.body);
  const clientId = cleanClientId(input.clientId);
  const name = v.actor ? null : maskPrivate(input.name?.replace(/\s+/g, " ").trim() ?? "").text.slice(0, 60) || "Guest"; // the database wants a name on every ticket without an account
  const email = v.actor ? null : input.email?.trim().toLowerCase().slice(0, 200) || null;
  if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email)) throw invalid("Check the email address, or leave it empty.", { email: ["Enter a valid email address."] });
  await rateLimit("chatStart", v.actor?.userId ?? ip);

  const token = v.actor ? null : newToken();
  const r = await db.$transaction(async (tx) => {
    // Two tabs starting at once get the same chat.
    if (v.actor) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`chat:${v.actor.userId}`}))`;
    const open = await tx.supportTicket.findFirst({ where: { AND: [ownedBy(v, new Date()), v.actor ? { userId: v.actor.userId } : {}], status: { in: ["OPEN", "PENDING"] } }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (open) {
      await addCustomerMessage(tx, await lockChat(tx, open.id), v, { body: text, clientId });
      return { id: open.id, token: null };
    }
    const now = new Date();
    const ref = reference();
    const t = await tx.supportTicket.create({
      data: {
        userId: v.actor?.userId ?? null, contactName: name, contactEmail: email, subject: text.replace(/\s+/g, " ").slice(0, 80), category: "Other", source: CHAT_SOURCE, externalRef: ref, waitingSince: now, createdAt: now,
        liveChat: { create: { reference: ref, guestTokenHash: token && sha256(token), guestExpiresAt: token ? after(now, GUEST_HOURS * HOUR) : null, lastCustomerAt: now } },
      },
      include: { liveChat: true },
    });
    if (!isChat(t)) throw new Error("chat not created");
    await chatEvent(tx, t.id, "STARTED", { actorId: v.actor?.userId, at: now });
    await addCustomerMessage(tx, t, v, { body: text, clientId });
    return { id: t.id, token };
  });
  await chatChanged(r.id);
  return { ...r, masked };
}

export async function sendMessage(v: Visitor, id: string, input: { body: string; clientId: string }) {
  await own(db, v, id);
  await rateLimit("chatMessage", limitKey(v, id));
  const { text, masked } = cleanText(input.body);
  const clientId = cleanClientId(input.clientId);
  const stored = await db.$transaction(async (tx) => addCustomerMessage(tx, await lockChat(tx, id), v, { body: text, clientId }));
  if (stored) await chatChanged(id);
  return { masked };
}

// ------------------------------------------------------------------ files

const FILE_TYPES = ["jpg", "png", "webp", "gif", "pdf"];

/** Images and PDFs, recognised by their content. There is no virus scan: agents are told so. */
export async function sendFile(v: Visitor, id: string, file: { bytes: Buffer; name: string; clientId: string }) {
  const t = await own(db, v, id);
  await rateLimit("chatFile", limitKey(v, id));
  const clientId = cleanClientId(file.clientId);
  if (t.status === "CLOSED") throw conflict(ENDED);
  if (file.bytes.length > CHAT_LIMITS.file) throw new AppError("TOO_LARGE", `Files can be up to ${CHAT_LIMITS.file / 1024 / 1024} MB.`, 413);
  const type = sniff(file.bytes);
  if (!type || !FILE_TYPES.includes(type.ext)) throw new AppError("INVALID", "Send a JPG, PNG, WebP or GIF image, or a PDF.", 415);
  if (await db.supportMessage.count({ where: { ticketId: id, clientId } })) return;
  const base = maskPrivate(file.name.replace(/\.[^.]*$/, "")).text.replace(/[^\p{L}\p{M}\p{N} ._()-]/gu, "").trim().slice(0, 80) || "file";
  const saved = await storage.put("private", file.bytes, type.ext, `chat-${id}`);
  const stored = await db.$transaction(async (tx) =>
    addCustomerMessage(tx, await lockChat(tx, id), v, { body: "", clientId, file: { name: `${base}.${type.ext}`, mime: type.mime, size: file.bytes.length, key: saved.key } }));
  if (stored) await chatChanged(id);
}

/** The customer whose chat it is, or an agent (not in their own case). */
export async function readFile(v: Visitor, attachmentId: string) {
  const a = await db.supportAttachment.findUnique({ where: { id: attachmentId }, include: { message: { select: { ticketId: true, ticket: { select: { source: true } } } } } });
  if (!a || a.message.ticket.source !== CHAT_SOURCE) throw notFound("File");
  if (!v.actor?.permissions.has("support.handle")) await own(db, v, a.message.ticketId).catch(() => { throw notFound("File"); });
  const bytes = await storage.read(a.key);
  if (!bytes) throw notFound("File");
  return { bytes, name: a.name, mime: a.mime };
}

// ------------------------------------------------------------------ the AI's turn

/** The customer's messages since the last answer, oldest first, and what came before. */
function split<M extends { isStaff: boolean }>(messages: M[]) {
  const last = messages.findLastIndex((m) => m.isStaff);
  return { earlier: messages.slice(0, last + 1), open: messages.slice(last + 1) };
}
/** May the AI speak? While a chat waits for a person it only helps out if nobody is there and nobody has been. */
const aiMaySpeak = (c: LiveChat, someoneOnline: boolean) => c.mode === "AI" || (c.mode === "WAITING" && !someoneOnline && !c.takenAt);

/**
 * Lets the AI answer the newest message, once. Called by the customer's browser after
 * sending; if that call never comes, the maintenance job hands the chat to a person.
 * Returns true when it was handed over, so the caller can add a summary.
 */
export async function answerChat(v: Visitor, id: string, page: string | null = null, runner: ModelRunner = defaultModelRunner): Promise<{ handedOver: boolean }> {
  await own(db, v, id);
  const nothing = { handedOver: false };
  const claimed = await db.$transaction(async (tx) => {
    const t = await lockChat(tx, id);
    if (t.status !== "OPEN" || !aiMaySpeak(t.liveChat, (await onlineAgents(tx, t.userId)).length > 0)) return null;
    const messages = (await tx.supportMessage.findMany({ where: { ticketId: id, kind: null }, orderBy: { createdAt: "desc" }, take: 16, include: { attachment: { select: { id: true } } } })).reverse();
    const { earlier, open } = split(messages);
    const newest = open.at(-1);
    if (!newest || t.liveChat.aiMessageId === newest.id) return null;
    await tx.liveChat.update({ where: { ticketId: id }, data: { aiMessageId: newest.id } });
    return { t, earlier, open, newest };
  });
  if (!claimed) return nothing;
  const { t, earlier, open, newest } = claimed;
  const text = open.map((m) => m.body).join("\n").trim();
  const language = chatLanguage(t.liveChat.language);

  /** Runs `write` only if the AI may still answer this message. */
  const finish = async (write: (tx: Tx, t: Chat, now: Date) => Promise<boolean>) => {
    const handedOver = await db.$transaction(async (tx) => {
      const now = await lockChat(tx, id);
      const latest = await tx.supportMessage.findFirst({ where: { ticketId: id, kind: null }, orderBy: { createdAt: "desc" }, select: { id: true } });
      if (now.status !== "OPEN" || latest?.id !== newest.id || !aiMaySpeak(now.liveChat, (await onlineAgents(tx, now.userId)).length > 0)) return false;
      return write(tx, now, new Date());
    });
    await chatChanged(id);
    return { handedOver };
  };
  /** A chat that already waits stays as it is: the customer has been told. */
  const toPerson = (reason: string, matter: Matter | null = null) =>
    finish(async (tx, now, at) => {
      if (now.liveChat.mode === "WAITING") {
        if (matter) await tx.supportTicket.update({ where: { id }, data: { priority: higher(now.priority, matter.priority) } });
        return false;
      }
      await handover(tx, now, reason, { matter, now: at });
      return true;
    });

  const matter = personOnly(text);
  if (matter) return toPerson(matter.reason, matter);
  if (wantsPerson(text)) return toPerson("Asked for a person");
  if (open.some((m) => m.attachment)) return toPerson("Sent a file, which the AI can't open");

  const settings = await assistantSettings();
  if (!settings.enabled) return toPerson("The AI is switched off");
  const log = { userId: t.userId, role: "CHAT", model: settings.model, ticketId: id };
  try {
    const who = t.userId ?? id;
    await rateLimit("assistant", `chat:${who}`);
    await rateLimit("assistantDaily", `chat:${who}`);
    await rateLimit("assistantGlobalDaily", "all");
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    await logUsage({ ...log, outcome: "RATE_LIMITED" });
    return toPerson("The AI's limit for this customer or for today was reached");
  }

  // Staff permissions are dropped: a chat only ever gets the customer's own facts, and no balances.
  const mine = v.actor && v.actor.userId === t.userId ? v.actor : null;
  const [context, catalogue, owner] = await Promise.all([buildAccountContext(mine && { ...mine, permissions: new Set() }), catalogueContext(text), emailSettings()]);
  const account = JSON.parse(JSON.stringify(context, (k, value) => (k === "availableBalance" || k === "pendingBalance" ? undefined : value))) as unknown;
  const system = chatPrompt(owner.facts, account, catalogue, page && /^\/[\w/-]{0,100}$/.test(page) ? page : null);
  // JSON: the customer's text can't imitate the frame around it.
  const input = JSON.stringify({ earlier: earlier.map((m) => ({ from: m.isStaff ? (m.isAutomated ? "you" : "support agent") : "customer", text: m.body.slice(0, 800) })), newest: text.slice(0, 4000) });
  const r = await askOnce(runner, settings.model, [{ role: "system", content: system }, { role: "user", content: `Answer the newest message in this chat:\n${input}` }], { maxTokens: 500, timeoutMs: 25_000 });
  const answer = r.outcome === "OK" ? parseChatAnswer(r.text) : null;
  await logUsage({ ...log, outcome: r.outcome === "OK" && !answer ? "ERROR" : r.outcome, inputChars: system.length + input.length, outputChars: r.text.length, latencyMs: r.latencyMs });
  if (!answer) return toPerson("The AI couldn't answer");

  const problems = chatProblems(answer.reply, language, JSON.stringify([account, catalogue]));
  const sure = !answer.needsHuman && answer.confidence >= MIN_CONFIDENCE && !problems.length;
  return finish(async (tx, now, at) => {
    const waiting = now.liveChat.mode === "WAITING";
    const facts = { ...(now.liveChat.topic === "OTHER" ? { topic: answer.topic } : {}) };
    if (!sure && !waiting && now.liveChat.aiFailures >= 1) {
      await handover(tx, now, "The AI couldn't answer from the approved facts", { matter: { reason: "", topic: answer.topic, priority: answer.priority }, now: at });
      return true;
    }
    if (!sure && waiting) return false; // a person is coming; repeating "I don't know" helps nobody
    await say(tx, id, sure ? answer.reply : CHAT_SAY.unsure[language], at);
    await tx.liveChat.update({ where: { ticketId: id }, data: { ...facts, lastReplyAt: at, aiOffersHuman: !sure, aiFailures: sure ? 0 : { increment: 1 } } });
    if (!waiting) await tx.supportTicket.update({ where: { id }, data: { status: "PENDING", waitingSince: null, priority: higher(now.priority, answer.priority === "LOW" ? now.priority : answer.priority) } });
    return false;
  });
}

// ------------------------------------------------------------------ ending

/** The customer ends the chat. Only their "yes, solved" counts as resolved. */
export async function endChat(v: Visitor, id: string, solved: boolean) {
  await own(db, v, id);
  await db.$transaction(async (tx) => {
    const t = await lockChat(tx, id);
    if (t.status === "CLOSED" || (t.status === "RESOLVED" && solved)) return;
    const now = new Date();
    const by = t.firstResponseAt ? "HUMAN" : t.liveChat.lastReplyAt ? "AI" : null;
    const resolved = solved && by !== null; // nobody answered: nothing was resolved
    await tx.supportTicket.update({ where: { id }, data: { status: resolved ? "RESOLVED" : "CLOSED", resolvedAt: now, waitingSince: null } });
    await tx.liveChat.update({ where: { ticketId: id }, data: { resolvedBy: resolved ? by : null, aiOffersHuman: false } });
    await chatLine(tx, t, resolved ? "resolved" : "closed", now);
    await chatEvent(tx, id, resolved ? "RESOLVED" : "CLOSED", { actorId: v.actor?.userId, detail: resolved ? "The customer said it is solved" : "Ended by the customer", at: now });
    if (t.assigneeId) await notifyUsers(tx, [t.assigneeId], { category: "SECURITY", title: resolved ? "A customer marked a chat as solved" : "A customer ended a chat", body: t.liveChat.reference, link: staffTicketPath(t) });
  });
  await chatChanged(id);
}

export async function rateChat(v: Visitor, id: string, rating: number) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw invalid("Choose 1 to 5 stars.");
  const t = await own(db, v, id);
  if (t.status !== "RESOLVED" && t.status !== "CLOSED") throw invalid("You can rate the chat when it has ended.");
  await db.liveChat.update({ where: { ticketId: id }, data: { rating } });
  await chatChanged(id);
}

// ------------------------------------------------------------------ reading

export type ChatMessage = { id: string; from: "me" | "ai" | "agent" | "event"; name: string | null; body: string; at: string; clientId: string | null; file: { id: string; name: string; mime: string; size: number } | null };

export const messagePart = { include: { attachment: { select: { id: true, name: true, mime: true, size: true } }, author: { select: { name: true } } } } satisfies Prisma.SupportMessageDefaultArgs;

/** What the browser shows. `since`: only messages from then on; the browser drops the ones it has. */
export async function chatState(v: Visitor, id: string, o: { since?: Date | null; visible?: boolean } = {}) {
  const now = new Date();
  const t = await own(db, v, id, now);
  const c = t.liveChat;
  const [rows, online] = await Promise.all([
    db.supportMessage.findMany({ where: { ticketId: id, ...(o.since ? { createdAt: { gte: after(o.since, -10_000) } } : {}) }, orderBy: { createdAt: "desc" }, take: CHAT_LIMITS.page, ...messagePart }),
    onlineAgents(db, t.userId, now),
  ]);
  rows.reverse();
  const newest = rows.filter((m) => m.kind === null).at(-1);
  const waiting = c.mode === "WAITING" && t.status === "OPEN";
  const ahead = waiting && online.length && c.requestedHumanAt
    ? await db.liveChat.count({ where: { mode: "WAITING", requestedHumanAt: { lt: c.requestedHumanAt }, ticket: { status: "OPEN" } } })
    : null;
  const agent = c.mode === "HUMAN" && t.assigneeId ? await db.user.findUnique({ where: { id: t.assigneeId }, select: { name: true } }) : null;

  // Receipts for the agent: written only when there is something new to confirm.
  const seen = rows.findLast((m) => m.isStaff)?.createdAt;
  const delivered = seen && (!c.customerDeliveredAt || c.customerDeliveredAt < seen);
  const read = seen && o.visible && (!c.customerReadAt || c.customerReadAt < seen);
  if (delivered || read) {
    await db.liveChat.update({ where: { ticketId: id }, data: { ...(delivered ? { customerDeliveredAt: now } : {}), ...(read ? { customerReadAt: now } : {}) } });
    if (c.mode === "HUMAN") await chatChanged(id);
  }
  return {
    id, reference: c.reference, status: t.status, mode: c.mode, language: chatLanguage(c.language), startedAt: t.createdAt.toISOString(),
    offerHuman: c.aiOffersHuman, online: online.length > 0, ahead, agent: agent ? firstName(agent.name) : null, rating: c.rating,
    /** Everything the customer wrote up to here has been opened by an agent. */
    readAt: c.agentReadAt?.toISOString() ?? null,
    /** The browser should ask for the AI's answer now. */
    aiDue: t.status === "OPEN" && !!newest && !newest.isStaff && newest.id !== c.aiMessageId && aiMaySpeak(c, online.length > 0),
    messages: rows.map((m): ChatMessage => ({
      id: m.id, from: m.kind ? "event" : !m.isStaff ? "me" : m.isAutomated ? "ai" : "agent", name: m.isStaff && !m.isAutomated ? firstName(m.author?.name) : null,
      body: m.body, at: m.createdAt.toISOString(), clientId: m.isStaff ? null : m.clientId, file: m.attachment,
    })),
    now: now.toISOString(),
  };
}
export type ChatState = Awaited<ReturnType<typeof chatState>>;

/** For the widget when it opens: is there a chat here, and which ones are mine? */
export async function chatOverview(v: Visitor) {
  const now = new Date();
  const [{ enabled }, chats, online] = await Promise.all([
    chatSettings(),
    v.actor || v.token
      ? db.supportTicket.findMany({ where: ownedBy(v, now), orderBy: { liveChat: { lastCustomerAt: "desc" } }, take: 10, select: { id: true, subject: true, status: true, createdAt: true, liveChat: { select: { reference: true, lastCustomerAt: true } } } })
      : [],
    onlineAgents(db, v.actor?.userId ?? null, now),
  ]);
  return {
    enabled, signedIn: !!v.actor, online: online.length > 0,
    chats: chats.map((c) => ({ id: c.id, reference: c.liveChat!.reference, subject: c.subject, open: c.status === "OPEN" || c.status === "PENDING", ended: c.status === "CLOSED", at: c.liveChat!.lastCustomerAt.toISOString() })),
  };
}

/** Throws unless this chat belongs to the visitor. For the live connection. */
export async function assertOwnChat(v: Visitor, id: string) {
  await own(db, v, id);
}

// ------------------------------------------------------------------ maintenance

/** Runs every minute. A few chats at a time: a Worker call may only make about 50 requests. */
export async function chatJobs(now = new Date()) {
  let done = 0;
  const due = async (where: Prisma.SupportTicketWhereInput, run: (tx: Tx, t: Chat) => Promise<void>) => {
    const rows = await db.supportTicket.findMany({ where: { source: CHAT_SOURCE, ...where }, orderBy: { updatedAt: "asc" }, take: 2, select: { id: true } });
    for (const { id } of rows) {
      const changed = await db.$transaction(async (tx) => {
        await lockChat(tx, id);
        const t = await tx.supportTicket.findFirst({ where: { AND: [{ id }, { source: CHAT_SOURCE }, where] }, include: { liveChat: true } }); // again, now that it is locked
        if (!t || !isChat(t)) return false;
        await run(tx, t);
        return true;
      });
      if (changed) {
        done += 1;
        await chatChanged(id);
      }
    }
  };
  await due({ status: "OPEN", waitingSince: { lt: after(now, -AI_OVERDUE_MS) }, liveChat: { mode: "AI", lastCustomerAt: { lt: after(now, -AI_OVERDUE_MS) } } }, (tx, t) => handover(tx, t, "The AI didn't answer in time", { now }));
  await due({ status: "OPEN", waitingSince: { lt: after(now, -REMIND_MS) }, liveChat: { mode: { in: ["WAITING", "HUMAN"] }, remindedAt: null } }, async (tx, t) => {
    await tx.liveChat.update({ where: { ticketId: t.id }, data: { remindedAt: now } });
    await notifyUsers(tx, await agentIds(tx, t.userId ?? undefined), { category: "SECURITY", title: "A customer is still waiting in the live chat", body: `${t.liveChat.reference} has had no answer for more than ${REMIND_MINUTES} minutes.`, link: staffTicketPath(t), email: true });
  });
  await due({ status: "PENDING", liveChat: { mode: "AI", lastCustomerAt: { lt: after(now, -IDLE_CLOSE_MS) } } }, async (tx, t) => {
    await tx.supportTicket.update({ where: { id: t.id }, data: { status: "CLOSED", resolvedAt: now, waitingSince: null } });
    await chatLine(tx, t, "closed", now);
    await chatEvent(tx, t.id, "CLOSED", { detail: "No message for 24 hours", at: now });
  });
  return done;
}

