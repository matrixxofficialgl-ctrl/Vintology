import "server-only";
import { db, type DbOrTx, type Tx } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { AppError, conflict, forbidden, invalid, notFound } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { mailTransportAvailable, sendEmail, type Email } from "@/server/mail";
import { isTicketPriority, type TicketPriority } from "@/domain/support";
import {
  AUTO_CATEGORIES, autoReplyBlocker, categoryFromWords, detectLanguage, EMAIL_CATEGORIES, emailPrompt, finishReply, isEmailCategory, newText, parseAnalysis, replyProblems, replySubject,
  sensitiveMatter, templateFor, type EmailAnalysis, type EmailCategory, type EmailLanguage, type EmailMode,
} from "@/domain/email-support";
import type { EmailCase, EmailIncoming, EmailReply, Prisma } from "@/generated/prisma/client";
import { AssistantUnavailable, assistantSettings, defaultModelRunner, logUsage, raceAbort, type ModelRunner } from "./assistant";
import { messageIds, type StoredAttachment } from "./email-inbox";
import { agentIds, workable } from "./support";
import { notifyUsers } from "./notifications";
import { audit } from "./audit";

/**
 * The support mailbox after an email was stored (./email-inbox.ts).
 *
 *  processEmails  reads one new email: the AI suggests a topic and a reply, the rules in
 *                 src/domain/email-support.ts decide what may happen with it
 *  sendReplies    sends what was approved
 *
 * By default every reply waits for a person. Automatic replies need the owner's switch,
 * an allowed topic and every check to pass; the database refuses to queue a reply that
 * is neither approved nor marked automatic.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX_READS = 3; // attempts to get an answer from the AI
const MAX_SENDS = 3;
const AUTO_PER_SENDER_DAY = 3; // also ends any loop with another robot
export const EMAILS_PER_PAGE = 20;

// ------------------------------------------------------------------ settings

const KEYS = { mode: "email.mode", allowed: "email.allowed", acknowledge: "email.acknowledge", ackHours: "email.ackHours", hourlyLimit: "email.hourlyLimit", minConfidence: "email.minConfidence", facts: "email.facts" } as const;
export type EmailSettings = { mode: EmailMode; allowed: EmailCategory[]; acknowledge: boolean; ackHours: number; hourlyLimit: number; minConfidence: number; facts: string };

export async function emailSettings(tx: DbOrTx = db): Promise<EmailSettings> {
  const rows = await tx.platformSetting.findMany({ where: { key: { in: Object.values(KEYS) } } });
  const get = (k: keyof typeof KEYS) => rows.find((r) => r.key === KEYS[k])?.value;
  const number = (k: keyof typeof KEYS, fallback: number, min: number, max: number) => {
    const v = get(k);
    return typeof v === "number" && v >= min && v <= max ? v : fallback;
  };
  const allowed = get("allowed");
  const facts = get("facts");
  return {
    mode: get("mode") === "SAFE_AUTO" ? "SAFE_AUTO" : "MANUAL",
    allowed: Array.isArray(allowed) ? AUTO_CATEGORIES.filter((c) => allowed.includes(c)) : [],
    acknowledge: get("acknowledge") === true,
    ackHours: number("ackHours", 24, 1, 720),
    hourlyLimit: number("hourlyLimit", 20, 1, 200),
    minConfidence: number("minConfidence", 0.8, 0.5, 1),
    facts: typeof facts === "string" ? facts : "",
  };
}

/** Automatic sending and approved facts are the owner's decision: only Super Admin holds role.manage. */
export async function saveEmailSettings(actor: Actor, input: EmailSettings) {
  requirePermission(actor, "support.handle");
  if (!actor.permissions.has("role.manage")) throw forbidden("Only a Super Admin can change this.");
  const whole = (v: number, min: number, max: number, field: string) => {
    if (!Number.isInteger(v) || v < min || v > max) throw invalid("Please check the highlighted fields.", { [field]: [`Use a whole number from ${min} to ${max}.`] });
    return v;
  };
  const allowed = AUTO_CATEGORIES.filter((c) => input.allowed.includes(c));
  const mode: EmailMode = input.mode === "SAFE_AUTO" ? "SAFE_AUTO" : "MANUAL";
  if (mode === "SAFE_AUTO" && !allowed.length && !input.acknowledge) throw invalid("Choose at least one topic, or the “we received it” message.");
  if (!(input.minConfidence >= 0.5 && input.minConfidence <= 1)) throw invalid("Please check the highlighted fields.", { minConfidence: ["Use a number from 50 to 100."] });
  const facts = input.facts.trim();
  if (facts.length > 4000) throw invalid("Please check the highlighted fields.", { facts: ["Keep it under 4,000 characters."] });
  const next: EmailSettings = { mode, allowed, acknowledge: input.acknowledge, ackHours: whole(input.ackHours, 1, 720, "ackHours"), hourlyLimit: whole(input.hourlyLimit, 1, 200, "hourlyLimit"), minConfidence: input.minConfidence, facts };
  await db.$transaction(async (tx) => {
    const before = await emailSettings(tx);
    for (const k of Object.keys(KEYS) as (keyof typeof KEYS)[]) {
      const value = next[k] as Prisma.InputJsonValue;
      if (JSON.stringify(before[k]) === JSON.stringify(value)) continue;
      await tx.platformSetting.upsert({ where: { key: KEYS[k] }, create: { key: KEYS[k], value, updatedBy: actor.userId }, update: { value, updatedBy: actor.userId } });
      await audit(tx, { actorId: actor.userId, action: "setting.update", entityType: "setting", entityId: KEYS[k], before: before[k], after: value });
    }
    if (mode === "MANUAL") await holdAutomatic(tx);
  });
}

