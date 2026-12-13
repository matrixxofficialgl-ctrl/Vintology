import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, invalid, notFound } from "@/server/errors";
import { slugify } from "@/lib/slug";
import { search } from "@/server/search";
import { audit } from "./audit";

/**
 * Brand administration (permission `category.manage`).
 * Brands in use are never deleted: deactivate them (hidden from new listings and
 * filters, existing listings keep their brand) or merge duplicates.
 */

const brandInput = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters.").max(60),
  slug: z.string().trim().max(70).optional().nullable(),
  isActive: z.boolean().default(true),
});

export async function adminBrands(actor: Actor, q?: string) {
  requirePermission(actor, "category.manage");
  return db.brand.findMany({
    where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { slug: { contains: q.toLowerCase() } }] } : undefined,
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    take: 500,
    select: { id: true, name: true, slug: true, isActive: true, createdAt: true, _count: { select: { listings: { where: { deletedAt: null } } } } },
  });
}

export async function saveBrand(actor: Actor, id: string | null, input: unknown) {
  requirePermission(actor, "category.manage");
  const d = brandInput.parse(input);
  const slug = slugify(d.slug || d.name);
  if (!slug) throw invalid("Use letters or numbers in the name.", { name: ["Use letters or numbers."] });
  return db.$transaction(async (tx) => {
    const clash = await tx.brand.findFirst({ where: { OR: [{ slug }, { name: { equals: d.name, mode: "insensitive" } }], ...(id ? { NOT: { id } } : {}) } });
    if (clash) throw conflict(clash.slug === slug ? `The URL name “${slug}” is already used by ${clash.name}.` : `${clash.name} already exists.`);
    if (!id) {
      const b = await tx.brand.create({ data: { name: d.name, slug, isActive: d.isActive } });
      await audit(tx, { actorId: actor.userId, action: "brand.create", entityType: "brand", entityId: b.id, after: { name: d.name, slug, isActive: d.isActive } });
      return b;
    }
    const before = await tx.brand.findUnique({ where: { id } });
    if (!before) throw notFound("Brand");
    const b = await tx.brand.update({ where: { id }, data: { name: d.name, slug, isActive: d.isActive } });
    await audit(tx, { actorId: actor.userId, action: "brand.update", entityType: "brand", entityId: id, before: { name: before.name, slug: before.slug, isActive: before.isActive }, after: { name: d.name, slug, isActive: d.isActive } });
    return b;
  });
}

export async function setBrandActive(actor: Actor, id: string, isActive: boolean) {
  requirePermission(actor, "category.manage");
  await db.$transaction(async (tx) => {
    const b = await tx.brand.findUnique({ where: { id } });
    if (!b) throw notFound("Brand");
    await tx.brand.update({ where: { id }, data: { isActive } });
    await audit(tx, { actorId: actor.userId, action: isActive ? "brand.activate" : "brand.deactivate", entityType: "brand", entityId: id, before: { isActive: b.isActive }, after: { isActive } });
  });
}

/** Deletes a brand that no listing (including removed ones) refers to. */
export async function deleteBrand(actor: Actor, id: string) {
  requirePermission(actor, "category.manage");
  await db.$transaction(async (tx) => {
    const b = await tx.brand.findUnique({ where: { id }, include: { _count: { select: { listings: true } } } });
    if (!b) throw notFound("Brand");
    if (b._count.listings > 0) throw conflict("Listings use this brand. Deactivate it or merge it into another brand instead.");
    await tx.brand.delete({ where: { id } });
    await audit(tx, { actorId: actor.userId, action: "brand.delete", entityType: "brand", entityId: id, before: { name: b.name, slug: b.slug } });
  });
}

/** Moves every listing from one brand to another, then removes the duplicate. */
export async function mergeBrands(actor: Actor, fromId: string, intoId: string) {
  requirePermission(actor, "category.manage");
  if (fromId === intoId) throw invalid("Choose two different brands.");
  const moved = await db.$transaction(async (tx) => {
    const [from, into] = await Promise.all([tx.brand.findUnique({ where: { id: fromId } }), tx.brand.findUnique({ where: { id: intoId } })]);
    if (!from || !into) throw notFound("Brand");
    const ids = (await tx.listing.findMany({ where: { brandId: fromId }, select: { id: true } })).map((l) => l.id);
    await tx.listing.updateMany({ where: { brandId: fromId }, data: { brandId: intoId } });
    await tx.brand.delete({ where: { id: fromId } });
    await audit(tx, { actorId: actor.userId, action: "brand.merge", entityType: "brand", entityId: intoId, before: { merged: { id: from.id, name: from.name, slug: from.slug } }, after: { into: into.name, listings: ids.length } });
    return ids;
  });
  for (const id of moved) await search.indexListing(id); // keep the brand facet in step
  return moved.length;
}

/** Listing writes: the brand must exist and be active (an existing, now inactive brand may be kept). */
export async function assertListingBrand(brandId: string | null | undefined, currentBrandId?: string | null) {
  if (!brandId || brandId === currentBrandId) return;
  const b = await db.brand.findUnique({ where: { id: brandId }, select: { isActive: true } });
  if (!b || !b.isActive) throw invalid("Choose a brand from the list.", { brandId: ["Choose a brand from the list."] });
}
