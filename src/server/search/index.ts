import "server-only";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import type { SearchQuery } from "@/schemas/listing";
import { PUBLIC_LISTING_WHERE, publicListingSelect, type PublicListingCard } from "@/server/services/listing-shapes";
export { PUBLIC_LISTING_WHERE };

export interface SearchResult {
  items: PublicListingCard[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Search abstraction. The default implementation queries PostgreSQL; a
 * Meilisearch/Elasticsearch/Algolia provider can implement the same interface
 * and be selected with SEARCH_PROVIDER without touching callers. `indexListing`
 * and `removeListing` are called by the listing service on every change.
 */
export interface SearchProvider {
  search(q: SearchQuery, pageSize?: number): Promise<SearchResult>;
  indexListing(listingId: string): Promise<void>;
  removeListing(listingId: string): Promise<void>;
}


async function categoryAndDescendants(slug: string): Promise<string[]> {
  const root = await db.category.findUnique({ where: { slug }, select: { id: true } });
  if (!root) return ["__none__"];
  const ids = [root.id];
  let frontier = [root.id];
  for (let depth = 0; depth < 3 && frontier.length; depth++) {
    const kids = await db.category.findMany({ where: { parentId: { in: frontier }, isActive: true }, select: { id: true } });
    frontier = kids.map((k) => k.id);
    ids.push(...frontier);
  }
  return ids;
}

class PostgresSearchProvider implements SearchProvider {
  async search(q: SearchQuery, pageSize = 24): Promise<SearchResult> {
    const and: Prisma.ListingWhereInput[] = [PUBLIC_LISTING_WHERE];
    if (q.q) {
      const terms = q.q.split(/\s+/).filter(Boolean).slice(0, 6);
      for (const t of terms) {
        and.push({
          OR: [
            { title: { contains: t, mode: "insensitive" } },
            { description: { contains: t, mode: "insensitive" } },
            { brand: { name: { contains: t, mode: "insensitive" } } },
            { category: { name: { contains: t, mode: "insensitive" } } },
          ],
        });
      }
    }
    if (q.category) and.push({ categoryId: { in: await categoryAndDescendants(q.category) } });
    if (q.kind) and.push({ kind: q.kind });
    if (q.brand) and.push({ brand: { slug: q.brand } });
    if (q.condition) and.push({ condition: q.condition });
    if (q.city) and.push({ city: { equals: q.city, mode: "insensitive" } });
    if (q.min !== undefined) and.push({ price: { gte: q.min } });
    if (q.max !== undefined) and.push({ price: { lte: q.max } });
    if (q.rating) and.push({ ratingAvg: { gte: q.rating } });
    if (q.bargain) and.push({ bargainEnabled: true });
    if (q.verified) and.push({ vendor: { verificationStatus: "VERIFIED" } });
    if (q.delivery) and.push({ deliveryOptions: { has: q.delivery } });
    if (q.store) and.push({ vendor: { store: { slug: q.store } } });
    if (q.deals) and.push({ salePrice: { not: null } });

    const orderBy: Prisma.ListingOrderByWithRelationInput[] =
      q.sort === "newest"
        ? [{ publishedAt: "desc" }]
        : q.sort === "price_asc"
          ? [{ price: "asc" }]
          : q.sort === "price_desc"
            ? [{ price: "desc" }]
            : q.sort === "popular"
              ? [{ salesCount: "desc" }, { viewCount: "desc" }]
              : q.sort === "rating"
                ? [{ ratingAvg: "desc" }, { ratingCount: "desc" }]
                : [{ isSponsored: "desc" }, { isFeatured: "desc" }, { salesCount: "desc" }, { publishedAt: "desc" }];

    const where: Prisma.ListingWhereInput = { AND: and };
    const [items, total] = await Promise.all([
      db.listing.findMany({ where, orderBy: [...orderBy, { id: "asc" }], skip: (q.page - 1) * pageSize, take: pageSize, select: publicListingSelect }),
      db.listing.count({ where }),
    ]);
    return { items, total, page: q.page, pageSize };
  }
  async indexListing() {
    /* PostgreSQL reads live rows — nothing to sync. */
  }
  async removeListing() {}
}

export const search: SearchProvider = new PostgresSearchProvider();
