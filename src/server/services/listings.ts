import "server-only";
import { db, type DbOrTx, type Tx } from "@/server/db";
import { assertVendorMember, requirePermission, type Actor } from "@/server/auth/actor";
import { AppError, conflict, forbidden, invalid, notFound } from "@/server/errors";
import { validateBargainConfig } from "@/domain/bargain";
import { screenListingText, type ScreeningCategory } from "@/domain/listing-screening";
import { fromMinor } from "@/lib/money";
import { slugify, slugSuffix } from "@/lib/slug";
import type { ListingInput } from "@/schemas/listing";
import type { ListingStatus, Prisma } from "@/generated/prisma/client";
import { search } from "@/server/search";
import { audit } from "./audit";
import { assertListingBrand } from "./brands";

/** Which seller permission a listing kind requires. */
function permissionForKind(kind: ListingInput["kind"]) {
  return kind === "SERVICE" ? "service.manage_own" : kind === "CLASSIFIED" ? "classified.post" : "listing.manage_own";
}

async function loadSellingVendor(actor: Actor, vendorId: string) {
  assertVendorMember(actor, vendorId);
  const vendor = await db.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor || vendor.deletedAt) throw notFound("Store");
  return vendor;
}

/** The vendor the actor sells through (first membership). */
export async function primaryVendorFor(actor: Actor) {
  if (actor.vendorIds.length === 0) return null;
  return db.vendor.findFirst({
    where: { id: { in: actor.vendorIds }, deletedAt: null },
    orderBy: { createdAt: "asc" },
    include: { store: true },
  });
}

/**
 * Moderation gate. New or edited listings go to PENDING_REVIEW unless the vendor
 * is VERIFIED and auto-approval is enabled. Drafts stay drafts. Suspended,
 * rejected or not-yet-approved vendors can never reach ACTIVE.
 */
interface SaveGate {
  status: ListingStatus;
  /** Screening categories hit (empty when clean or screening is off). Category only — never shown to the seller. */
  screening: ScreeningCategory[];
}

async function targetStatusOnSave(
  vendor: { status: string; verificationStatus: string },
  submit: boolean,
  input?: Pick<ListingInput, "title" | "description" | "specs">,
): Promise<SaveGate> {
  if (!submit) return { status: "DRAFT", screening: [] };
  if (vendor.status === "SUSPENDED" || vendor.status === "REJECTED")
    throw new AppError("VENDOR_SUSPENDED", "Your seller account cannot publish listings. Contact support.", 403);
  // Keyword screening (kill-switch moderation.keywordScreening, default on):
  // a hit always goes to human review, even for auto-approved vendors.
  let screening: ScreeningCategory[] = [];
  if (input) {
    const screenSetting = await db.platformSetting.findUnique({ where: { key: "moderation.keywordScreening" } });
    if (screenSetting?.value !== false) screening = screenListingText(input).categories;
  }
  if (vendor.status !== "APPROVED") return { status: "DRAFT", screening }; // application still pending — keep as draft
  if (screening.length) return { status: "PENDING_REVIEW", screening };
  const setting = await db.platformSetting.findUnique({ where: { key: "moderation.autoApproveVerified" } });
  const autoApprove = setting?.value === true;
  return { status: autoApprove && vendor.verificationStatus === "VERIFIED" ? "ACTIVE" : "PENDING_REVIEW", screening };
}

/** Record a screening hit for moderators, deduped per listing + category set. Same transaction as the save. */
async function recordScreeningFlag(tx: Tx, listingId: string, categories: ScreeningCategory[]) {
  if (!categories.length) return;
  const reason = `Keyword screening: ${[...categories].sort().join(", ")}`;
  const existing = await tx.fraudFlag.findFirst({
    where: { targetType: "LISTING", targetId: listingId, status: "OPEN", reason },
    select: { id: true },
  });
  if (!existing) {
    await tx.fraudFlag.create({ data: { targetType: "LISTING", targetId: listingId, reason, severity: "MEDIUM" } });
  }
}

function validateBusinessRules(input: ListingInput) {
  const errors: Record<string, string[]> = {};
  if (input.salePrice !== null && input.salePrice >= input.price) errors.salePrice = ["Sale price must be lower than the regular price."];
  const skus = input.variants.map((v) => v.sku.toLowerCase());
  if (new Set(skus).size !== skus.length) errors.variants = ["Each variant needs a unique SKU."];
  if (input.bargain.enabled) {
    if (input.bargain.minAcceptable === null) errors["bargain.minAcceptable"] = ["Set the minimum offer you'd accept (kept private)."];
    else {
      const problems = validateBargainConfig({
        listPrice: input.salePrice ?? input.price,
        minAcceptable: input.bargain.minAcceptable,
        autoAcceptAt: input.bargain.autoAcceptAt,
        autoRejectBelow: input.bargain.autoRejectBelow,
        offerExpiryHours: input.bargain.offerExpiryHours,
        maxRounds: input.bargain.maxRounds,
        allowCounter: input.bargain.allowCounter,
      });
      if (problems.length) errors.bargain = problems;
    }
  }
  if (Object.keys(errors).length) throw invalid("Please fix the highlighted fields.", errors);
}

