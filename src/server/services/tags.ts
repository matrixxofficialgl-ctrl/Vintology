import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, invalid, notFound } from "@/server/errors";
import { audit } from "./audit";

/**
 * Product Tag System
 *
 * Tags are admin-managed labels (New Arrival, Sale, Best Seller, …) that can
 * be attached to any number of listings. They are entirely separate from
 * categories, attributes and vendor-managed fields.
 *
 * Security model:
 *  - Reading tags and tag-filtered listings: public (no auth required).
 *  - Creating / editing / deleting tags:  requires category.manage permission.
 *  - Assigning / removing tags on a listing: requires listing.moderate permission.
 */

// ------------------------------------------------------------------ validation

const tagInput = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters.").max(40),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase letters, numbers and hyphens only."),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a valid hex colour.").optional().nullable(),
  description: z.string().trim().max(200).optional().nullable(),
  sortOrder: z.number().int().default(0),
});

// ------------------------------------------------------------------ read

/** All active tags ordered for display (admin and public). */
export async function listTags(includeInactive = false) {
  return db.tag.findMany({
    where: includeInactive ? undefined : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      slug: true,
      name: true,
      color: true,
      description: true,
      sortOrder: true,
      isActive: true,
      _count: { select: { listings: true } },
    },
  });
}

/** Tags assigned to a specific listing. */
export async function getListingTags(listingId: string) {
  return db.listingTag.findMany({
    where: { listingId },
    orderBy: { tag: { sortOrder: "asc" } },
    select: { tag: { select: { id: true, slug: true, name: true, color: true } } },
  });
}

// ------------------------------------------------------------------ create / update / delete

export async function createTag(actor: Actor, input: z.infer<typeof tagInput>) {
  requirePermission(actor, "category.manage");
  const data = tagInput.parse(input);
  const existing = await db.tag.findUnique({ where: { slug: data.slug }, select: { id: true } });
  if (existing) throw conflict("A tag with this slug already exists.");
  const tag = await db.tag.create({
    data: { ...data, createdById: actor.userId },
  });
  await audit(db, { actorId: actor.userId, action: "tag.create", entityType: "tag", entityId: tag.id, after: data });
  return tag;
}

export async function updateTag(actor: Actor, tagId: string, input: Partial<z.infer<typeof tagInput>> & { isActive?: boolean }) {
  requirePermission(actor, "category.manage");
  const tag = await db.tag.findUnique({ where: { id: tagId } });
  if (!tag) throw notFound("Tag");
  if (input.slug && input.slug !== tag.slug) {
    const conflict2 = await db.tag.findUnique({ where: { slug: input.slug }, select: { id: true } });
    if (conflict2) throw conflict("A tag with this slug already exists.");
  }
  const updated = await db.tag.update({ where: { id: tagId }, data: input });
  await audit(db, { actorId: actor.userId, action: "tag.update", entityType: "tag", entityId: tagId, before: tag, after: input });
  return updated;
}

/**
 * Delete a tag. The join table uses CASCADE, so all ListingTag rows are removed
 * automatically. Throws if any listing is currently tagged — force must be set.
 */
export async function deleteTag(actor: Actor, tagId: string, force = false) {
  requirePermission(actor, "category.manage");
  const tag = await db.tag.findUnique({ where: { id: tagId }, include: { _count: { select: { listings: true } } } });
  if (!tag) throw notFound("Tag");
  if (!force && tag._count.listings > 0) {
    throw invalid(`This tag is used by ${tag._count.listings} listing(s). Pass force=true to remove it and all assignments.`);
  }
  await db.tag.delete({ where: { id: tagId } });
  await audit(db, { actorId: actor.userId, action: "tag.delete", entityType: "tag", entityId: tagId, before: tag });
}

// ------------------------------------------------------------------ assignment

/** Assign one or more tags to a listing. Existing assignments are preserved (upsert). */
export async function assignTags(actor: Actor, listingId: string, tagIds: string[]) {
  requirePermission(actor, "listing.moderate");
  if (tagIds.length === 0) throw invalid("Provide at least one tag.");
  const listing = await db.listing.findUnique({ where: { id: listingId }, select: { id: true } });
  if (!listing) throw notFound("Listing");
  // Verify all tagIds exist
  const tags = await db.tag.findMany({ where: { id: { in: tagIds }, isActive: true }, select: { id: true } });
  if (tags.length !== tagIds.length) throw invalid("One or more tag IDs are invalid or inactive.");
  await db.listingTag.createMany({
    data: tagIds.map((tagId) => ({ listingId, tagId, assignedById: actor.userId })),
    skipDuplicates: true,
  });
  await audit(db, { actorId: actor.userId, action: "tag.assign", entityType: "listing", entityId: listingId, after: { tagIds } });
}

/** Remove specific tags from a listing. */
export async function removeTags(actor: Actor, listingId: string, tagIds: string[]) {
  requirePermission(actor, "listing.moderate");
  if (tagIds.length === 0) throw invalid("Provide at least one tag.");
  await db.listingTag.deleteMany({ where: { listingId, tagId: { in: tagIds } } });
  await audit(db, { actorId: actor.userId, action: "tag.remove", entityType: "listing", entityId: listingId, after: { tagIds } });
}

/** Replace all tags on a listing atomically. */
export async function setListingTags(actor: Actor, listingId: string, tagIds: string[]) {
  requirePermission(actor, "listing.moderate");
  const listing = await db.listing.findUnique({ where: { id: listingId }, select: { id: true } });
  if (!listing) throw notFound("Listing");
  if (tagIds.length > 0) {
    const tags = await db.tag.findMany({ where: { id: { in: tagIds }, isActive: true }, select: { id: true } });
    if (tags.length !== tagIds.length) throw invalid("One or more tag IDs are invalid or inactive.");
  }
  await db.$transaction(async (tx) => {
    await tx.listingTag.deleteMany({ where: { listingId } });
    if (tagIds.length > 0) {
      await tx.listingTag.createMany({ data: tagIds.map((tagId) => ({ listingId, tagId, assignedById: actor.userId })) });
    }
    await audit(tx, { actorId: actor.userId, action: "tag.set", entityType: "listing", entityId: listingId, after: { tagIds } });
  });
}

// ------------------------------------------------------------------ search / filter

/**
 * Listings filtered by tag slug (public, paginated).
 * Returns the tag metadata + a page of listings.
 */
export async function getListingsByTag(slug: string, page = 1, perPage = 24) {
  const tag = await db.tag.findUnique({
    where: { slug, isActive: true },
    select: { id: true, name: true, slug: true, color: true, description: true },
  });
  if (!tag) throw notFound("Tag");
  const skip = (page - 1) * perPage;
  const [total, listings] = await Promise.all([
    db.listingTag.count({ where: { tagId: tag.id, listing: { status: "ACTIVE", deletedAt: null } } }),
    db.listingTag.findMany({
      where: { tagId: tag.id, listing: { status: "ACTIVE", deletedAt: null } },
      orderBy: { assignedAt: "desc" },
      skip,
      take: perPage,
      select: {
        listing: {
          select: {
            id: true, slug: true, title: true, price: true, salePrice: true, currency: true,
            images: { take: 1, orderBy: { sortOrder: "asc" }, select: { url: true, alt: true } },
            vendor: { select: { store: { select: { name: true, slug: true } } } },
          },
        },
      },
    }),
  ]);
  return { tag, listings: listings.map((l) => l.listing), total, page, perPage, pages: Math.ceil(total / perPage) };
}