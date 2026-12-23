import "server-only";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { PUBLIC_LISTING_WHERE, publicListingSelect } from "./listing-shapes";
export { publicListingSelect, type PublicListingCard } from "./listing-shapes";


export async function getCategoryTree() {
  return db.category.findMany({
    where: { parentId: null, isActive: true },
    orderBy: { sortOrder: "asc" },
    include: {
      children: {
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        include: { children: { where: { isActive: true }, orderBy: { sortOrder: "asc" } } },
      },
    },
  });
}

export async function getCategoryBySlug(slug: string) {
  return db.category.findFirst({
    where: { slug, isActive: true },
    include: {
      parent: { include: { parent: true } },
      children: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
    },
  });
}

/** Category ancestry, child → root. Used for commission resolution and breadcrumbs. */
export async function categoryPath(categoryId: string): Promise<{ id: string; slug: string; name: string }[]> {
  const path: { id: string; slug: string; name: string }[] = [];
  let current: string | null = categoryId;
  for (let i = 0; current && i < 5; i++) {
    const c: { id: string; slug: string; name: string; parentId: string | null } | null = await db.category.findUnique({
      where: { id: current },
      select: { id: true, slug: true, name: true, parentId: true },
    });
    if (!c) break;
    path.push({ id: c.id, slug: c.slug, name: c.name });
    current = c.parentId;
  }
  return path;
}

const section = (where: Prisma.ListingWhereInput, orderBy: Prisma.ListingOrderByWithRelationInput[], take = 10) =>
  db.listing.findMany({ where: { AND: [PUBLIC_LISTING_WHERE, where] }, orderBy, take, select: publicListingSelect });

export async function getHomeData() {
  // Consolidated to 5 queries: the previous 13 parallel section queries (each with
  // relation loads) exceeded the Workers Free 50-subrequest limit per invocation,
  // throwing "Too many subrequests" and replacing the homepage with the error
  // boundary. Sections are derived in memory from two listing pools.
  const [categories, recentPool, popularPool, featuredStores, topSellers] = await Promise.all([
    db.category.findMany({ where: { parentId: null, isActive: true }, orderBy: { sortOrder: "asc" }, take: 12 }),
    section({}, [{ publishedAt: "desc" }], 60),
    section({}, [{ viewCount: "desc" }, { salesCount: "desc" }], 30),
    db.store.findMany({
      where: { vendor: { status: "APPROVED", deletedAt: null, type: { in: ["BUSINESS", "SERVICE"] } } },
      orderBy: [{ isPromoted: "desc" }, { followersCount: "desc" }],
      take: 8,
      include: { vendor: { select: { verificationStatus: true, trustLevel: true, trustBadges: true, ratingAvg: true, ratingCount: true, salesCount: true } } },
    }),
    db.vendor.findMany({
      where: { status: "APPROVED", deletedAt: null, ratingCount: { gt: 0 } },
      orderBy: [{ ratingAvg: "desc" }, { salesCount: "desc" }],
      take: 6,
      include: { store: true },
    }),
  ]);
  const byId = new Map([...recentPool, ...popularPool].map((l) => [l.id, l]));
  const pool = [...byId.values()];
  const pick = (fn: (l: (typeof pool)[number]) => boolean, take = 10) => pool.filter(fn).slice(0, take);
  return {
    categories,
    flashDeals: pick((l) => l.salePrice != null).sort((a, b) => b.salesCount - a.salesCount),
    trending: popularPool.slice(0, 10),
    recent: recentPool.filter((l) => l.kind === "CLASSIFIED" || l.kind === "PRODUCT").slice(0, 10),
    bargain: pick((l) => l.bargainEnabled),
    used: pick((l) => ["USED", "LIKE_NEW", "REFURBISHED"].includes(l.condition)),
    newest: pick((l) => l.condition === "NEW" && l.kind === "PRODUCT"),
    services: pick((l) => l.kind === "SERVICE", 8).sort((a, b) => b.ratingAvg - a.ratingAvg),
    sponsored: pick((l) => l.isSponsored, 6),
    topRated: pick((l) => l.ratingCount > 0).sort((a, b) => b.ratingAvg - a.ratingAvg || b.ratingCount - a.ratingCount),
    featuredStores,
    topSellers,
    banners: [],
  };
}