async function uniqueListingSlug(tx: Tx, title: string, excludeId?: string) {
  const base = slugify(title) || "listing";
  let slug = base;
  for (;;) {
    const hit = await tx.listing.findUnique({ where: { slug }, select: { id: true } });
    if (!hit || hit.id === excludeId) return slug;
    slug = `${base}-${slugSuffix()}`;
  }
}

function listingData(input: ListingInput) {
  return {
    kind: input.kind,
    title: input.title,
    description: input.description,
    categoryId: input.categoryId,
    brandId: input.brandId || null,
    condition: input.kind === "SERVICE" ? "NEW" : input.condition,
    currency: input.currency,
    price: fromMinor(input.price),
    salePrice: input.salePrice === null ? null : fromMinor(input.salePrice),
    city: input.city || null,
    deliveryOptions: input.deliveryOptions,
    returnPolicy: input.returnPolicy || null,
    specs: input.specs as Prisma.InputJsonValue,
    bargainEnabled: input.bargain.enabled,
  } as const;
}

async function writeChildren(tx: Tx, listingId: string, input: ListingInput, actorId: string, isNew: boolean) {
  // images: replace set
  await tx.listingImage.deleteMany({ where: { listingId } });
  await tx.listingImage.createMany({ data: input.images.map((url, i) => ({ listingId, url, sortOrder: i, alt: input.title })) });
  // attributes for faceted search
  await tx.listingAttribute.deleteMany({ where: { listingId } });
  if (input.specs.length) await tx.listingAttribute.createMany({ data: input.specs.map((s) => ({ listingId, name: s.name, value: s.value })) });

  // variants: upsert by id, deactivate removed ones (keeps order history intact)
  const existing = isNew ? [] : await tx.listingVariant.findMany({ where: { listingId } });
  const keep = new Set<string>();
  for (const [i, v] of input.variants.entries()) {
    const options = { ...(v.colour ? { colour: v.colour } : {}), ...(v.size ? { size: v.size } : {}) };
    const data = { name: v.name, sku: v.sku, options, priceOverride: v.price === null ? null : fromMinor(v.price), isActive: true, isDefault: i === 0 };
    const match = existing.find((e) => e.id === v.id) ?? existing.find((e) => e.sku.toLowerCase() === v.sku.toLowerCase());
    if (match) {
      keep.add(match.id);
      const delta = v.stock - match.stock;
      await tx.listingVariant.update({ where: { id: match.id }, data: { ...data, stock: v.stock } });
      if (delta !== 0) await tx.inventoryMovement.create({ data: { variantId: match.id, delta, reason: "ADJUSTMENT", actorId } });
    } else {
      const created = await tx.listingVariant.create({ data: { ...data, listingId, stock: v.stock } });
      keep.add(created.id);
      if (v.stock) await tx.inventoryMovement.create({ data: { variantId: created.id, delta: v.stock, reason: "INITIAL", actorId } });
    }
  }
  const removed = existing.filter((e) => !keep.has(e.id)).map((e) => e.id);
  if (removed.length) await tx.listingVariant.updateMany({ where: { id: { in: removed } }, data: { isActive: false, isDefault: false } });

  // private bargaining configuration
  if (input.bargain.enabled && input.bargain.minAcceptable !== null) {
    const b = {
      minAcceptable: fromMinor(input.bargain.minAcceptable),
      autoAcceptAt: input.bargain.autoAcceptAt === null ? null : fromMinor(input.bargain.autoAcceptAt),
      autoRejectBelow: input.bargain.autoRejectBelow === null ? null : fromMinor(input.bargain.autoRejectBelow),
      offerExpiryHours: input.bargain.offerExpiryHours,
      maxRounds: input.bargain.maxRounds,
      allowCounter: input.bargain.allowCounter,
    };
    await tx.bargainSettings.upsert({ where: { listingId }, create: { listingId, ...b }, update: b });
  } else {
    await tx.bargainSettings.deleteMany({ where: { listingId } });
  }

  if (input.kind === "SERVICE" && input.service) {
    await tx.serviceDetails.upsert({ where: { listingId }, create: { listingId, ...input.service }, update: input.service });
  }
  if (input.kind === "CLASSIFIED") {
    const c = input.classified ?? { contactPreference: "CHAT" as const, showPhone: false };
    await tx.classifiedDetails.upsert({ where: { listingId }, create: { listingId, ...c }, update: c });
  }
}

