/**
 * Vintology bargaining engine — pure rules (no I/O).
 * Amounts are integer minor units. The service layer (src/server/services/offers.ts)
 * loads state, calls these rules, and persists the result plus an append-only event.
 */

export type OfferStatus =
  | "PENDING"
  | "COUNTERED"
  | "ACCEPTED"
  | "REJECTED"
  | "EXPIRED"
  | "CANCELLED"
  | "CONVERTED";
export type Party = "BUYER" | "SELLER";

export interface BargainConfig {
  listPrice: number;
  minAcceptable: number;
  autoAcceptAt: number | null;
  autoRejectBelow: number | null;
  offerExpiryHours: number;
  maxRounds: number;
  allowCounter: boolean;
}

export interface OfferState {
  status: OfferStatus;
  awaiting: Party | "SYSTEM";
  currentAmount: number;
  lastBuyerAmount: number;
  round: number;
  expiresAt: Date;
  checkoutExpiresAt: Date | null;
}

export class BargainRuleError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const OPEN_STATUSES: OfferStatus[] = ["PENDING", "COUNTERED"];

/** Seller configuration must be internally consistent. Returns human-readable problems. */
export function validateBargainConfig(c: BargainConfig): string[] {
  const errors: string[] = [];
  if (c.minAcceptable <= 0) errors.push("Minimum acceptable offer must be greater than zero.");
  if (c.minAcceptable > c.listPrice) errors.push("Minimum acceptable offer cannot exceed the asking price.");
  if (c.autoAcceptAt !== null) {
    if (c.autoAcceptAt < c.minAcceptable) errors.push("Auto-accept amount must be at least the minimum acceptable offer.");
    if (c.autoAcceptAt > c.listPrice) errors.push("Auto-accept amount cannot exceed the asking price.");
  }
  if (c.autoRejectBelow !== null && c.autoRejectBelow > c.minAcceptable)
    errors.push("Auto-reject threshold cannot be above the minimum acceptable offer.");
  if (c.offerExpiryHours < 1 || c.offerExpiryHours > 24 * 14) errors.push("Offer expiry must be between 1 hour and 14 days.");
  if (c.maxRounds < 1 || c.maxRounds > 10) errors.push("Maximum rounds must be between 1 and 10.");
  return errors;
}

export type BuyerAmountOutcome = "AUTO_ACCEPT" | "AUTO_REJECT" | "AWAIT_SELLER";

/**
 * Decide what happens automatically to an amount proposed by the buyer.
 * NOTE: the outcome is communicated to the buyer without revealing thresholds.
 */
export function evaluateBuyerAmount(c: BargainConfig, amount: number): BuyerAmountOutcome {
  if (c.autoAcceptAt !== null && amount >= c.autoAcceptAt) return "AUTO_ACCEPT";
  if (c.autoRejectBelow !== null && amount < c.autoRejectBelow) return "AUTO_REJECT";
  return "AWAIT_SELLER";
}

/** Validate a brand-new offer amount from a buyer. */
export function assertOpeningOffer(c: BargainConfig, amount: number) {
  if (!Number.isInteger(amount) || amount <= 0) throw new BargainRuleError("INVALID_AMOUNT", "Enter a valid offer amount.");
  if (amount >= c.listPrice)
    throw new BargainRuleError("AT_OR_ABOVE_PRICE", "Your offer is at or above the asking price — use Buy Now instead.");
}

export function isExpired(s: Pick<OfferState, "status" | "expiresAt" | "checkoutExpiresAt">, now: Date): boolean {
  if (OPEN_STATUSES.includes(s.status)) return now > s.expiresAt;
  if (s.status === "ACCEPTED") return !!s.checkoutExpiresAt && now > s.checkoutExpiresAt;
  return false;
}

export type ResponseAction =
  | { type: "ACCEPT" }
  | { type: "REJECT" }
  | { type: "COUNTER"; amount: number }
  | { type: "CANCEL" };

export interface Transition {
  status: OfferStatus;
  awaiting: Party | "SYSTEM";
  currentAmount: number;
  round: number;
  event: "ACCEPT" | "REJECT" | "COUNTER" | "CANCEL" | "AUTO_ACCEPT" | "AUTO_REJECT";
  /** set when the deal is agreed */
  accepted: boolean;
}