/** Full public product page model. Bargain thresholds are NOT selected. */
export async function getListingBySlug(slug: string) {
  const listing = await db.listing.findFirst({
    where: { slug, deletedAt: null, status: { in: ["ACTIVE", "OUT_OF_STOCK", "SOLD"] }, vendor: { status: "APPROVED", deletedAt: null } },
    select: {
      id: true,
      slug: true,
      kind: true,
      title: true,
      description: true,
      condition: true,
      price: true,
      salePrice: true,
      currency: true,
      status: true,
      city: true,
      deliveryOptions: true,
      returnPolicy: true,
      specs: true,
      bargainEnabled: true,
      ratingAvg: true,
      ratingCount: true,
      salesCount: true,
      publishedAt: true,
      updatedAt: true,
      categoryId: true,
      brand: { select: { name: true, slug: true } },
      images: { orderBy: { sortOrder: "asc" }, select: { id: true, url: true, alt: true } },
      variants: { where: { isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, options: true, priceOverride: true, stock: true, isDefault: true } },
      bargain: { select: { allowCounter: true, offerExpiryHours: true } }, // public-safe fields only
      serviceDetails: true,
      classifiedDetails: { select: { contactPreference: true } },
      vendor: {
        select: {
          id: true,
          type: true,
          verificationStatus: true, trustLevel: true, trustBadges: true,
          ratingAvg: true,
          ratingCount: true,
          salesCount: true,
          createdAt: true,
          ownerId: true,
          store: { select: { slug: true, name: true, logoUrl: true, city: true, followersCount: true } },
        },
      },
    },
  });
  if (!listing) return null;
  const [path, reviews, related] = await Promise.all([
    categoryPath(listing.categoryId),
    db.review.findMany({
      where: { listingId: listing.id, status: "PUBLISHED", target: { in: ["PRODUCT", "SERVICE"] } },
      orderBy: [{ helpfulCount: "desc" }, { createdAt: "desc" }],
      take: 10,
      select: { id: true, rating: true, title: true, body: true, createdAt: true, sellerResponse: true, helpfulCount: true, author: { select: { name: true } } },
    }),
    db.listing.findMany({
      where: { AND: [PUBLIC_LISTING_WHERE, { categoryId: listing.categoryId, id: { not: listing.id } }] },
      take: 8,
      orderBy: { salesCount: "desc" },
      select: publicListingSelect,
    }),
  ]);
  return { listing, path: path.reverse(), reviews, related };
}

export type ListingDetail = NonNullable<Awaited<ReturnType<typeof getListingBySlug>>>;

export async function recordView(listingId: string, userId: string | null) {
  await db.listing.update({ where: { id: listingId }, data: { viewCount: { increment: 1 } } }).catch(() => {});
  if (userId) {
    await db.recentlyViewed
      .upsert({ where: { userId_listingId: { userId, listingId } }, create: { userId, listingId }, update: { viewedAt: new Date() } })
      .catch(() => {});
  }
}

export async function getRecentlyViewed(userId: string, take = 10) {
  const rows = await db.recentlyViewed.findMany({
    where: { userId, listing: PUBLIC_LISTING_WHERE },
    orderBy: { viewedAt: "desc" },
    take,
    select: { listing: { select: publicListingSelect } },
  });
  return rows.map((r) => r.listing);
}