/** Emergency switch: anyone who may answer emails can stop automatic sending, only the owner can start it. */
export async function stopAutomaticReplies(actor: Actor) {
  requirePermission(actor, "support.handle");
  await db.$transaction(async (tx) => {
    const before = await emailSettings(tx);
    await tx.platformSetting.upsert({ where: { key: KEYS.mode }, create: { key: KEYS.mode, value: "MANUAL", updatedBy: actor.userId }, update: { value: "MANUAL", updatedBy: actor.userId } });
    const held = await holdAutomatic(tx);
    await audit(tx, { actorId: actor.userId, action: "email.automatic_stopped", entityType: "setting", entityId: KEYS.mode, before: before.mode, after: { mode: "MANUAL", held } });
  });
}
/** Automatic replies that haven't left yet become drafts for a person. */
const holdAutomatic = async (tx: Tx) => (await tx.emailReply.updateMany({ where: { status: "QUEUED", automatic: true }, data: { status: "DRAFT", automatic: false, autoKey: null } })).count;

// ------------------------------------------------------------------ reading: the AI and the rules

type Job = EmailIncoming & { case: EmailCase & { ticket: { id: string; subject: string; status: string; priority: string; contactName: string | null; assigneeId: string | null } } };

/** Reads up to `limit` new emails (one per minute: a Worker call may only make about 50 requests). Safe to run at the same time as another run. */
export async function processEmails(limit = 1, runner: ModelRunner = defaultModelRunner, now = new Date()) {
  let done = 0;
  for (let i = 0; i < limit; i++) {
    // Claimed by moving nextAttemptAt: if this run dies, the email is tried again later.
    const claimed = await db.$queryRaw<{ id: string }[]>`
      UPDATE "email_incoming" SET "attempts" = "attempts" + 1, "nextAttemptAt" = ${new Date(now.getTime() + 5 * 60_000)}
      WHERE "id" = (SELECT "id" FROM "email_incoming" WHERE "status" = 'NEW' AND "nextAttemptAt" <= ${now} ORDER BY "receivedAt" LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING "id"`;
    if (!claimed[0]) break;
    await readEmail(claimed[0].id, runner, now);
    done += 1;
  }
  return done;
}