/**
 * Apply an action from `actor` to an offer. Throws BargainRuleError when not allowed.
 * Pure: the caller handles expiry timestamps and persistence.
 */
export function applyAction(c: BargainConfig, s: OfferState, actor: Party, action: ResponseAction, now: Date): Transition {
  if (isExpired(s, now)) throw new BargainRuleError("EXPIRED", "This offer has expired.");
  if (!OPEN_STATUSES.includes(s.status)) throw new BargainRuleError("CLOSED", "This negotiation is no longer open.");

  if (action.type === "CANCEL") {
    if (actor !== "BUYER") throw new BargainRuleError("FORBIDDEN", "Only the buyer can withdraw an offer.");
    return { status: "CANCELLED", awaiting: "SYSTEM", currentAmount: s.currentAmount, round: s.round, event: "CANCEL", accepted: false };
  }

  if (s.awaiting !== actor) throw new BargainRuleError("NOT_YOUR_TURN", "Waiting for the other party to respond.");

  switch (action.type) {
    case "ACCEPT":
      return { status: "ACCEPTED", awaiting: "SYSTEM", currentAmount: s.currentAmount, round: s.round, event: "ACCEPT", accepted: true };
    case "REJECT":
      return { status: "REJECTED", awaiting: "SYSTEM", currentAmount: s.currentAmount, round: s.round, event: "REJECT", accepted: false };
    case "COUNTER": {
      if (!c.allowCounter) throw new BargainRuleError("NO_COUNTERS", "The seller does not accept counteroffers on this item.");
      if (s.round >= c.maxRounds)
        throw new BargainRuleError("MAX_ROUNDS", "The maximum number of bargaining rounds has been reached. Accept or decline.");
      const amount = action.amount;
      if (!Number.isInteger(amount) || amount <= 0) throw new BargainRuleError("INVALID_AMOUNT", "Enter a valid amount.");
      if (actor === "SELLER") {
        if (amount <= s.currentAmount)
          throw new BargainRuleError("COUNTER_TOO_LOW", "Your counter must be higher than the buyer's offer — or accept it.");
        if (amount > c.listPrice) throw new BargainRuleError("COUNTER_TOO_HIGH", "A counter cannot exceed the asking price.");
        return { status: "COUNTERED", awaiting: "BUYER", currentAmount: amount, round: s.round + 1, event: "COUNTER", accepted: false };
      }
      // buyer counter
      if (amount >= s.currentAmount)
        throw new BargainRuleError("COUNTER_TOO_HIGH", "Your counter must be lower than the seller's price — or accept it.");
      if (amount < s.lastBuyerAmount)
        throw new BargainRuleError("COUNTER_BELOW_PREVIOUS", "You cannot go lower than your previous offer.");
      const outcome = evaluateBuyerAmount(c, amount);
      if (outcome === "AUTO_ACCEPT")
        return { status: "ACCEPTED", awaiting: "SYSTEM", currentAmount: amount, round: s.round + 1, event: "AUTO_ACCEPT", accepted: true };
      if (outcome === "AUTO_REJECT")
        return { status: "REJECTED", awaiting: "SYSTEM", currentAmount: amount, round: s.round + 1, event: "AUTO_REJECT", accepted: false };
      return { status: "COUNTERED", awaiting: "SELLER", currentAmount: amount, round: s.round + 1, event: "COUNTER", accepted: false };
    }
  }
}

/** Whether `buyerId` may check out at the negotiated price right now. */
export function canCheckoutAtAgreedPrice(
  offer: { status: OfferStatus; buyerId: string; checkoutExpiresAt: Date | null },
  buyerId: string,
  now: Date,
): boolean {
  return (
    offer.status === "ACCEPTED" &&
    offer.buyerId === buyerId &&
    !!offer.checkoutExpiresAt &&
    now <= offer.checkoutExpiresAt
  );
}

/** Quick-pick offers of about 5, 10 and 15% off, rounded down to a tidy step for the price (Rs 100 for most rupee prices). */
export function suggestedOffers(unitMinor: number): number[] {
  const step = [10_000, 1_000, 100, 10, 1].find((s) => s * 40 <= unitMinor) ?? 1;
  return [...new Set([0.95, 0.9, 0.85].map((f) => Math.floor((unitMinor * f) / step) * step))];
}
