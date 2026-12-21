import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, invalid, notFound } from "@/server/errors";
import { audit } from "./audit";

/**
 * Customer Classification / Label System
 *
 * Labels (VIP, Wholesale, Restricted, â€¦) are admin-managed markers placed on
 * user accounts. They are intentionally separate from:
 *   - auth roles (shopper, admin, â€¦)       â€” control what a user CAN DO
 *   - verification status (emailVerifiedAt) â€” set by the auth flow
 *   - trust level (TrustLevel)              â€” computed by the reputation engine
 *
 * Only staff with user.manage permission can assign or remove labels.
 * Every change is audited with who changed it and when.
 */

// ------------------------------------------------------------------ validation

const labelInput = z.object({
  name: z.string().trim().min(2).max(40),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase letters, numbers and hyphens only."),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a valid hex colour.").optional().nullable(),
  description: z.string().trim().max(200).optional().nullable(),
});

// ------------------------------------------------------------------ label definitions (admin CRUD)

export async function listLabels(includeInactive = false) {
  return db.customerLabel.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: { name: "asc" },
    select: {
      id: true, slug: true, name: true, color: true, description: true, isActive: true,
      _count: { select: { assignments: { where: { removedAt: null } } } },
    },
  });
}

export async function createLabel(actor: Actor, input: z.infer<typeof labelInput>) {
  requirePermission(actor, "user.manage");
  const data = labelInput.parse(input);
  const existing = await db.customerLabel.findUnique({ where: { slug: data.slug }, select: { id: true } });
  if (existing) throw conflict("A label with this slug already exists.");
  const label = await db.customerLabel.create({ data });
  await audit(db, { actorId: actor.userId, action: "label.create", entityType: "customer_label", entityId: label.id, after: data });
  return label;
}

export async function updateLabel(actor: Actor, labelId: string, input: Partial<z.infer<typeof labelInput>> & { isActive?: boolean }) {
  requirePermission(actor, "user.manage");
  const label = await db.customerLabel.findUnique({ where: { id: labelId } });
  if (!label) throw notFound("Label");
  if (input.slug && input.slug !== label.slug) {
    const dup = await db.customerLabel.findUnique({ where: { slug: input.slug }, select: { id: true } });
    if (dup) throw conflict("A label with this slug already exists.");
  }
  const updated = await db.customerLabel.update({ where: { id: labelId }, data: input });
  await audit(db, { actorId: actor.userId, action: "label.update", entityType: "customer_label", entityId: labelId, before: label, after: input });
  return updated;
}

// ------------------------------------------------------------------ assignment

/** Current active labels for a user. */
export async function getUserLabels(userId: string) {
  return db.customerLabelAssignment.findMany({
    where: { userId, removedAt: null },
    orderBy: { assignedAt: "desc" },
    select: {
      assignedAt: true, note: true,
      label: { select: { id: true, slug: true, name: true, color: true } },
    },
  });
}

export async function assignLabel(actor: Actor, userId: string, labelId: string, note?: string) {
  requirePermission(actor, "user.manage");
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw notFound("User");
  const label = await db.customerLabel.findUnique({ where: { id: labelId, isActive: true }, select: { id: true, name: true } });
  if (!label) throw notFound("Label");

  // Upsert: if previously removed, re-assign without creating a duplicate row.
  await db.customerLabelAssignment.upsert({
    where: { userId_labelId: { userId, labelId } },
    create: { userId, labelId, assignedById: actor.userId, note: note ?? null },
    update: { assignedAt: new Date(), assignedById: actor.userId, removedAt: null, removedById: null, note: note ?? null },
  });
  await audit(db, {
    actorId: actor.userId, action: "label.assign", entityType: "user", entityId: userId,
    after: { labelId, labelName: label.name, note },
  });
}

export async function removeLabel(actor: Actor, userId: string, labelId: string) {
  requirePermission(actor, "user.manage");
  const asgn = await db.customerLabelAssignment.findUnique({
    where: { userId_labelId: { userId, labelId } },
    select: { removedAt: true },
  });
  if (!asgn || asgn.removedAt) throw invalid("This label is not assigned to the user.");
  await db.customerLabelAssignment.update({
    where: { userId_labelId: { userId, labelId } },
    data: { removedAt: new Date(), removedById: actor.userId },
  });
  await audit(db, { actorId: actor.userId, action: "label.remove", entityType: "user", entityId: userId, after: { labelId } });
}

// ------------------------------------------------------------------ list users by label (admin)

export async function getUsersByLabel(actor: Actor, labelSlug: string, page = 1, perPage = 50) {
  requirePermission(actor, "user.manage");
  const label = await db.customerLabel.findUnique({ where: { slug: labelSlug }, select: { id: true, name: true, slug: true } });
  if (!label) throw notFound("Label");
  const skip = (page - 1) * perPage;
  const [total, rows] = await Promise.all([
    db.customerLabelAssignment.count({ where: { labelId: label.id, removedAt: null } }),
    db.customerLabelAssignment.findMany({
      where: { labelId: label.id, removedAt: null },
      orderBy: { assignedAt: "desc" },
      skip, take: perPage,
      select: {
        assignedAt: true, note: true,
        user: { select: { id: true, name: true, email: true, status: true, createdAt: true } },
      },
    }),
  ]);
  return { label, users: rows.map((r) => ({ ...r.user, assignedAt: r.assignedAt, note: r.note })), total, page, perPage };
}