async function readEmail(id: string, runner: ModelRunner, now: Date) {
  const email: Job = await db.emailIncoming.findUniqueOrThrow({
    where: { id },
    include: { case: { include: { ticket: { select: { id: true, subject: true, status: true, priority: true, contactName: true, assigneeId: true } } } } },
  });
  if (email.attempts > 6) {
    // Something in it breaks us every time. Shown under Failed for a person.
    await db.emailIncoming.update({ where: { id }, data: { status: "FAILED", outcome: "Couldn't be processed. Please read and answer it yourself." } });
    return;
  }
  const [later, earlier, replies, settings] = await Promise.all([
    db.emailIncoming.count({ where: { ticketId: email.ticketId, status: "NEW", receivedAt: { gt: email.receivedAt } } }),
    db.emailIncoming.findMany({ where: { ticketId: email.ticketId, id: { not: id }, receivedAt: { lte: email.receivedAt } }, orderBy: { receivedAt: "desc" }, take: 4 }),
    db.emailReply.findMany({ where: { ticketId: email.ticketId, status: "SENT" }, orderBy: { sentAt: "desc" }, take: 4 }),
    emailSettings(),
  ]);
  if (later) {
    await db.emailIncoming.update({ where: { id }, data: { status: "DONE", outcome: "Answered together with the next email" } });
    return;
  }

  const text = newText(email.body);
  const sensitive = sensitiveMatter(`${email.subject}\n${text}`);
  const result = await askAi(email, text, earlier, replies, settings.facts, runner);
  if (result === "RETRY") return; // stays NEW and is tried again in a few minutes
  const ai = result;

  const spoken = detectLanguage(text);
  const language: EmailLanguage = ai && (spoken === "OTHER" || (spoken === "EN" && ai.language !== "EN" && ai.language !== "UR")) ? ai.language : spoken;
  const known = email.case.reviewedCategory; // a person's choice stays
  const category: EmailCategory = isEmailCategory(known) ? known : (ai?.category ?? categoryFromWords(`${email.subject}\n${text}`));
  const policy = EMAIL_CATEGORIES[category].policy;
  const handled = replies.some((r) => r.approvedById) || !!email.case.ticket.assigneeId;

  if (policy === "never" && !sensitive && !email.case.customerId && !handled) {
    // Closed only when a person or the word rules agree. The AI alone could be wrong about a customer.
    const certain = known === "SPAM" || categoryFromWords(`${email.subject}\n${text}`) === "SPAM";
    await db.$transaction(async (tx) => {
      await tx.emailCase.update({ where: { ticketId: email.ticketId }, data: { ...facts(ai, category, language), isSpam: true } });
      await tx.supportTicket.update({ where: { id: email.ticketId }, data: { priority: "LOW", ...(certain ? { status: "RESOLVED", resolvedAt: now, waitingSince: null } : {}) } });
      await tx.emailIncoming.update({ where: { id }, data: { status: "DONE", outcome: certain ? "Looks like spam, not answered" : "The AI thinks this is spam. Please check: it wasn't answered" } });
      await audit(tx, { actorId: null, action: "email.spam", entityType: "support_ticket", entityId: email.ticketId, after: { byAi: !!ai } });
    });
    return;
  }

  // The AI's own words are only used when nothing in them needs a second look.
  const problems = ai?.reply ? replyProblems(ai.reply, language) : [];
  const useAi = !!ai?.reply && problems.length === 0;
  const standard = templateFor(sensitive ? "PRODUCT_COMPLAINT" : category, language);
  const body = finishReply(useAi ? ai.reply : standard, email.fromName, language);
  const risky = (email.attachments as StoredAttachment[]).some((a) => a.risky);
  const reason =
    sensitive ? sensitive.reasons.join(", ")
    : policy === "escalate" ? `${EMAIL_CATEGORIES[category].label}: always answered by a person`
    : !ai ? "The AI gave no usable answer"
    : ai.needsHuman ? "The AI couldn't answer this from the approved facts"
    : ai.confidence < settings.minConfidence ? "The AI wasn't sure enough"
    : language === "OTHER" ? "Written in a language the assistant doesn't support"
    : risky ? "Has a risky attachment"
    : null;
  const blocker = autoReplyBlocker({ mode: settings.mode, allowed: settings.allowed, category, confidence: ai?.confidence ?? 0, minConfidence: settings.minConfidence, needsHuman: !ai || ai.needsHuman || !useAi, sensitive: !!sensitive, verified: email.verified, risky, truncated: email.truncated, problems })
    ?? (handled ? "A person is already handling this conversation" : null);
  const order: TicketPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];
  const priority = [ai?.priority ?? "NORMAL", sensitive?.priority ?? "LOW", isTicketPriority(email.case.ticket.priority) && email.case.ticket.priority !== "NORMAL" ? email.case.ticket.priority : "LOW"].reduce((a, b) => (order.indexOf(b as TicketPriority) > order.indexOf(a as TicketPriority) ? b : a));

  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "support_tickets" WHERE "id" = ${email.ticketId} FOR UPDATE`;
    const overLimit = settings.mode === "SAFE_AUTO" && email.verified ? await autoLimit(tx, email.fromEmail, settings, now) : null;
    const automatic = !blocker && !overLimit;
    // "We received your message": at most once per conversation in the chosen time.
    const acknowledge = !automatic && settings.mode === "SAFE_AUTO" && settings.acknowledge && !overLimit && email.verified && !handled && language !== "OTHER"
      && (!email.case.lastAutoAt || now.getTime() - email.case.lastAutoAt.getTime() >= settings.ackHours * HOUR);

    await tx.emailReply.updateMany({ where: { ticketId: email.ticketId, status: "DRAFT", kind: { not: "STAFF" } }, data: { status: "REPLACED" } });
    const base = { ticketId: email.ticketId, incomingId: id, subject: replySubject(email.subject), createdAt: now, nextAttemptAt: now };
    if (automatic) await tx.emailReply.create({ data: { ...base, kind: "AI", body, aiBody: body, status: "QUEUED", automatic: true, autoKey: id } });
    if (acknowledge) await tx.emailReply.create({ data: { ...base, kind: "TEMPLATE", body: finishReply(standard, email.fromName, language), status: "QUEUED", automatic: true, autoKey: id } });
    // A second standard message after the acknowledgement would say the same thing twice.
    if (!automatic && !(acknowledge && !useAi)) await tx.emailReply.create({ data: { ...base, kind: useAi ? "AI" : "TEMPLATE", body, aiBody: ai?.reply ? finishReply(ai.reply, email.fromName, language) : null, problems } });

    await tx.emailCase.update({ where: { ticketId: email.ticketId }, data: { ...facts(ai, category, language), isSpam: false, escalatedReason: reason ?? email.case.escalatedReason, ...(automatic || acknowledge ? { lastAutoAt: now } : {}) } });
    await tx.supportTicket.update({ where: { id: email.ticketId }, data: { priority } });
    const outcome = automatic ? "Answered automatically" : `Waiting for a person: ${reason ?? overLimit ?? blocker}`.slice(0, 300);
    await tx.emailIncoming.update({ where: { id }, data: { status: "DONE", outcome } });
    await audit(tx, { actorId: null, action: automatic ? "email.auto_reply" : "email.draft", entityType: "support_ticket", entityId: email.ticketId, after: { emailId: id, category, outcome, acknowledged: acknowledge } });
    if (!automatic) await notifyUsers(tx, await agentIds(tx, email.case.customerId ?? undefined), {
      category: "SECURITY",
      title: reason ? "An email needs a person" : "An email reply is ready to check",
      body: `${EMAIL_CATEGORIES[category].label}${priority === "URGENT" ? ", urgent" : ""}`, // no sender or subject: notifications outlive a deleted case
      link: `/admin/email/${email.ticketId}`,
    });
  });
}

const facts = (ai: EmailAnalysis | null, category: EmailCategory, language: EmailLanguage) => ({
  category, language,
  ...(ai ? { aiCategory: ai.category, sentiment: ai.sentiment, senderType: ai.senderType, action: ai.action || null, confidence: ai.confidence } : { confidence: null }),
});

async function autoLimit(tx: Tx, sender: string, settings: EmailSettings, now: Date) {
  // One automatic decision at a time, so two runs can't both take the last place.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('support-email-automatic', 0))`;
  const automatic = { automatic: true, status: { in: ["QUEUED", "SENDING", "SENT", "FAILED"] } };
  const hour = await tx.emailReply.count({ where: { ...automatic, createdAt: { gt: new Date(now.getTime() - HOUR) } } });
  if (hour >= settings.hourlyLimit) return "The hourly limit for automatic replies was reached";
  const day = await tx.emailReply.count({ where: { ...automatic, createdAt: { gt: new Date(now.getTime() - DAY) }, case: { ticket: { contactEmail: sender } } } });
  return day >= AUTO_PER_SENDER_DAY ? "This sender already got several automatic replies today" : null;
}

