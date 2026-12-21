import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/** Only listings that are live and belong to an approved vendor are public. */
export const PUBLIC_LISTING_WHERE: Prisma.ListingWhereInput = {
  status: "ACTIVE",
  deletedAt: null,
  vendor: { status: "APPROVED", deletedAt: null },
};

/**
 * Public card shape. Intentionally excludes bargain thresholds, vendor
 * documents, contact details and moderation notes.
 */
export const publicListingSelect = {
  id: true,
  slug: true,
  title: true,
  kind: true,
  condition: true,
  price: true,
  salePrice: true,
  currency: true,
  city: true,
  bargainEnabled: true,
  ratingAvg: true,
  ratingCount: true,
  salesCount: true,
  isFeatured: true,
  isSponsored: true,
  status: true,
  publishedAt: true,
  images: { select: { url: true, alt: true }, orderBy: { sortOrder: "asc" }, take: 1 },
  vendor: {
    select: { id: true, verificationStatus: true, trustLevel: true, trustBadges: true, type: true, store: { select: { slug: true, name: true } } },
  },
  tags: { select: { tag: { select: { id: true, slug: true, name: true, color: true } } }, orderBy: { tag: { sortOrder: "asc" } } },
} satisfies Prisma.ListingSelect;

export type PublicListingCard = Prisma.ListingGetPayload<{ select: typeof publicListingSelect }>;
