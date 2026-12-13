/**
 * VINTOLOGY TRUST — reputation policy (single source of truth).
 *
 * Reputation is computed only from verified business records (completed
 * orders and services, completed bargains, published reviews, verification
 * decisions, refunds and lost disputes). Clients never submit scores or badges.
 *
 * Scopes are kept apart:
 *   USER   — the person as a buyer (account reputation)
 *   VENDOR — a seller / store / service provider (its own transactions only)
 * A person's purchases never raise the score of a store they own.
 *
 * Changing any number here is a policy change: bump POLICY_VERSION so every
 * event and snapshot records which rules produced it.
 */

export const POLICY_VERSION = 1;

export type Subject = "USER" | "VENDOR";
export type TrustLevelKey = "NEW" | "STANDARD" | "EXPERT" | "PRO";
export type BadgeKey = "VERIFIED" | "TOP_RATED" | "FAST_RESPONDER" | "POWER_BARGAINER" | "TRUSTED_SELLER" | "EARLY_ADOPTER";

/** Points per event. Negative values are compensating/penalty events. */
export const POINTS = {
  SALE_COMPLETED: 3, // vendor: a completed order (not cancelled, not self-dealt)
  SERVICE_COMPLETED: 3, // vendor: a completed service request
  PURCHASE_COMPLETED: 1, // buyer: a completed order or service
  BARGAIN_COMPLETED: 1, // both sides: a completed order at a negotiated price (not just an accepted offer)
  REVIEW_BY_RATING: { 5: 3, 4: 2, 3: 0, 2: -2, 1: -4 } as Record<number, number>, // vendor
  IDENTITY_VERIFIED: 10, // vendor: identity/business verification approved by staff
  ORDER_REFUNDED: -3, // vendor: an approved refund
  DISPUTE_RESOLVED: -5, // vendor: a dispute resolved with money returned to the buyer
} as const;

export const LEVELS: { key: TrustLevelKey; min: number; label: string }[] = [
  { key: "NEW", min: 0, label: "New" },
  { key: "STANDARD", min: 15, label: "Standard" },
  { key: "EXPERT", min: 60, label: "Expert" },
  { key: "PRO", min: 180, label: "Pro" },
];

export function levelFor(score: number): TrustLevelKey {
  let level: TrustLevelKey = "NEW";
  for (const l of LEVELS) if (score >= l.min) level = l.key;
  return level;
}

/** Next level and points still needed, or null at the top. */
export function nextLevel(score: number) {
  const next = LEVELS.find((l) => l.min > score);
  return next ? { key: next.key, label: next.label, pointsNeeded: next.min - score } : null;
}

export const CRITERIA = {
  TOP_RATED: { minAverage: 4.8, minReviews: 20 },
  FAST_RESPONDER: { windowHours: 2, lookbackDays: 90, minConversations: 5, minShare: 0.9 },
  POWER_BARGAINER: { minNegotiatedDeals: 10 },
  TRUSTED_SELLER: { minCompletedOrders: 50, maxProblemRate: 0.05 },
} as const;

export type VendorMetrics = {
  completedSales: number; // completed orders + completed services
  negotiatedDeals: number; // completed orders that used an accepted offer
  reviewCount: number; // published reviews (each tied to a verified purchase)
  ratingAverage: number;
  refunds: number; // approved/processed refunds
  disputesLost: number; // disputes resolved with a refund to the buyer
  verified: boolean; // verificationStatus === VERIFIED
  responseEligible: number; // buyer-started conversations in the lookback window
  respondedInWindow: number; // …answered by the seller within windowHours
  joinedAt: string; // ISO
};

export type UserMetrics = {
  completedPurchases: number;
  negotiatedDeals: number;
  joinedAt: string;
};

export type EarlyAdopterWindow = { from: string; until: string } | null;

export type BadgeDecision = { badge: BadgeKey; reason: string };

function inWindow(iso: string, w: EarlyAdopterWindow) {
  if (!w) return false;
  const t = new Date(iso).getTime();
  return t >= new Date(w.from).getTime() && t <= new Date(w.until).getTime();
}