/** null: no AI answer, use the standard text. "RETRY": try again later. */
async function askAi(email: Job, text: string, earlier: EmailIncoming[], replies: EmailReply[], ownerFacts: string, runner: ModelRunner): Promise<EmailAnalysis | null | "RETRY"> {
  const settings = await assistantSettings();
  if (!settings.enabled) return null;
  const log = { userId: null, role: "EMAIL", model: settings.model, ticketId: email.ticketId };
  try {
    await rateLimit("supportEmailAi", "global");
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    await logUsage({ ...log, outcome: "RATE_LIMITED" });
    return null;
  }
  const history = [
    ...earlier.map((m) => ({ at: m.receivedAt, who: "CUSTOMER", text: newText(m.body) })),
    ...replies.map((r) => ({ at: r.sentAt!, who: "VINTOLOGY", text: r.body })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime()).map((m) => `${m.who}: ${m.text.slice(0, 1200)}`);
  // JSON strings: the sender's text can't imitate the frame around it.
  const files = (email.attachments as StoredAttachment[]).map((a) => a.name);
  const prompt = JSON.stringify({ earlierMessages: history, newEmail: { subject: email.subject, text: text.slice(0, 6000), attachmentNames: files } });
  const messages = [{ role: "system" as const, content: emailPrompt(ownerFacts) }, { role: "user" as const, content: `Answer the new email in this data:\n${prompt}` }];
  const started = Date.now();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 40_000);
  let out = "";
  const finish = (outcome: "OK" | "ERROR" | "TIMEOUT" | "UNAVAILABLE") => logUsage({ ...log, outcome, inputChars: prompt.length, outputChars: out.length, latencyMs: Date.now() - started });
  try {
    const it = (await raceAbort(runner(settings.model, messages, { maxTokens: 900, signal: abort.signal }), abort.signal))[Symbol.asyncIterator]();
    for (;;) {
      const { done, value } = await raceAbort(it.next(), abort.signal);
      if (done || out.length > 8000) break;
      out += value;
    }
    const analysis = parseAnalysis(out);
    await finish(analysis ? "OK" : "ERROR");
    if (analysis) return analysis;
  } catch (e) {
    if (e instanceof AssistantUnavailable) {
      await finish("UNAVAILABLE");
      return null;
    }
    console.error("[email] AI failed", e instanceof Error ? e.message : e);
    await finish(abort.signal.aborted ? "TIMEOUT" : "ERROR");
  } finally {
    clearTimeout(timer);
  }
  return email.attempts >= MAX_READS ? null : "RETRY";
}

// ------------------------------------------------------------------ sending

export type EmailTransport = (mail: Email) => Promise<string>;

/** Problems with our account or domain. Nothing is lost: sending goes on when they are fixed. */
const PAUSE = new Set(["E_RECIPIENT_PLAN_RESTRICTED", "E_SENDER_DOMAIN_NOT_AVAILABLE", "E_SENDER_NOT_VERIFIED", "E_RATE_LIMIT_EXCEEDED", "E_DAILY_LIMIT_EXCEEDED"]);
const ERROR_TEXT: Record<string, string> = {
  E_RECIPIENT_PLAN_RESTRICTED: "Waiting: the Cloudflare plan only allows sending to our own addresses",
  E_RATE_LIMIT_EXCEEDED: "Waiting: Cloudflare's sending limit was reached",
  E_DAILY_LIMIT_EXCEEDED: "Waiting: Cloudflare's daily sending limit was reached",
  E_SENDER_DOMAIN_NOT_AVAILABLE: "Waiting: the sending domain isn't ready at Cloudflare",
  E_SENDER_NOT_VERIFIED: "Waiting: the sending address isn't verified at Cloudflare",
  E_DELIVERY_FAILED: "The receiving mail server refused the email",
  UNSURE: "The connection broke while sending. It may have been sent, so check before trying again",
};

