/**
 * Vendor-order lifecycle. Each transition lists which actor roles may perform it.
 * Admin/system transitions are explicit too — nothing bypasses this table.
 */

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "CONFIRMED"
  | "PROCESSING"
  | "READY_TO_SHIP"
  | "SHIPPED"
  | "DELIVERED"
  | "COMPLETED"
  | "CANCELLATION_REQUESTED"
  | "CANCELLED"
  | "RETURN_REQUESTED"
  | "RETURNED"
  | "REFUND_REQUESTED"
  | "REFUNDED"
  | "DISPUTED";

export type OrderActor = "BUYER" | "SELLER" | "ADMIN" | "SYSTEM";

type Rule = { to: OrderStatus; by: OrderActor[] };

const T: Partial<Record<OrderStatus, Rule[]>> = {
  PENDING_PAYMENT: [
    { to: "PAID", by: ["SYSTEM", "ADMIN"] },
    { to: "CONFIRMED", by: ["SELLER", "ADMIN"] }, // cash on delivery
    { to: "CANCELLED", by: ["BUYER", "SELLER", "ADMIN", "SYSTEM"] },
  ],
  PAID: [
    { to: "CONFIRMED", by: ["SELLER", "ADMIN"] },
    { to: "CANCELLED", by: ["BUYER", "SELLER", "ADMIN"] },
    { to: "DISPUTED", by: ["BUYER", "SELLER"] },
  ],
  CONFIRMED: [
    { to: "PROCESSING", by: ["SELLER", "ADMIN"] },
    { to: "CANCELLED", by: ["SELLER", "ADMIN"] },
    { to: "CANCELLATION_REQUESTED", by: ["BUYER"] },
    { to: "DISPUTED", by: ["BUYER", "SELLER"] },
  ],
  PROCESSING: [
    { to: "READY_TO_SHIP", by: ["SELLER", "ADMIN"] },
    { to: "CANCELLED", by: ["SELLER", "ADMIN"] },
    { to: "CANCELLATION_REQUESTED", by: ["BUYER"] },
    { to: "DISPUTED", by: ["BUYER", "SELLER"] },
  ],
  READY_TO_SHIP: [
    { to: "SHIPPED", by: ["SELLER", "ADMIN"] },
    { to: "CANCELLATION_REQUESTED", by: ["BUYER"] },
    { to: "DISPUTED", by: ["BUYER", "SELLER"] },
  ],
  SHIPPED: [
    { to: "DELIVERED", by: ["SELLER", "ADMIN", "SYSTEM"] },
    { to: "DISPUTED", by: ["BUYER", "SELLER"] },
  ],
  DELIVERED: [
    { to: "COMPLETED", by: ["BUYER", "ADMIN", "SYSTEM"] },
    { to: "RETURN_REQUESTED", by: ["BUYER"] },
    { to: "DISPUTED", by: ["BUYER", "SELLER"] },
  ],
  CANCELLATION_REQUESTED: [
    { to: "CANCELLED", by: ["SELLER", "ADMIN"] },
    { to: "PROCESSING", by: ["SELLER", "ADMIN"] }, // request declined
  ],
  RETURN_REQUESTED: [
    { to: "RETURNED", by: ["SELLER", "ADMIN"] },
    { to: "COMPLETED", by: ["ADMIN"] }, // return rejected
    { to: "DISPUTED", by: ["BUYER"] },
  ],
  RETURNED: [{ to: "REFUND_REQUESTED", by: ["BUYER", "SELLER", "ADMIN", "SYSTEM"] }],
  REFUND_REQUESTED: [
    { to: "REFUNDED", by: ["ADMIN", "SYSTEM"] },
    { to: "COMPLETED", by: ["SYSTEM"] }, // refund declined (decideRefund)
  ],
  COMPLETED: [{ to: "DISPUTED", by: ["BUYER"] }],
  DISPUTED: [
    { to: "COMPLETED", by: ["ADMIN"] },
    { to: "REFUNDED", by: ["ADMIN"] },
    // Release of a pre-delivery dispute returns to where it started —
    // never straight to COMPLETED (that would release earnings early).
    { to: "PAID", by: ["ADMIN"] },
    { to: "CONFIRMED", by: ["ADMIN"] },
    { to: "PROCESSING", by: ["ADMIN"] },
    { to: "READY_TO_SHIP", by: ["ADMIN"] },
    { to: "SHIPPED", by: ["ADMIN"] },
    { to: "DELIVERED", by: ["ADMIN"] },
  ],
};