export function vendorBadges(m: VendorMetrics, early: EarlyAdopterWindow): BadgeDecision[] {
  const out: BadgeDecision[] = [];
  if (m.verified) out.push({ badge: "VERIFIED", reason: "Identity/business verification approved by Vintology staff" });
  const tr = CRITERIA.TOP_RATED;
  if (m.reviewCount >= tr.minReviews && m.ratingAverage >= tr.minAverage)
    out.push({ badge: "TOP_RATED", reason: `${m.ratingAverage.toFixed(2)} average across ${m.reviewCount} verified-purchase reviews` });
  const fr = CRITERIA.FAST_RESPONDER;
  if (m.responseEligible >= fr.minConversations && m.respondedInWindow / m.responseEligible >= fr.minShare)
    out.push({ badge: "FAST_RESPONDER", reason: `Replied within ${fr.windowHours}h to ${m.respondedInWindow} of ${m.responseEligible} buyer conversations (last ${fr.lookbackDays} days)` });
  if (m.negotiatedDeals >= CRITERIA.POWER_BARGAINER.minNegotiatedDeals)
    out.push({ badge: "POWER_BARGAINER", reason: `${m.negotiatedDeals} completed negotiated orders` });
  const ts = CRITERIA.TRUSTED_SELLER;
  const problems = m.refunds + m.disputesLost;
  if (m.completedSales >= ts.minCompletedOrders && problems / m.completedSales <= ts.maxProblemRate)
    out.push({ badge: "TRUSTED_SELLER", reason: `${m.completedSales} completed orders with ${problems} refunds/lost disputes` });
  if (inWindow(m.joinedAt, early)) out.push({ badge: "EARLY_ADOPTER", reason: "Joined during the early-adopter period" });
  return out;
}

export function userBadges(m: UserMetrics, early: EarlyAdopterWindow): BadgeDecision[] {
  const out: BadgeDecision[] = [];
  // No VERIFIED for people: email verification is an account status, not identity verification.
  if (m.negotiatedDeals >= CRITERIA.POWER_BARGAINER.minNegotiatedDeals)
    out.push({ badge: "POWER_BARGAINER", reason: `${m.negotiatedDeals} completed negotiated purchases` });
  if (inWindow(m.joinedAt, early)) out.push({ badge: "EARLY_ADOPTER", reason: "Joined during the early-adopter period" });
  return out;
}

/** Public, user-facing descriptions (shown on /trust and in tooltips). */
export const BADGE_INFO: Record<BadgeKey, { label: string; description: string; appliesTo: Subject[] }> = {
  VERIFIED: { label: "Verified", description: "The seller's identity or business documents were reviewed and approved by Vintology staff.", appliesTo: ["VENDOR"] },
  TOP_RATED: { label: "Top rated", description: `An average of ${CRITERIA.TOP_RATED.minAverage} stars or more across at least ${CRITERIA.TOP_RATED.minReviews} reviews from verified purchases.`, appliesTo: ["VENDOR"] },
  FAST_RESPONDER: { label: "Fast responder", description: `Replies within ${CRITERIA.FAST_RESPONDER.windowHours} hours to at least ${CRITERIA.FAST_RESPONDER.minShare * 100}% of buyer conversations (minimum ${CRITERIA.FAST_RESPONDER.minConversations}) over the last ${CRITERIA.FAST_RESPONDER.lookbackDays} days.`, appliesTo: ["VENDOR"] },
  POWER_BARGAINER: { label: "Power bargainer", description: `At least ${CRITERIA.POWER_BARGAINER.minNegotiatedDeals} completed orders at a negotiated price. Accepted offers that never complete don't count.`, appliesTo: ["VENDOR", "USER"] },
  TRUSTED_SELLER: { label: "Trusted seller", description: `At least ${CRITERIA.TRUSTED_SELLER.minCompletedOrders} completed orders, with refunds and lost disputes on no more than ${CRITERIA.TRUSTED_SELLER.maxProblemRate * 100}% of them.`, appliesTo: ["VENDOR"] },
  EARLY_ADOPTER: { label: "Early adopter", description: "Joined Vintology during the early-adopter period announced by the platform.", appliesTo: ["VENDOR", "USER"] },
};

export const LEVEL_INFO: Record<TrustLevelKey, string> = {
  NEW: "Just getting started on Vintology.",
  STANDARD: "An established track record of completed transactions.",
  EXPERT: "A strong history of completed sales, good reviews and few problems.",
  PRO: "One of the most consistently reliable members of the marketplace.",
};

export const TRUST_DISCLAIMER =
  "Trust levels and badges describe a member's history on Vintology. They are not a guarantee of product quality, insurance, legal identity or payment protection.";