/** Sends approved replies. A reply is never sent twice: when the result is unknown it stops and asks a person. */
export async function sendReplies(limit = 2, transport: EmailTransport | null = mailTransportAvailable() ? sendEmail : null, now = new Date()) {
  if (!transport) return 0;
  const stuck = await db.emailReply.findMany({ where: { status: "SENDING", updatedAt: { lt: new Date(now.getTime() - 10 * 60_000) } }, take: 10 });
  for (const r of stuck) await fail(r, ERROR_TEXT.UNSURE!);

  let sent = 0;
  for (let i = 0; i < limit; i++) {
    const claimed = await db.$queryRaw<{ id: string }[]>`
      UPDATE "email_replies" SET "status" = 'SENDING', "attempts" = "attempts" + 1, "updatedAt" = ${now}
      WHERE "id" = (SELECT "id" FROM "email_replies" WHERE "status" = 'QUEUED' AND "nextAttemptAt" <= ${now} ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING "id"`;
    if (!claimed[0]) break;
    const reply = await db.emailReply.findUniqueOrThrow({ where: { id: claimed[0].id }, include: { case: { include: { ticket: true, emails: { orderBy: { receivedAt: "asc" }, select: { id: true, messageId: true, receivedAt: true } } } } } });
    const { ticket, emails } = reply.case;
    if (reply.automatic && (await emailSettings()).mode !== "SAFE_AUTO") {
      await db.emailReply.update({ where: { id: reply.id }, data: { status: "DRAFT", automatic: false, autoKey: null } });
      continue;
    }
    const answered = emails.find((e) => e.id === reply.incomingId) ?? emails.at(-1);
    const chain = emails.map((e) => e.messageId).filter((m): m is string => !!m).slice(-6);
    const headers: Record<string, string> = {
      ...(answered?.messageId ? { "In-Reply-To": answered.messageId, References: chain.join(" ") } : {}),
      "X-Vintology-Reply": "1", // recognised by noReplyReason if it ever comes back to us
      ...(reply.automatic ? { "Auto-Submitted": "auto-replied" } : {}),
    };
    let providerId: string;
    try {
      providerId = await transport({ to: ticket.contactEmail!, subject: reply.subject, text: reply.body, support: { headers } });
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      const known = typeof code === "string" && code.startsWith("E_") ? code : null;
      console.error("[email] send failed", reply.id, known ?? "no code", e instanceof Error ? e.message : e);
      if (known && PAUSE.has(known)) {
        await db.emailReply.update({ where: { id: reply.id }, data: { status: "QUEUED", attempts: { decrement: 1 }, nextAttemptAt: new Date(now.getTime() + 15 * 60_000), lastError: ERROR_TEXT[known] ?? known } });
        break;
      }
      const why = known ? (ERROR_TEXT[known] ?? `The email service refused it (${known})`) : ERROR_TEXT.UNSURE!;
      if (known && reply.attempts < MAX_SENDS) await db.emailReply.update({ where: { id: reply.id }, data: { status: "QUEUED", nextAttemptAt: new Date(now.getTime() + reply.attempts * 10 * 60_000), lastError: why } });
      else await fail(reply, why);
      continue;
    }
    await db.$transaction(async (tx) => {
      const done = await tx.emailReply.updateMany({ where: { id: reply.id, status: "SENDING" }, data: { status: "SENT", sentAt: now, lastError: null, providerId: providerId ? (messageIds(providerId)[0] ?? `<${providerId}>`) : null } });
      if (!done.count) return;
      const byPerson = !reply.automatic;
      const newer = emails.some((e) => answered && e.receivedAt > answered.receivedAt);
      const settles = !newer && !(reply.automatic && reply.kind === "TEMPLATE"); // an acknowledgement answers nothing
      await tx.supportTicket.updateMany({ where: { id: ticket.id, ...(settles ? { status: "OPEN" as const } : {}) }, data: { ...(settles ? { status: "PENDING" as const, waitingSince: null } : {}), ...(byPerson ? { firstResponseAt: ticket.firstResponseAt ?? now } : {}) } });
      await audit(tx, { actorId: reply.approvedById, action: "email.sent", entityType: "support_ticket", entityId: ticket.id, after: { replyId: reply.id, automatic: reply.automatic, kind: reply.kind } });
    });
    sent += 1;
  }
  return sent;
}

async function fail(reply: EmailReply, why: string) {
  await db.$transaction(async (tx) => {
    const r = await tx.emailReply.updateMany({ where: { id: reply.id, status: "SENDING" }, data: { status: "FAILED", lastError: why } });
    if (!r.count) return;
    await audit(tx, { actorId: null, action: "email.failed", entityType: "support_ticket", entityId: reply.ticketId, after: { replyId: reply.id, why } });
    await notifyUsers(tx, reply.approvedById ? [reply.approvedById] : await agentIds(tx), { category: "SECURITY", title: "An email reply wasn't sent", body: why, link: `/admin/email/${reply.ticketId}` });
  });
}

// ------------------------------------------------------------------ staff actions