export function allowedTransitions(from: OrderStatus, actor: OrderActor): OrderStatus[] {
  return (T[from] ?? []).filter((r) => r.by.includes(actor)).map((r) => r.to);
}

export function canTransition(from: OrderStatus, to: OrderStatus, actor: OrderActor): boolean {
  return allowedTransitions(from, actor).includes(to);
}

/**
 * Payment-aware transitions. An unpaid order may only be confirmed when the
 * buyer pays on delivery (COD); card/wallet and bank-transfer orders must be
 * PAID first. Marking PAID by hand is reserved for bank transfers an admin
 * has verified in the bank account — hosted gateways confirm via webhook /
 * server-to-server reconciliation, never by a button.
 */
export function paymentAwareTransitions(from: OrderStatus, actor: OrderActor, paymentMethod: string): OrderStatus[] {
  return allowedTransitions(from, actor).filter((to) => {
    if (from !== "PENDING_PAYMENT") return true;
    if (to === "CONFIRMED") return paymentMethod === "cod";
    if (to === "PAID" && actor === "ADMIN") return paymentMethod === "bank_transfer";
    return true;
  });
}

export function canTransitionWithPayment(from: OrderStatus, to: OrderStatus, actor: OrderActor, paymentMethod: string): boolean {
  return paymentAwareTransitions(from, actor, paymentMethod).includes(to);
}

/**
 * Transitions someone may make with a plain status button. Disputes and
 * refunds are excluded: they must go through openDispute, resolveDispute and
 * decideRefund, which move the money and close the case along with the status.
 */
export function manualTransitions(from: OrderStatus, actor: OrderActor, paymentMethod: string): OrderStatus[] {
  if (from === "DISPUTED" || from === "REFUND_REQUESTED") return [];
  return paymentAwareTransitions(from, actor, paymentMethod).filter((to) => to !== "DISPUTED" && to !== "REFUNDED");
}

/** Statuses in which stock has been committed and should be returned on cancellation. */
export const RESTOCK_ON_CANCEL: OrderStatus[] = [
  "PENDING_PAYMENT",
  "PAID",
  "CONFIRMED",
  "PROCESSING",
  "READY_TO_SHIP",
  "CANCELLATION_REQUESTED",
];

const PROGRESS: OrderStatus[] = [
  "PENDING_PAYMENT",
  "PAID",
  "CONFIRMED",
  "PROCESSING",
  "READY_TO_SHIP",
  "SHIPPED",
  "DELIVERED",
  "COMPLETED",
];

/** Aggregate status for a multi-vendor order (for the buyer's summary row). */
export function aggregateOrderStatus(statuses: OrderStatus[]): OrderStatus {
  if (statuses.length === 0) return "PENDING_PAYMENT";
  if (statuses.every((s) => s === statuses[0])) return statuses[0];
  // cancelled and refunded parts are finished, so the remaining parts decide
  const live = statuses.filter((s) => s !== "CANCELLED" && s !== "REFUNDED");
  if (live.length === 0) return "REFUNDED"; // a mix of both: an all-cancelled order returned above
  if (live.some((s) => s === "DISPUTED")) return "DISPUTED";
  const ranked = live.filter((s) => PROGRESS.includes(s));
  if (ranked.length === live.length) {
    return ranked.reduce((min, s) => (PROGRESS.indexOf(s) < PROGRESS.indexOf(min) ? s : min), ranked[0]);
  }
  return "PROCESSING";
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Pending payment",
  PAID: "Paid",
  CONFIRMED: "Confirmed",
  PROCESSING: "Processing",
  READY_TO_SHIP: "Ready to ship",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  COMPLETED: "Completed",
  CANCELLATION_REQUESTED: "Cancellation requested",
  CANCELLED: "Cancelled",
  RETURN_REQUESTED: "Return requested",
  RETURNED: "Returned",
  REFUND_REQUESTED: "Refund requested",
  REFUNDED: "Refunded",
  DISPUTED: "Disputed",
};