export async function listStores(page = 1, q?: string) {
  const where: Prisma.StoreWhereInput = {
    vendor: { status: "APPROVED", deletedAt: null, type: { in: ["BUSINESS", "SERVICE"] } },
    ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
  };
  const [stores, total] = await Promise.all([
    db.store.findMany({
      where,
      orderBy: [{ isPromoted: "desc" }, { followersCount: "desc" }, { name: "asc" }],
      skip: (page - 1) * 24,
      take: 24,
      include: { vendor: { select: { verificationStatus: true, trustLevel: true, trustBadges: true, ratingAvg: true, ratingCount: true, salesCount: true, type: true } } },
    }),
    db.store.count({ where }),
  ]);
  return { stores, total };
}

export async function getStoreBySlug(slug: string) {
  const store = await db.store.findFirst({
    where: { slug, vendor: { status: "APPROVED", deletedAt: null } },
    include: {
      vendor: {
        select: {
          id: true,
          type: true,
          verificationStatus: true, trustLevel: true, trustBadges: true,
          ratingAvg: true,
          ratingCount: true,
          salesCount: true,
          createdAt: true,
          ownerId: true,
          settings: { select: { returnPolicy: true, shippingPolicy: true, handlingDays: true } },
        },
      },
    },
  });
  if (!store) return null;
  const [reviews, categories] = await Promise.all([
    db.review.findMany({
      where: { vendorId: store.vendorId, status: "PUBLISHED" },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: { id: true, rating: true, body: true, createdAt: true, target: true, author: { select: { name: true } }, sellerResponse: true },
    }),
    db.category.findMany({
      where: { listings: { some: { vendorId: store.vendorId, status: "ACTIVE", deletedAt: null } } },
      select: { slug: true, name: true },
      take: 12,
    }),
  ]);
  return { store, reviews, categories };
}

export async function listBrands() {
  return db.brand.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
}

export async function allCategoriesFlat() {
  return db.category.findMany({ where: { isActive: true }, orderBy: [{ depth: "asc" }, { sortOrder: "asc" }], select: { id: true, name: true, parentId: true, depth: true, slug: true } });
}

// ------------------------------------------------------------------ tag-filtered catalog

/**
 * Paginated listings filtered by one or more tag slugs (AND logic by default).
 * Used by the /tag/[slug] page and admin tag stats.
 */
export async function listingsByTags(
  tagSlugs: string[],
  opts: { page?: number; perPage?: number; logic?: "AND" | "OR" } = {},
) {
  const { page = 1, perPage = 24, logic = "OR" } = opts;
  if (tagSlugs.length === 0) return { listings: [], total: 0, page, perPage, pages: 0 };

  const tags = await db.tag.findMany({ where: { slug: { in: tagSlugs }, isActive: true }, select: { id: true, name: true, slug: true, color: true } });
  if (tags.length === 0) return { listings: [], total: 0, page, perPage, pages: 0 };

  const tagIds = tags.map((t) => t.id);

  // Build filter: OR = any tag matches, AND = all tags match
  const tagFilter =
    logic === "AND"
      ? tagIds.map((id) => ({ tags: { some: { tagId: id } } }))
      : [{ tags: { some: { tagId: { in: tagIds } } } }];

  const where: import("@/generated/prisma/client").Prisma.ListingWhereInput = {
    AND: [PUBLIC_LISTING_WHERE, { AND: tagFilter }],
  };

  const [total, listings] = await Promise.all([
    db.listing.count({ where }),
    db.listing.findMany({
      where,
      orderBy: [{ publishedAt: "desc" }],
      skip: (page - 1) * perPage,
      take: perPage,
      select: publicListingSelect,
    }),
  ]);

  return { tags, listings, total, page, perPage, pages: Math.ceil(total / perPage) };
}

/**
 * Include tags in a listing detail fetch (used by getListingBySlug to surface badge data).
 */
export async function getListingTags(listingId: string) {
  return db.listingTag.findMany({
    where: { listingId },
    orderBy: { tag: { sortOrder: "asc" } },
    select: { tag: { select: { id: true, slug: true, name: true, color: true } } },
  });
}