const cleanReply = (body: string) => {
  const text = body.replace(/\r\n?/g, "\n").trim();
  if (text.length < 20) throw invalid("Write the reply first.", { body: ["Write at least 20 characters."] });
  if (text.length > 8000) throw invalid("The reply is too long.", { body: ["Keep it under 8,000 characters."] });
  if (/\[[^\]\n]{2,40}\]|\{\{/.test(text)) throw invalid("The reply still has a gap to fill in.", { body: ["Fill in or remove the text in brackets."] });
  return text;
};

/** The ticket row stays locked until the end, so an arriving email or a colleague can't change it midway. */
async function openCaseFor(tx: Tx, actor: Actor, ticketId: string) {
  requirePermission(actor, "support.handle");
  await tx.$queryRaw`SELECT "id" FROM "support_tickets" WHERE "id" = ${ticketId} FOR UPDATE`;
  const t = await workable(tx, actor, ticketId);
  const c = await tx.emailCase.findUnique({ where: { ticketId } });
  if (!c) throw notFound("Email");
  return { ...t, case: c };
}

/**
 * Saves the reply; with `send` it is approved and leaves within a minute or two.
 * `seenEmailId` is the newest email on the page the person was looking at.
 */
export async function saveReply(actor: Actor, ticketId: string, input: { replyId?: string; seenEmailId?: string; body: string; send: boolean }) {
  const body = cleanReply(input.body);
  await db.$transaction(async (tx) => {
    const t = await openCaseFor(tx, actor, ticketId);
    if (input.send && t.status === "CLOSED") throw conflict("This case is closed. Reopen it before replying.");
    const last = await tx.emailIncoming.findFirst({ where: { ticketId, noReplyReason: null }, orderBy: { receivedAt: "desc" } });
    if (last && input.seenEmailId !== last.id) throw conflict("The customer wrote again. Refresh the page and read the new email first.");
    const now = new Date();
    const language = t.case.language === "UR" || t.case.language === "ROMAN_UR" ? t.case.language : "EN";
    const approval = input.send ? { status: "QUEUED", approvedById: actor.userId, approvedAt: now, nextAttemptAt: now, attempts: 0, lastError: null } : {};
    let replyId = input.replyId;
    if (replyId) {
      const r = await tx.emailReply.findFirst({ where: { id: replyId, ticketId } });
      if (!r) throw notFound("Reply");
      const written = body === r.body ? {} : { body, kind: "STAFF", problems: replyProblems(body, language) };
      const done = await tx.emailReply.updateMany({ where: { id: replyId, status: { in: ["DRAFT", "FAILED"] } }, data: { ...written, incomingId: last?.id ?? r.incomingId, ...approval, ...(input.send ? { automatic: false, autoKey: null } : {}) } });
      if (!done.count) throw conflict("This reply was already sent or replaced. Refresh the page.");
      if (body !== r.body) await audit(tx, { actorId: actor.userId, action: "email.edit", entityType: "support_ticket", entityId: ticketId, after: { replyId } });
    } else {
      replyId = (await tx.emailReply.create({ data: { ticketId, incomingId: last?.id ?? null, kind: "STAFF", subject: replySubject(last?.subject ?? t.subject), body, createdById: actor.userId, problems: replyProblems(body, language), ...approval } })).id;
    }
    if (input.send) {
      await tx.emailReply.updateMany({ where: { ticketId, status: "DRAFT", id: { not: replyId } }, data: { status: "REPLACED" } });
      await tx.supportTicket.update({ where: { id: ticketId }, data: { assigneeId: t.assigneeId ?? actor.userId } });
      await audit(tx, { actorId: actor.userId, action: "email.approve", entityType: "support_ticket", entityId: ticketId, after: { replyId } });
    }
  });
}

export async function rejectReply(actor: Actor, ticketId: string, replyId: string) {
  await db.$transaction(async (tx) => {
    await openCaseFor(tx, actor, ticketId);
    const r = await tx.emailReply.updateMany({ where: { id: replyId, ticketId, status: { in: ["DRAFT", "QUEUED", "FAILED"] } }, data: { status: "REJECTED" } });
    if (!r.count) throw conflict("This reply was already sent or replaced. Refresh the page.");
    await audit(tx, { actorId: actor.userId, action: "email.reject", entityType: "support_ticket", entityId: ticketId, after: { replyId } });
  });
}

export async function escalateEmail(actor: Actor, ticketId: string, reason: string) {
  const why = reason.replace(/\s+/g, " ").trim().slice(0, 200);
  if (why.length < 3) throw invalid("Write why.", { reason: ["Write a short reason."] });
  await db.$transaction(async (tx) => {
    const t = await openCaseFor(tx, actor, ticketId);
    await tx.emailCase.update({ where: { ticketId }, data: { escalatedReason: why } });
    await tx.supportTicket.update({ where: { id: ticketId }, data: { priority: t.priority === "URGENT" ? "URGENT" : "HIGH" } });
    await audit(tx, { actorId: actor.userId, action: "email.escalate", entityType: "support_ticket", entityId: ticketId, after: { reason: why } });
    await notifyUsers(tx, (await agentIds(tx, actor.userId)).filter((id) => id !== t.case.customerId), { category: "SECURITY", title: "An email case was escalated", body: why, link: `/admin/email/${ticketId}` });
  });
}

/** Confirms or corrects the topic. Spam is a topic too. These answers are what "AI accuracy" is measured against. */
export async function setEmailCategory(actor: Actor, ticketId: string, category: string) {
  if (!isEmailCategory(category)) throw invalid("Choose a topic.");
  await db.$transaction(async (tx) => {
    const t = await openCaseFor(tx, actor, ticketId);
    const spam = category === "SPAM";
    const now = new Date();
    await tx.emailCase.update({ where: { ticketId }, data: { category, reviewedCategory: category, isSpam: spam } });
    if (spam) {
      await tx.emailReply.updateMany({ where: { ticketId, status: "DRAFT" }, data: { status: "REJECTED" } });
      if (t.status === "OPEN" || t.status === "PENDING") await tx.supportTicket.update({ where: { id: ticketId }, data: { status: "RESOLVED", resolvedAt: now, waitingSince: null } });
    } else if (t.case.isSpam && t.status === "RESOLVED") await tx.supportTicket.update({ where: { id: ticketId }, data: { status: "OPEN", resolvedAt: null, waitingSince: now, priority: "NORMAL" } });
    await audit(tx, { actorId: actor.userId, action: "email.category", entityType: "support_ticket", entityId: ticketId, before: { category: t.case.category }, after: { category } });
  });
}

// ------------------------------------------------------------------ staff pages

const OPEN = { in: ["OPEN", "PENDING"] as ("OPEN" | "PENDING")[] };
const AUTOMATIC_MAIL = ["OWN", "NO_REPLY_ADDRESS", "AUTOMATED", "MAILING_LIST"];
export const EMAIL_TABS = {
  inbox: { label: "Inbox", where: { ticket: { status: OPEN } } },
  new: { label: "New", where: { emails: { some: { status: "NEW" } } } },
  classified: { label: "Sorted by AI", where: { aiCategory: { not: null }, ticket: { status: OPEN } } },
  suggested: { label: "Suggested replies", where: { replies: { some: { status: "DRAFT", kind: "AI" } }, ticket: { status: OPEN } } },
  approval: { label: "Awaiting approval", where: { replies: { some: { status: "DRAFT" } }, ticket: { status: OPEN } } },
  escalated: { label: "Escalated", where: { escalatedReason: { not: null }, ticket: { status: OPEN } } },
  auto: { label: "Auto-replied", where: { replies: { some: { automatic: true, status: "SENT" } } } },
  failed: { label: "Failed", where: { OR: [{ emails: { some: { status: "FAILED" } } }, { replies: { some: { OR: [{ status: "FAILED" }, { status: "QUEUED", lastError: { not: null } }] } } }] } },
  spam: { label: "Spam and automatic", where: { OR: [{ isSpam: true }, { emails: { some: { noReplyReason: { in: AUTOMATIC_MAIL } }, none: { noReplyReason: null } } }] } },
  history: { label: "History", where: { ticket: { status: { in: ["RESOLVED", "CLOSED"] } }, isSpam: false } },
} as const satisfies Record<string, { label: string; where: Prisma.EmailCaseWhereInput }>;
export type EmailTab = keyof typeof EMAIL_TABS;
export const emailTab = (v: unknown): EmailTab => (typeof v === "string" && Object.hasOwn(EMAIL_TABS, v) ? (v as EmailTab) : "inbox");

export type EmailFilter = { tab?: string; q?: string; category?: string; priority?: string; assignee?: string; page?: number };

export async function emailInbox(actor: Actor, f: EmailFilter = {}) {
  requirePermission(actor, "support.handle");
  const q = typeof f.q === "string" ? f.q.trim().slice(0, 80) : "";
  const has = { contains: q, mode: "insensitive" } as const;
  const where: Prisma.EmailCaseWhereInput = {
    AND: [
      EMAIL_TABS[emailTab(f.tab)].where,
      isEmailCategory(f.category) ? { category: f.category } : {},
      { ticket: { priority: isTicketPriority(f.priority) ? f.priority : undefined, assigneeId: f.assignee === "me" ? actor.userId : f.assignee === "none" ? null : undefined } },
      q ? { OR: [{ ticketId: q }, { ticket: { OR: [{ subject: has }, { contactName: has }, { contactEmail: has }] } }, { emails: { some: { body: has } } }] } : {},
    ],
  };
  const page = Number.isInteger(f.page) && f.page! > 0 ? Math.min(f.page!, 10_000) : 1;
  const count = (tab: EmailTab) => db.emailCase.count({ where: EMAIL_TABS[tab].where });
  const [total, rows, inbox, fresh, approval, escalated, failed, last, settings] = await Promise.all([
    db.emailCase.count({ where }),
    db.emailCase.findMany({
      where,
      orderBy: [{ ticket: { waitingSince: { sort: "asc", nulls: "last" } } }, { ticket: { updatedAt: "desc" } }],
      skip: (page - 1) * EMAILS_PER_PAGE,
      take: EMAILS_PER_PAGE,
      include: {
        ticket: { select: { id: true, subject: true, status: true, priority: true, contactName: true, contactEmail: true, waitingSince: true, updatedAt: true, assignee: { select: { name: true } } } },
        emails: { orderBy: { receivedAt: "desc" }, take: 1, select: { receivedAt: true, status: true, noReplyReason: true } },
        replies: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, automatic: true } },
      },
    }),
    count("inbox"), count("new"), count("approval"), count("escalated"), count("failed"),
    db.emailIncoming.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    emailSettings(),
  ]);
  return { rows, total, page, pages: Math.max(1, Math.ceil(total / EMAILS_PER_PAGE)), counts: { inbox, new: fresh, approval, escalated, failed } as Partial<Record<EmailTab, number>>, lastReceivedAt: last?.receivedAt ?? null, settings, canSetUp: actor.permissions.has("role.manage") };
}