export async function createListing(actor: Actor, vendorId: string, input: ListingInput) {
  requirePermission(actor, permissionForKind(input.kind));
  const vendor = await loadSellingVendor(actor, vendorId);
  if (input.kind === "SERVICE" && vendor.type !== "SERVICE") throw forbidden("Register as a service provider to list services.");
  if (input.kind === "PRODUCT" && vendor.type === "INDIVIDUAL") input = { ...input, kind: "CLASSIFIED" };
  validateBusinessRules(input);
  const category = await db.category.findFirst({ where: { id: input.categoryId, isActive: true } });
  if (!category) throw invalid("Choose a valid category.", { categoryId: ["Choose a valid category."] });
  await assertListingBrand(input.brandId);
  const { status, screening } = await targetStatusOnSave(vendor, input.submit, input);

  const listing = await db.$transaction(async (tx) => {
    const created = await tx.listing.create({
      data: { ...listingData(input), vendorId, status, slug: await uniqueListingSlug(tx, input.title), publishedAt: status === "ACTIVE" ? new Date() : null },
    });
    await writeChildren(tx, created.id, input, actor.userId, true);
    await recordScreeningFlag(tx, created.id, screening);
    return created;
  });
  await search.indexListing(listing.id);
  return listing;
}

export async function updateListing(actor: Actor, listingId: string, input: ListingInput) {
  const current = await db.listing.findUnique({ where: { id: listingId } });
  if (!current || current.deletedAt) throw notFound("Listing");
  requirePermission(actor, permissionForKind(current.kind as ListingInput["kind"]));
  const vendor = await loadSellingVendor(actor, current.vendorId); // isolation: must own it
  input = { ...input, kind: current.kind as ListingInput["kind"] }; // kind is immutable
  validateBusinessRules(input);
  await assertListingBrand(input.brandId, current.brandId);

  let status: ListingStatus = current.status;
  let screening: ScreeningCategory[] = [];
  if (["SOLD"].includes(current.status)) throw invalid("Sold listings can't be edited.");
  // Any edit re-enters the moderation gate (unless the vendor is auto-approved).
  // A moderator-suspended listing can only go back to review: never straight
  // to ACTIVE through auto-approval, and never out of suspension via a draft.
  if (current.status === "SUSPENDED") {
    if (input.submit) screening = (await targetStatusOnSave(vendor, true, input)).screening; // still refuses suspended/rejected vendors
    status = input.submit ? "PENDING_REVIEW" : "SUSPENDED";
  } else {
    ({ status, screening } = await targetStatusOnSave(vendor, input.submit, input));
  }

  const listing = await db.$transaction(async (tx) => {
    const updated = await tx.listing.update({
      where: { id: listingId },
      data: {
        ...listingData(input),
        status,
        slug: current.title === input.title ? current.slug : await uniqueListingSlug(tx, input.title, listingId),
        publishedAt: status === "ACTIVE" ? (current.publishedAt ?? new Date()) : current.publishedAt,
        moderationNote: status === "SUSPENDED" ? current.moderationNote : null,
      },
    });
    await writeChildren(tx, listingId, input, actor.userId, false);
    await recordScreeningFlag(tx, listingId, screening);
    return updated;
  });
  await search.indexListing(listing.id);
  return listing;
}

/** Seller-initiated status changes. Approval is admin-only (see moderation service). */
/** Change status only if it is still what the caller checked: a moderator may have acted in between. */
async function moveListing(tx: DbOrTx, id: string, from: ListingStatus, to: ListingStatus) {
  const r = await tx.listing.updateMany({ where: { id, status: from, deletedAt: null }, data: { status: to } });
  if (r.count !== 1) throw conflict("This listing was just updated. Refresh and try again.");
}

