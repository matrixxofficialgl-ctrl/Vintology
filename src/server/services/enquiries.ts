import "server-only";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db } from "@/server/db";
import { sha256 } from "@/server/auth/crypto";
import { AppError, invalid } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { ENQUIRY_SOURCES, type EnquirySource } from "@/domain/support";
import { Prisma } from "@/generated/prisma/client";
import { agentIds } from "./support";
import { notifyUsers } from "./notifications";
import { audit } from "./audit";

/**
 * Enquiries from our other websites, received at /api/support/enquiries.
 * Each website has its own key (secret ENQUIRY_KEY_<SOURCE>) and can only add
 * or delete its own enquiries; nothing can be read back. See docs/ENQUIRIES.md.
 */

const MIN_KEY = 32;

export async function authenticateEnquirySource(authorization: string | null, ip: string): Promise<EnquirySource> {
  const given = /^Bearer (\S{32,200})$/i.exec(authorization ?? "")?.[1];
  if (given) {
    const hash = Buffer.from(sha256(given));
    for (const source of Object.keys(ENQUIRY_SOURCES) as EnquirySource[]) {
      const key = process.env[`ENQUIRY_KEY_${source}`]?.trim();
      if (key && key.length >= MIN_KEY && timingSafeEqual(Buffer.from(sha256(key)), hash)) {
        await rateLimit("enquiry", source);
        return source;
      }
    }
  }
  await rateLimit("enquiryAuth", ip);
  throw new AppError("UNAUTHENTICATED", "This key is missing or wrong.", 401);
}

const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{3,59}$/, "4 to 60 letters, digits, dots, dashes or underscores");
const text = (max: number) => z.string().trim().min(1).max(max);

const Enquiry = z
  .strictObject({
    reference,
    name: text(120),
    email: z.string().trim().max(254).regex(/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/, "not an email address").optional(),
    phone: z.string().trim().max(40).regex(/^[+\d\s().-]*\d[+\d\s().-]*$/, "not a phone number").optional(),
    subject: text(120),
    message: text(10_000),
  })
  .refine((e) => e.email || e.phone, "Give an email address or a phone number.");

function parse<S extends z.ZodType>(schema: S, raw: string): z.infer<S> {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw invalid("The body must be JSON.");
  }
  const r = schema.safeParse(json);
  if (!r.success) throw invalid(`Invalid input: ${r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ")}`);
  return r.data;
}

/** Safe to repeat: the same reference from the same website is stored once. */
export async function receiveEnquiry(source: EnquirySource, raw: string): Promise<{ created: boolean }> {
  const e = parse(Enquiry, raw);
  try {
    await db.$transaction(async (tx) => {
      const now = new Date();
      const ticket = await tx.supportTicket.create({
        data: {
          source, externalRef: e.reference, contactName: e.name, contactEmail: e.email || null, contactPhone: e.phone || null,
          subject: e.subject, category: "Enquiry", waitingSince: now,
          messages: { create: { body: e.message, createdAt: now } },
        },
      });
      await audit(tx, { actorId: null, action: "support.enquiry_received", entityType: "support_ticket", entityId: ticket.id, after: { source, reference: e.reference } });
      // In-app only: each website already emails its own alert. No customer details
      // here, because notifications outlive a deleted enquiry.
      await notifyUsers(tx, await agentIds(tx), { category: "SECURITY", title: `New ${ENQUIRY_SOURCES[source].label} enquiry`, body: e.reference, link: `/admin/support/${ticket.id}` });
    });
    return { created: true };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { created: false };
    throw err;
  }
}

/** Called when the enquiry is deleted on its own website. Messages and notes go with it. */
export async function deleteEnquiry(source: EnquirySource, raw: string): Promise<{ deleted: boolean }> {
  const { reference: externalRef } = parse(z.strictObject({ reference }), raw);
  return db.$transaction(async (tx) => {
    const t = await tx.supportTicket.findUnique({ where: { source_externalRef: { source, externalRef } }, select: { id: true } });
    if (!t) return { deleted: false };
    await tx.supportTicket.deleteMany({ where: { id: t.id } });
    await audit(tx, { actorId: null, action: "support.enquiry_deleted", entityType: "support_ticket", entityId: t.id, after: { source, reference: externalRef } });
    return { deleted: true };
  });
}