export async function getEmailCase(actor: Actor, ticketId: string) {
  requirePermission(actor, "support.handle");
  const c = await db.emailCase.findUnique({
    where: { ticketId },
    include: {
      ticket: { include: { assignee: { select: { id: true, name: true } }, notes: { orderBy: { createdAt: "desc" }, take: 100, include: { author: { select: { name: true } } } } } },
      emails: { orderBy: { receivedAt: "desc" }, take: 100 },
      replies: { orderBy: { createdAt: "desc" }, take: 100 },
    },
  });
  if (!c) throw notFound("Email");
  const people = [...new Set([c.customerId, ...c.replies.map((r) => r.approvedById)].filter((v): v is string => !!v))];
  const [users, history] = await Promise.all([
    db.user.findMany({ where: { id: { in: people } }, select: { id: true, name: true, createdAt: true, _count: { select: { orders: true } }, vendorMemberships: { take: 1, select: { vendor: { select: { id: true, status: true, store: { select: { name: true } } } } } } } }),
    db.auditLog.findMany({ where: { entityType: "support_ticket", entityId: ticketId }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, action: true, createdAt: true, actor: { select: { name: true } } } }),
  ]);
  return { ...c, customer: users.find((u) => u.id === c.customerId) ?? null, approver: (id: string | null) => users.find((u) => u.id === id)?.name ?? null, history, isOwn: c.customerId === actor.userId };
}

