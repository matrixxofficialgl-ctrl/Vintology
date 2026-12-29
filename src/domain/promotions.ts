/**
 * Rules for paid placements: what each placement is, and which status may follow
 * which. Pure, so the seller page, the admin page and the service share them.
 */

export const PLACEMENTS = {
  PRODUCT_FEATURED: { label: "Featured product", where: "First in search and category results", target: "listing" },
  PRODUCT_HOMEPAGE: { label: "Homepage product", where: "In the featured products on the homepage", target: "listing" },
  STORE_FEATURED: { label: "Featured store", where: "First on the stores page", target: "store" },
  STORE_CATEGORY: { label: "Category placement", where: "Your store at the top of one category page", target: "store" },
  STORE_HOMEPAGE: { label: "Homepage store", where: "In the featured stores on the homepage", target: "store" },
} as const;
export type PlacementKey = keyof typeof PLACEMENTS;
export const PLACEMENT_KEYS = Object.keys(PLACEMENTS) as PlacementKey[];

export const needsListing = (types: PlacementKey[]) => types.some((t) => PLACEMENTS[t].target === "listing");
export const needsStore = (types: PlacementKey[]) => types.some((t) => PLACEMENTS[t].target === "store");
export const needsCategory = (types: PlacementKey[]) => types.includes("STORE_CATEGORY");

export type PromotionStatusKey = "REQUESTED" | "AWAITING_PAYMENT" | "PAYMENT_VERIFIED" | "APPROVED" | "ACTIVE" | "EXPIRED" | "REJECTED" | "CANCELLED";

export const PROMOTION_STATUS: Record<PromotionStatusKey, { label: string; tone: "neutral" | "gold" | "success" | "warning" | "danger" | "info" }> = {
  REQUESTED: { label: "Promotion requested", tone: "warning" },
  AWAITING_PAYMENT: { label: "Awaiting payment", tone: "warning" },
  PAYMENT_VERIFIED: { label: "Payment verified", tone: "info" },
  APPROVED: { label: "Promotion approved", tone: "info" },
  ACTIVE: { label: "Promotion active", tone: "success" },
  EXPIRED: { label: "Promotion expired", tone: "neutral" },
  REJECTED: { label: "Promotion rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

/** A request in one of these still holds its place, so the same thing can't be booked again. */
export const OPEN_STATUSES: PromotionStatusKey[] = ["REQUESTED", "AWAITING_PAYMENT", "PAYMENT_VERIFIED", "APPROVED", "ACTIVE"];

const NEXT: Record<PromotionStatusKey, Partial<Record<PromotionStatusKey, "admin" | "seller" | "job">>> = {
  REQUESTED: { AWAITING_PAYMENT: "admin", REJECTED: "admin", CANCELLED: "seller" },
  AWAITING_PAYMENT: { PAYMENT_VERIFIED: "admin", REJECTED: "admin", CANCELLED: "seller" },
  PAYMENT_VERIFIED: { APPROVED: "admin", REJECTED: "admin" },
  APPROVED: { ACTIVE: "job", CANCELLED: "admin" },
  ACTIVE: { EXPIRED: "job", CANCELLED: "admin" },
  EXPIRED: {},
  REJECTED: {},
  CANCELLED: {},
};
export const canMovePromotion = (from: PromotionStatusKey, to: PromotionStatusKey, by: "admin" | "seller" | "job") => NEXT[from][to] === by;

/** Unique while a request is open: one placement per product or store (per category, for category placements). */
export const openKey = (type: PlacementKey, targetId: string, categoryId?: string | null) => [type, targetId, categoryId].filter(Boolean).join(":");

export const promotionEnd = (start: Date, days: number) => new Date(start.getTime() + days * 86_400_000);
