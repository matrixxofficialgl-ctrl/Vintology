import "server-only";
import PostalMime, { type Address } from "postal-mime";
import { db, type Tx } from "@/server/db";
import { sha256 } from "@/server/auth/crypto";
import { EMAIL_SOURCE } from "@/domain/support";
import { baseSubject, newText, noReplyReason, riskyFile, senderVerified, type NoReplyReason } from "@/domain/email-support";
import { SUPPORT_EMAIL } from "@/domain/email-knowledge";

/**
 * Receiving side of the support mailbox. cf/worker.mjs hands every email for
 * support@vintology.shop to /api/internal/email, which calls receiveEmail.
 * Nothing is answered here: the per-minute job does that (./email-support.ts).
 */

const DAY = 86_400_000;
const MAX_BODY = 20_000;
const PER_SENDER_HOUR = 10; // more than this in an hour: stored, but the AI stops reading them
const PER_SENDER_DAY = 50; // more than this in a day: not stored at all
const PER_DAY = 1_000; // the whole mailbox; protects the database from a mail bomb

export type StoredAttachment = { name: string; type: string; size: number; risky: boolean };

/** Postgres text can't hold NUL, and other control characters only cause trouble. */
const clean = (s: string | undefined | null, max: number) => (s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max);
const oneLine = (s: string | undefined | null, max: number) => clean(s?.replace(/\s+/g, " "), max);
const EMAIL = /^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[^\s@<>",;:()[\]\\]{2,}$/;
const address = (a: Address | undefined) => {
  const v = (a?.address ?? "").trim().toLowerCase();
  return v.length <= 254 && EMAIL.test(v) ? v : null;
};
/** Message IDs come from strangers and go back out in headers, so only plain ones are kept. */
export const messageIds = (value: string | undefined | null) => (value?.match(/<[!-;=?-~]{3,250}>/g) ?? []).slice(-20);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function htmlToText(html: string) {
  return html
    .slice(0, 300_000)
    .replace(/<(style|script|head|title)\b[\s\S]*?(<\/\1\s*>|$)/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6]|\/blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[\da-f]{1,6}|[a-z]{2,6});/gi, (all, e: string) => {
      if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
      const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type Received = { stored: true; ticketId: string; repeated: boolean } | { stored: false; reason: string };

/** Safe to call twice with the same email: it is stored once. */
export async function receiveEmail(raw: Uint8Array | string, envelope: { from: string; to: string; truncated: boolean }, now = new Date()): Promise<Received> {
  if (envelope.to.trim().toLowerCase() !== SUPPORT_EMAIL) return { stored: false, reason: "Not the support mailbox" };
  const mail = await PostalMime.parse(raw);
  const from = address(mail.from) ?? address({ name: "", address: envelope.from.replace(/[<>\s]/g, "") }) ?? "unknown-sender@invalid.invalid";
  const fullBody = clean(mail.text?.trim() ? mail.text : htmlToText(mail.html ?? ""), Number.MAX_SAFE_INTEGER);
  const body = fullBody.slice(0, MAX_BODY) || "(This email has no text.)";
  const subject = oneLine(mail.subject, 200) || "(no subject)";
  const messageId = messageIds(mail.messageId)[0] ?? null;
  const bodyHash = sha256(newText(body).replace(/\s+/g, " ").toLowerCase());
  const replyTo = mail.replyTo?.map(address) ?? [];
  // A verified sender who wants the answer somewhere else is not treated as verified.
  const verified = senderVerified(mail.headers) && address(mail.from) === from && replyTo.every((a) => a === from);
  const attachments: StoredAttachment[] = mail.attachments.slice(0, 20).map((a) => {
    const name = oneLine(a.filename, 120) || "unnamed file";
    return { name, type: oneLine(a.mimeType, 80), size: typeof a.content === "string" ? a.content.length : a.content.byteLength, risky: riskyFile(name) };
  });
  const dedupeKey = sha256([SUPPORT_EMAIL, messageId ?? "", from, subject, bodyHash, messageId ? "" : oneLine(mail.date, 80)].join("\n"));

  return db.$transaction(async (tx) => {
    // One at a time per sender, so two emails in the same second can't open two cases.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`support-email:${from}`}, 0))`;
    const known = await tx.emailIncoming.findUnique({ where: { dedupeKey }, select: { ticketId: true } });
    if (known) return { stored: true, ticketId: known.ticketId, repeated: true };

    const since = new Date(now.getTime() - DAY);
    const [recent, today] = await Promise.all([
      tx.emailIncoming.findMany({ where: { fromEmail: from, receivedAt: { gt: since } }, select: { ticketId: true, bodyHash: true, receivedAt: true }, orderBy: { receivedAt: "desc" }, take: PER_SENDER_DAY }),
      tx.emailIncoming.count({ where: { receivedAt: { gt: since } } }),
    ]);
    if (recent.length >= PER_SENDER_DAY) return { stored: false, reason: "Too many emails from this sender today" };
    if (today >= PER_DAY) return { stored: false, reason: "The mailbox reached its daily limit" };

    const twin = recent.find((r) => r.bodyHash === bodyHash);
    const skip: NoReplyReason | null =
      noReplyReason({ envelopeFrom: envelope.from, from, headers: mail.headers }) ??
      (twin ? "DUPLICATE" : recent.filter((r) => r.receivedAt.getTime() > now.getTime() - DAY / 24).length >= PER_SENDER_HOUR ? "FLOOD" : null);

    const existing = (await openCase(tx, from, subject, [...messageIds(mail.inReplyTo), ...messageIds(mail.references)], now)) ?? (twin ? await caseById(tx, twin.ticketId) : null);
    const machine = skip !== null && skip !== "DUPLICATE" && skip !== "FLOOD"; // nobody is waiting for an answer
    const name = oneLine(mail.from?.name, 120) || from.split("@")[0]!;
    let ticketId: string;
    if (existing) {
      ticketId = existing.id;
      if (!machine) await tx.supportTicket.update({ where: { id: ticketId }, data: { status: "OPEN", resolvedAt: null, waitingSince: existing.waitingSince ?? now } });
    } else {
      const customer = verified ? await tx.user.findFirst({ where: { email: from, emailVerifiedAt: { not: null }, deletedAt: null }, select: { id: true } }) : null;
      const ticket = await tx.supportTicket.create({
        data: {
          source: EMAIL_SOURCE, externalRef: `EM-${dedupeKey.slice(0, 12).toUpperCase()}`, contactName: name, contactEmail: from, subject, category: "Email", createdAt: now,
          ...(machine ? { status: "RESOLVED" as const, resolvedAt: now, priority: "LOW" } : { waitingSince: now }),
          emailCase: { create: { mailbox: SUPPORT_EMAIL, customerId: customer?.id ?? null } },
        },
      });
      ticketId = ticket.id;
    }
    await tx.emailIncoming.create({
      data: {
        ticketId, dedupeKey, messageId, fromEmail: from, fromName: name, subject, body, bodyHash, verified, attachments,
        truncated: envelope.truncated || fullBody.length > MAX_BODY,
        noReplyReason: skip, status: skip ? "SKIPPED" : "NEW", receivedAt: now, nextAttemptAt: now,
      },
    });
    return { stored: true, ticketId, repeated: false };
  });
}

const caseFields = { id: true, status: true, waitingSince: true } as const;
async function caseById(tx: Tx, id: string) {
  const t = await tx.supportTicket.findUnique({ where: { id }, select: caseFields });
  return t && t.status !== "CLOSED" ? t : null;
}

/**
 * The conversation this email continues. A stranger can put any message ID in a
 * header, so the sender's address must match as well.
 */
async function openCase(tx: Tx, from: string, subject: string, ids: string[], now: Date) {
  const mine = { source: EMAIL_SOURCE, contactEmail: from, status: { not: "CLOSED" as const } };
  if (ids.length) {
    const t = await tx.supportTicket.findFirst({
      where: { ...mine, emailCase: { OR: [{ emails: { some: { messageId: { in: ids } } } }, { replies: { some: { providerId: { in: ids } } } }] } },
      orderBy: { updatedAt: "desc" },
      select: caseFields,
    });
    if (t) return t;
  }
  const base = baseSubject(subject);
  if (!base || base === "(no subject)") return null;
  const recent = await tx.supportTicket.findMany({ where: { ...mine, updatedAt: { gt: new Date(now.getTime() - 14 * DAY) } }, orderBy: { updatedAt: "desc" }, take: 20, select: { ...caseFields, subject: true } });
  return recent.find((t) => baseSubject(t.subject) === base) ?? null;
}