// ------------------------------------------------------------------ reports: counted from the records, nothing estimated

export async function emailReport(actor: Actor, days = 30) {
  requirePermission(actor, "support.handle");
  const since = new Date(Date.now() - days * DAY);
  const [row] = await db.$queryRaw<{ emails: number; cases: number; buyers: number; sellers: number; auto: number; reviewed: number; escalated: number; unanswered: number; response: number | null; resolution: number | null; checked: number; correct: number; failed: number; spam: number }[]>`
    WITH c AS (
      SELECT e.*, t."createdAt", t."status", t."resolvedAt",
        (SELECT min(r."sentAt") FROM "email_replies" r WHERE r."ticketId" = e."ticketId" AND r."status" = 'SENT' AND NOT (r."automatic" AND r."kind" = 'TEMPLATE')) AS answered,
        EXISTS (SELECT 1 FROM "email_incoming" i WHERE i."ticketId" = e."ticketId" AND (i."noReplyReason" IS NULL OR i."noReplyReason" IN ('DUPLICATE', 'FLOOD'))) AS human
      FROM "email_cases" e JOIN "support_tickets" t ON t."id" = e."ticketId" WHERE t."createdAt" >= ${since}
    ), real AS (SELECT * FROM c WHERE NOT "isSpam" AND human)
    SELECT
      (SELECT count(*)::int FROM "email_incoming" WHERE "receivedAt" >= ${since}) AS emails,
      (SELECT count(*)::int FROM real) AS cases,
      (SELECT count(*)::int FROM real WHERE "senderType" = 'BUYER') AS buyers,
      (SELECT count(*)::int FROM real WHERE "senderType" = 'SELLER') AS sellers,
      (SELECT count(*)::int FROM "email_replies" WHERE "status" = 'SENT' AND "automatic" AND "kind" = 'AI' AND "sentAt" >= ${since}) AS auto,
      (SELECT count(*)::int FROM "email_replies" WHERE "status" = 'SENT' AND NOT "automatic" AND "sentAt" >= ${since}) AS reviewed,
      (SELECT count(*)::int FROM real WHERE "escalatedReason" IS NOT NULL) AS escalated,
      (SELECT count(*)::int FROM real WHERE answered IS NULL AND "status" IN ('OPEN', 'PENDING')) AS unanswered,
      (SELECT (avg(EXTRACT(EPOCH FROM (answered - "createdAt"))) / 3600)::float8 FROM real) AS response,
      (SELECT (avg(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt"))) / 3600)::float8 FROM real WHERE "resolvedAt" IS NOT NULL) AS resolution,
      (SELECT count(*)::int FROM c WHERE "aiCategory" IS NOT NULL AND "reviewedCategory" IS NOT NULL) AS checked,
      (SELECT count(*)::int FROM c WHERE "aiCategory" = "reviewedCategory") AS correct,
      (SELECT count(*)::int FROM "email_replies" WHERE "status" = 'FAILED' AND "createdAt" >= ${since}) AS failed,
      (SELECT count(*)::int FROM c WHERE "isSpam") AS spam`;
  const topics = await db.emailCase.groupBy({ by: ["category"], where: { isSpam: false, ticket: { createdAt: { gte: since } }, emails: { some: { OR: [{ noReplyReason: null }, { noReplyReason: { in: ["DUPLICATE", "FLOOD"] } }] } } }, _count: { _all: true }, orderBy: { _count: { category: "desc" } }, take: 8 });
  return { ...row!, days, topics: topics.map((t) => ({ label: isEmailCategory(t.category) ? EMAIL_CATEGORIES[t.category].label : t.category, count: t._count._all })) };
}