export async function setListingStatus(actor: Actor, listingId: string, to: "PAUSED" | "ACTIVE" | "SOLD" | "PENDING_REVIEW") {
  const l = await db.listing.findUnique({ where: { id: listingId }, include: { vendor: true } });
  if (!l || l.deletedAt) throw notFound("Listing");
  assertVendorMember(actor, l.vendorId);
  const allowed: Record<string, string[]> = {
    ACTIVE: ["PAUSED", "SOLD"],
    PAUSED: ["ACTIVE"],
    OUT_OF_STOCK: ["PAUSED"],
    DRAFT: ["PENDING_REVIEW"],
    REJECTED: ["PENDING_REVIEW"],
  };
  if (!allowed[l.status]?.includes(to)) throw invalid(`Can't change a ${l.status.toLowerCase().replace("_", " ")} listing to ${to.toLowerCase()}.`);
  if (to === "ACTIVE") {
    if (l.vendor.status !== "APPROVED") throw forbidden("Your seller account is not active.");
    if (!l.publishedAt) throw forbidden("This listing must be approved before it can go live.");
  }
  if (to === "PENDING_REVIEW" && l.vendor.status !== "APPROVED") throw forbidden("Your seller application is still under review.");
  // A draft saved without screening (or a paused listing) must not bypass it
  // on the way back to live: a hit goes to review instead of ACTIVE.
  let target = to;
  if (to === "ACTIVE" || to === "PENDING_REVIEW") {
    const specs = Array.isArray(l.specs) ? (l.specs as { name: string; value: string }[]) : [];
    const { screening } = await targetStatusOnSave(l.vendor, true, { title: l.title, description: l.description, specs });
    if (screening.length) {
      target = "PENDING_REVIEW";
      await db.$transaction(async (tx) => {
        await moveListing(tx, listingId, l.status, target);
        await recordScreeningFlag(tx, listingId, screening);
      });
      await search.removeListing(listingId);
      return db.listing.findUniqueOrThrow({ where: { id: listingId } });
    }
  }
  await moveListing(db, listingId, l.status, target);
  const updated = await db.listing.findUniqueOrThrow({ where: { id: listingId } });
  if (to === "ACTIVE") await search.indexListing(listingId);
  else await search.removeListing(listingId);
  return updated;
}

export async function deleteListing(actor: Actor, listingId: string) {
  const l = await db.listing.findUnique({ where: { id: listingId } });
  if (!l || l.deletedAt) throw notFound("Listing");
  assertVendorMember(actor, l.vendorId);
  await db.$transaction(async (tx) => {
    await tx.listing.update({ where: { id: listingId }, data: { deletedAt: new Date(), status: "PAUSED" } }); // soft delete
    await audit(tx, { actorId: actor.userId, action: "listing.delete", entityType: "listing", entityId: listingId });
  });
  await search.removeListing(listingId);
}

/** Seller's own listing for the edit form — includes private bargain settings. */
export async function getOwnListing(actor: Actor, listingId: string) {
  const l = await db.listing.findUnique({
    where: { id: listingId },
    include: { images: { orderBy: { sortOrder: "asc" } }, variants: { where: { isActive: true }, orderBy: { createdAt: "asc" } }, bargain: true, serviceDetails: true, classifiedDetails: true },
  });
  if (!l || l.deletedAt) throw notFound("Listing");
  assertVendorMember(actor, l.vendorId);
  return l;
}

export async function listVendorListings(actor: Actor, vendorId: string, opts: { status?: ListingStatus; q?: string; page?: number } = {}) {
  assertVendorMember(actor, vendorId);
  const where: Prisma.ListingWhereInput = {
    vendorId,
    deletedAt: null,
    ...(opts.status ? { status: opts.status } : {}),
    ...(opts.q ? { title: { contains: opts.q, mode: "insensitive" } } : {}),
  };
  const page = opts.page ?? 1;
  const [items, total] = await Promise.all([
    db.listing.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * 25,
      take: 25,
      include: { images: { take: 1, orderBy: { sortOrder: "asc" } }, variants: { where: { isActive: true }, select: { stock: true, lowStockAt: true } }, category: { select: { name: true } } },
    }),
    db.listing.count({ where }),
  ]);
  return { items, total };
}

export async function adjustStock(actor: Actor, variantId: string, newStock: number) {
  if (!Number.isInteger(newStock) || newStock < 0) throw invalid("Stock must be a whole number ≥ 0.");
  const v = await db.listingVariant.findUnique({ where: { id: variantId }, include: { listing: true } });
  if (!v) throw notFound("Variant");
  assertVendorMember(actor, v.listing.vendorId);
  await db.$transaction(async (tx) => {
    // lock the row: a sale landing now must not skew the recorded difference
    const [{ stock }] = await tx.$queryRaw<{ stock: number }[]>`SELECT stock FROM listing_variants WHERE id = ${variantId} FOR UPDATE`;
    await tx.listingVariant.update({ where: { id: variantId }, data: { stock: newStock } });
    await tx.inventoryMovement.create({ data: { variantId, delta: newStock - stock, reason: "ADJUSTMENT", actorId: actor.userId } });
    if (newStock > 0 && v.listing.status === "OUT_OF_STOCK") await tx.listing.update({ where: { id: v.listingId }, data: { status: "ACTIVE" } });
  });
}

