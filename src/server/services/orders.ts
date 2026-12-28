import "server-only";
import { db, type Tx } from "@/server/db";
import { assertVendorMember, type Actor } from "@/server/auth/actor";
import { AppError, forbidden, invalid, notFound } from "@/server/errors";
import { aggregateOrderStatus, canTransition, canTransitionWithPayment, manualTransitions, ORDER_STATUS_LABEL, RESTOCK_ON_CANCEL, type OrderActor, type OrderStatus } from "@/domain/order-state";
import { fromMinor, toMinor } from "@/lib/money";
import { registeredProvider } from "@/server/payments";
import { recordRefund, recordSale, releaseEarnings } from "./ledger";
import { notifyUsers, notifyVendor } from "./notifications";
import { audit } from "./audit";

/**
 * Transactions that call a payment gateway: the gateway may take 15 s, and
 * Prisma's default 5 s limit would roll back after the money had moved.
 */
const GATEWAY_TX = { timeout: 30_000 } as const;

interface TransitionMeta {
  actorId: string | null;
  actorRole: OrderActor;
  note?: string;
  trackingNumber?: string;
  carrier?: string;
}

/** Sum of PROCESSED refunds already recorded for a vendor order (minor units). */
export async function processedRefundMinor(tx: Tx, vendorOrderId: string): Promise<number> {
  const agg = await tx.refund.aggregate({ where: { vendorOrderId, status: "PROCESSED" }, _sum: { amount: true } });
  return toMinor(agg._sum.amount ?? 0);
}

/**
 * Execute a refund at the gateway for a vendor order, enforcing the
 * cumulative cap (already-processed refunds + this one <= vendor-order
 * total). Call BEFORE creating/updating the PROCESSED refund row: if the
 * gateway rejects, this throws and nothing is recorded as refunded.
 *
 * Deferred methods (COD / bank transfer) and orders with no captured
 * gateway payment are manual refunds: ok with a null ref, to be paid out
 * by finance outside the gateway. On success the captured Payment row is
 * moved to REFUNDED / PARTIALLY_REFUNDED by cumulative refunds across the
 * whole order vs the payment amount.
 *
 * NOTE: the gateway call runs inside the caller's DB transaction (existing
 * pattern from decideRefund). A rollback after gateway success would leave
 * money refunded but unrecorded; the Stripe idempotency key makes a retry
 * of the same logical refund safe there. Safepay has no idempotency key.
 */
export async function executeGatewayRefund(
  tx: Tx,
  vendorOrder: { id: string; orderId: string; total: { toString(): string } },
  amountMinor: number,
  opts: { idempotencyKey?: string } = {},
): Promise<{ providerRef: string | null; manual: boolean; paymentId: string | null }> {
  const totalMinor = toMinor(vendorOrder.total);
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw invalid("Refund amount must be a positive amount.");
  const already = await processedRefundMinor(tx, vendorOrder.id);
  if (already + amountMinor > totalMinor) {
    throw invalid("That refund exceeds the amount paid for this order (including refunds already processed).");
  }
  const order = await tx.order.findUniqueOrThrow({ where: { id: vendorOrder.orderId }, include: { payments: true } });
  // refund against the attempt that actually took the money (hosted orders can have several attempts)
  const payment = order.payments.find((p) => p.status === "CAPTURED" || p.status === "PARTIALLY_REFUNDED") ?? null;
  const providerKey = payment?.provider ?? order.paymentMethod;
  const gw = registeredProvider(providerKey);
  if (!payment || !gw || gw.deferred) {
    // COD / bank transfer / nothing captured at a gateway: manual refund.
    return { providerRef: null, manual: true, paymentId: payment?.id ?? null };
  }
  const res = await gw.refund(payment.providerRef, amountMinor, opts.idempotencyKey);
  if (!res.ok) throw new AppError("REFUND_FAILED", "The payment provider rejected the refund. Nothing has been recorded as refunded.", 502);
  // Payment status from cumulative refunds across all vendor orders of this
  // order (the payment covers the whole order) vs the payment amount.
  const orderAgg = await tx.refund.aggregate({
    where: { status: "PROCESSED", vendorOrder: { orderId: vendorOrder.orderId } },
    _sum: { amount: true },
  });
  const cumulative = toMinor(orderAgg._sum.amount ?? 0) + amountMinor;
  await tx.payment.update({
    where: { id: payment.id },
    data: { status: cumulative >= toMinor(payment.amount) ? "REFUNDED" : "PARTIALLY_REFUNDED" },
  });
  return { providerRef: res.ref, manual: false, paymentId: payment.id };
}

/**
 * Apply a vendor-order transition and all of its side effects. Callers have
 * already authorised the actor; this enforces the state machine itself.
 */
export async function transitionInternal(tx: Tx, vendorOrderId: string, to: OrderStatus, meta: TransitionMeta) {
  const vo = await tx.vendorOrder.findUniqueOrThrow({ where: { id: vendorOrderId }, include: { items: true, order: true } });
  const from = vo.status as OrderStatus;
  if (!canTransition(from, to, meta.actorRole)) {
    throw invalid(`An order that is “${ORDER_STATUS_LABEL[from]}” can't be moved to “${ORDER_STATUS_LABEL[to]}”.`);
  }
  if (!canTransitionWithPayment(from, to, meta.actorRole, vo.order.paymentMethod)) {
    throw invalid(
      to === "PAID"
        ? "Only a verified bank transfer can be marked as paid manually. Card and wallet payments are confirmed by the payment provider."
        : "This order can't be confirmed until payment is received.",
    );
  }
  // optimistic guard against concurrent transitions
  const r = await tx.vendorOrder.updateMany({
    where: { id: vo.id, status: from },
    data: {
      status: to,
      ...(to === "SHIPPED" ? { trackingNumber: meta.trackingNumber ?? vo.trackingNumber, carrier: meta.carrier ?? vo.carrier } : {}),
      ...(to === "DELIVERED" ? { deliveredAt: new Date() } : {}),
      ...(to === "COMPLETED" ? { completedAt: new Date() } : {}),
    },
  });
  if (r.count !== 1) throw new AppError("CONFLICT", "This order was just updated. Refresh and try again.", 409);
  await tx.orderStatusHistory.create({ data: { vendorOrderId: vo.id, fromStatus: from, toStatus: to, actorId: meta.actorId, actorRole: meta.actorRole, note: meta.note?.slice(0, 500) } });

  // ---- side effects
  if (to === "CANCELLED") {
    if (RESTOCK_ON_CANCEL.includes(from)) {
      for (const it of vo.items) {
        await tx.listingVariant.update({ where: { id: it.variantId }, data: { stock: { increment: it.quantity } } });
        await tx.inventoryMovement.create({ data: { variantId: it.variantId, delta: it.quantity, reason: "CANCELLATION", refType: "vendor_order", refId: vo.id, actorId: meta.actorId } });
        await tx.listing.updateMany({ where: { id: it.listingId, status: { in: ["OUT_OF_STOCK", "SOLD"] } }, data: { status: "ACTIVE" } });
      }
    }
    // money already captured → full refund through the ledger
    const sold = await tx.ledgerEntry.count({ where: { entryType: "SALE", refType: "vendor_order", refId: vo.id } });
    if (sold) {
      // Refund whatever has not already been refunded, at the gateway first:
      // if the gateway rejects, the cancellation aborts and no refund is recorded.
      const remaining = toMinor(vo.total) - (await processedRefundMinor(tx, vo.id));
      if (remaining > 0) {
        const gw = await executeGatewayRefund(tx, vo, remaining, { idempotencyKey: `vo-cancel-${vo.id}` });
        const refund = await tx.refund.create({ data: { vendorOrderId: vo.id, amount: fromMinor(remaining), reason: "Order cancelled", status: "PROCESSED", decidedById: meta.actorId, decidedAt: new Date(), processedAt: new Date(), providerRef: gw.providerRef } });
        await recordRefund(tx, refund.id, meta.actorId);
        await audit(tx, { actorId: meta.actorId, action: "refund.cancel", entityType: "refund", entityId: refund.id, after: { amount: fromMinor(remaining), providerRef: gw.providerRef, manual: gw.manual } });
      }
    }
  }
  if (to === "PAID") await recordSale(tx, vo.id, meta.actorId);
  if (to === "DELIVERED" && vo.order.paymentMethod === "cod") await recordSale(tx, vo.id, meta.actorId); // cash collected
  if (to === "COMPLETED") {
    await releaseEarnings(tx, vo.id); // idempotent
    if (!vo.completedAt) await tx.vendor.update({ where: { id: vo.vendorId }, data: { salesCount: { increment: 1 } } });
    if (!vo.completedAt) for (const it of vo.items) await tx.listing.update({ where: { id: it.listingId }, data: { salesCount: { increment: it.quantity } } });
  }
  // Whatever a partial refund left pending belongs to the seller; REFUNDED is final, so release it now.
  if (to === "REFUNDED") await releaseEarnings(tx, vo.id);
  if (from === "RETURN_REQUESTED" && to === "COMPLETED") await tx.returnRequest.updateMany({ where: { orderItem: { vendorOrderId: vo.id }, status: "REQUESTED" }, data: { status: "REJECTED" } });
  if (to === "RETURNED") {
    // goods back with the seller → restock and open a refund request for admin approval
    const requests = await tx.returnRequest.findMany({ where: { orderItem: { vendorOrderId: vo.id }, status: "REQUESTED" }, select: { id: true, orderItemId: true } });
    const returnedIds = new Set(requests.map((r) => r.orderItemId));
    const returned = returnedIds.size ? vo.items.filter((it) => returnedIds.has(it.id)) : vo.items; // no item named: the whole order came back
    for (const it of returned) {
      await tx.listingVariant.update({ where: { id: it.variantId }, data: { stock: { increment: it.quantity } } });
      await tx.inventoryMovement.create({ data: { variantId: it.variantId, delta: it.quantity, reason: "RETURN", refType: "vendor_order", refId: vo.id, actorId: meta.actorId } });
      // Paused, not live: the seller checks the item's condition before selling it again.
      await tx.listing.updateMany({ where: { id: it.listingId, status: { in: ["OUT_OF_STOCK", "SOLD"] } }, data: { status: "PAUSED" } });
    }
    await tx.returnRequest.updateMany({ where: { id: { in: requests.map((r) => r.id) } }, data: { status: "RECEIVED" } });
    await tx.vendorOrder.update({ where: { id: vo.id }, data: { status: "REFUND_REQUESTED" } });
    await tx.orderStatusHistory.create({ data: { vendorOrderId: vo.id, fromStatus: "RETURNED", toStatus: "REFUND_REQUESTED", actorRole: "SYSTEM", note: "Refund requested automatically after return" } });
    await tx.refund.create({ data: { vendorOrderId: vo.id, amount: fromMinor(returnedAmountMinor(vo, returned)), reason: "Item returned" } });
  }

  // aggregate status on the parent order
  const siblings = await tx.vendorOrder.findMany({ where: { orderId: vo.orderId }, select: { status: true } });
  await tx.order.update({ where: { id: vo.orderId }, data: { status: aggregateOrderStatus(siblings.map((s) => s.status as OrderStatus)) } });

  const label = ORDER_STATUS_LABEL[to];
  if (meta.actorRole !== "BUYER") {
    await notifyUsers(tx, [vo.order.buyerId], { category: "ORDER", title: `Order ${vo.order.number}: ${label}`, body: meta.note ?? `Your order is now ${label.toLowerCase()}.`, link: `/account/orders/${vo.orderId}` });
  }
  if (meta.actorRole !== "SELLER") {
    await notifyVendor(tx, vo.vendorId, { category: "ORDER", title: `Order ${vo.order.number}: ${label}`, body: meta.note ?? `Order moved to ${label.toLowerCase()}.`, link: `/seller/orders/${vo.id}` });
  }
}

/** What returned items cost the buyer: their share of the goods after discounts. Shipping comes back only when everything does. */
function returnedAmountMinor(vo: { total: { toString(): string }; shipping: { toString(): string }; subtotal: { toString(): string }; items: { lineTotal: { toString(): string } }[] }, returned: { lineTotal: { toString(): string } }[]) {
  const total = toMinor(vo.total);
  const subtotal = toMinor(vo.subtotal);
  if (returned.length === vo.items.length || subtotal <= 0) return total;
  const goods = Math.max(0, total - toMinor(vo.shipping));
  return Math.max(1, Math.round((goods * returned.reduce((s, it) => s + toMinor(it.lineTotal), 0)) / subtotal));
}

/** Work out which role the actor holds on this vendor order (or reject). */
async function roleOnVendorOrder(actor: Actor, voId: string): Promise<{ role: OrderActor; vo: { id: string; vendorId: string; orderId: string; buyerId: string; status: OrderStatus; paymentMethod: string } }> {
  const vo = await db.vendorOrder.findUnique({ where: { id: voId }, select: { id: true, vendorId: true, orderId: true, status: true, order: { select: { buyerId: true, paymentMethod: true } } } });
  if (!vo) throw notFound("Order");
  const flat = { id: vo.id, vendorId: vo.vendorId, orderId: vo.orderId, buyerId: vo.order.buyerId, status: vo.status as OrderStatus, paymentMethod: vo.order.paymentMethod };
  if (actor.permissions.has("order.manage_all")) return { role: "ADMIN", vo: flat };
  if (vo.order.buyerId === actor.userId) return { role: "BUYER", vo: flat };
  if (actor.vendorIds.includes(vo.vendorId) && actor.permissions.has("vendor.orders")) return { role: "SELLER", vo: flat };
  throw notFound("Order"); // never reveal other parties' orders
}

export async function transitionVendorOrder(actor: Actor, voId: string, to: OrderStatus, opts: { note?: string; trackingNumber?: string; carrier?: string } = {}) {
  const { role, vo: current } = await roleOnVendorOrder(actor, voId);
  if (canTransitionWithPayment(current.status, to, role, current.paymentMethod) && !manualTransitions(current.status, role, current.paymentMethod).includes(to)) {
    throw invalid("Disputes and refunds have their own steps. Use the dispute or refund page for this order.");
  }
  if (to === "SHIPPED" && role === "SELLER" && !opts.trackingNumber?.trim()) {
    const vo = await db.vendorOrder.findUniqueOrThrow({ where: { id: voId }, select: { deliveryMethod: true } });
    if (vo.deliveryMethod !== "COLLECTION") throw invalid("Add a tracking number before marking as shipped.");
  }
  await db.$transaction(async (tx) => {
    await transitionInternal(tx, voId, to, { actorId: actor.userId, actorRole: role, ...opts });
    if (role === "ADMIN") await audit(tx, { actorId: actor.userId, action: "order.transition", entityType: "vendor_order", entityId: voId, after: { to, note: opts.note } });
  }, GATEWAY_TX);
}

// ---------------------------------------------------------------- queries

export async function listBuyerOrders(actor: Actor, filter: "all" | "active" | "completed" | "cancelled" | "returns" = "all") {
  const statusFilter: Record<string, OrderStatus[]> = {
    active: ["PENDING_PAYMENT", "PAID", "CONFIRMED", "PROCESSING", "READY_TO_SHIP", "SHIPPED", "DELIVERED", "CANCELLATION_REQUESTED"],
    completed: ["COMPLETED"],
    cancelled: ["CANCELLED"],
    returns: ["RETURN_REQUESTED", "RETURNED", "REFUND_REQUESTED", "REFUNDED", "DISPUTED"],
  };
  return db.order.findMany({
    where: { buyerId: actor.userId, ...(filter !== "all" ? { status: { in: statusFilter[filter] } } : {}) },
    orderBy: { placedAt: "desc" },
    take: 100,
    include: { vendorOrders: { include: { items: { take: 3 }, vendor: { select: { store: { select: { name: true } } } } } } },
  });
}

export async function getBuyerOrder(actor: Actor, orderId: string) {
  const order = await db.order.findFirst({
    where: { id: orderId, buyerId: actor.userId }, // ownership in the query
    include: {
      payments: { select: { provider: true, status: true, amount: true, createdAt: true } },
      vendorOrders: {
        include: {
          items: { include: { reviews: { select: { id: true, target: true } }, listing: { select: { slug: true, kind: true } } } },
          history: { orderBy: { createdAt: "asc" } },
          vendor: { select: { id: true, store: { select: { name: true, slug: true } } } },
          disputes: { select: { id: true, status: true } },
          refunds: { select: { id: true, amount: true, status: true } },
        },
      },
    },
  });
  if (!order) throw notFound("Order");
  return order;
}

export async function listVendorOrders(actor: Actor, vendorId: string, status?: OrderStatus) {
  assertVendorMember(actor, vendorId);
  return db.vendorOrder.findMany({
    where: { vendorId, ...(status ? { status } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { order: { select: { number: true, placedAt: true, currency: true, paymentMethod: true, buyer: { select: { name: true } } } }, items: { select: { quantity: true, titleSnapshot: true } } },
  });
}

export async function getVendorOrder(actor: Actor, voId: string) {
  const vo = await db.vendorOrder.findUnique({
    where: { id: voId },
    include: {
      order: { select: { id: true, number: true, placedAt: true, currency: true, paymentMethod: true, shippingAddress: true, notes: true, buyer: { select: { id: true, name: true } } } },
      items: true,
      history: { orderBy: { createdAt: "asc" } },
      commission: true,
      refunds: true,
      disputes: { select: { id: true, status: true, reason: true } },
    },
  });
  if (!vo) throw notFound("Order");
  assertVendorMember(actor, vo.vendorId, "order.manage_all");
  return vo;
}

// ---------------------------------------------------------------- returns & disputes

export async function requestReturn(actor: Actor, orderItemId: string, reason: string, details?: string) {
  const item = await db.orderItem.findUnique({ where: { id: orderItemId }, include: { vendorOrder: { include: { order: true } } } });
  if (!item || item.vendorOrder.order.buyerId !== actor.userId) throw notFound("Order item");
  if (!reason.trim()) throw invalid("Tell us why you're returning this item.");
  await db.$transaction(async (tx) => {
    await tx.returnRequest.create({ data: { orderItemId, buyerId: actor.userId, quantity: item.quantity, reason: reason.trim().slice(0, 200), details: details?.slice(0, 1000) } });
    await transitionInternal(tx, item.vendorOrderId, "RETURN_REQUESTED", { actorId: actor.userId, actorRole: "BUYER", note: `Return requested: ${reason.trim().slice(0, 200)}` });
  });
}

export async function openDispute(actor: Actor, voId: string, reason: string, description: string) {
  const { role, vo } = await roleOnVendorOrder(actor, voId);
  if (role !== "BUYER" && role !== "SELLER") throw forbidden("Only the buyer or seller can open a dispute.");
  if (!reason.trim() || description.trim().length < 20) throw invalid("Describe the problem in at least 20 characters.");
  const open = await db.dispute.count({ where: { vendorOrderId: voId, status: { notIn: ["RESOLVED", "CLOSED"] } } });
  if (open) throw invalid("There is already an open dispute for this order.");
  return db.$transaction(async (tx) => {
    const d = await tx.dispute.create({
      data: { vendorOrderId: voId, previousStatus: vo.status, openedById: actor.userId, openedByRole: role, reason: reason.trim().slice(0, 120), description: description.trim().slice(0, 3000), messages: { create: { authorId: actor.userId, body: description.trim().slice(0, 3000) } } },
    });
    await transitionInternal(tx, voId, "DISPUTED", { actorId: actor.userId, actorRole: role, note: `Dispute opened: ${reason}` });
    if (role === "BUYER") await notifyVendor(tx, vo.vendorId, { category: "ORDER", title: "Dispute opened", body: reason, link: `/seller/orders/${voId}` });
    else await notifyUsers(tx, [vo.buyerId], { category: "ORDER", title: "Dispute opened", body: reason, link: `/account/orders/${vo.orderId}` });
    return d;
  });
}

/** Admin: process an approved refund through the gateway and the ledger. */
export async function decideRefund(actor: Actor, refundId: string, approve: boolean, amountMinor?: number) {
  if (!actor.permissions.has("refund.decide")) throw forbidden();
  await db.$transaction(async (tx) => {
    const refund = await tx.refund.findUnique({ where: { id: refundId }, include: { vendorOrder: { include: { order: { include: { payments: true } } } } } });
    if (!refund) throw notFound("Refund");
    if (refund.status !== "REQUESTED") throw invalid("This refund has already been decided.");
    const max = toMinor(refund.vendorOrder.total);
    if (!approve) {
      await tx.refund.update({ where: { id: refundId }, data: { status: "REJECTED", decidedById: actor.userId, decidedAt: new Date() } });
      await audit(tx, { actorId: actor.userId, action: "refund.reject", entityType: "refund", entityId: refundId });
      // Without this the order stays in "Refund requested" and the seller's money stays pending for good.
      if (refund.vendorOrder.status === "REFUND_REQUESTED") await transitionInternal(tx, refund.vendorOrderId, "COMPLETED", { actorId: actor.userId, actorRole: "SYSTEM", note: "Refund declined after review" });
      return;
    }
    const remaining = max - (await processedRefundMinor(tx, refund.vendorOrderId));
    const amount = amountMinor ?? Math.min(toMinor(refund.amount), remaining);
    if (!Number.isInteger(amount) || amount <= 0 || amount > remaining) throw invalid("Refund amount must be between 1 and the amount still refundable for this order.");
    // gateway first (cumulative cap re-checked inside); throws before anything is recorded
    const gw = await executeGatewayRefund(tx, refund.vendorOrder, amount, { idempotencyKey: `refund-${refundId}` });
    const before = { status: refund.status, amount: refund.amount.toString() };
    await tx.refund.update({ where: { id: refundId }, data: { status: "PROCESSED", amount: fromMinor(amount), decidedById: actor.userId, decidedAt: new Date(), processedAt: new Date(), providerRef: gw.providerRef } });
    await recordRefund(tx, refundId, actor.userId);
    if (refund.vendorOrder.status === "REFUND_REQUESTED") await transitionInternal(tx, refund.vendorOrderId, "REFUNDED", { actorId: actor.userId, actorRole: "ADMIN", note: "Refund processed" });
    await audit(tx, { actorId: actor.userId, action: "refund.approve", entityType: "refund", entityId: refundId, before, after: { status: "PROCESSED", amount: fromMinor(amount), providerRef: gw.providerRef, manual: gw.manual } });
  }, GATEWAY_TX);
}

/** Admin: resolve a dispute by refunding the buyer or releasing funds to the seller. */
export async function resolveDispute(actor: Actor, disputeId: string, outcome: "refund" | "release", resolution: string, refundMinor?: number) {
  if (!actor.permissions.has("dispute.resolve")) throw forbidden();
  await db.$transaction(async (tx) => {
    const d = await tx.dispute.findUnique({ where: { id: disputeId }, include: { vendorOrder: true } });
    if (!d) throw notFound("Dispute");
    if (["RESOLVED", "CLOSED"].includes(d.status)) throw invalid("This dispute is already resolved.");
    let resolvedRefundMinor: number | null = null;
    if (outcome === "refund") {
      const remaining = toMinor(d.vendorOrder.total) - (await processedRefundMinor(tx, d.vendorOrderId));
      const amount = refundMinor ?? remaining;
      if (!Number.isInteger(amount) || amount <= 0 || amount > remaining) throw invalid("Invalid refund amount.");
      // gateway first (cumulative cap re-checked inside); throws before anything is recorded
      resolvedRefundMinor = amount;
      const gw = await executeGatewayRefund(tx, d.vendorOrder, amount, { idempotencyKey: `dispute-${disputeId}` });
      const refund = await tx.refund.create({ data: { vendorOrderId: d.vendorOrderId, amount: fromMinor(amount), reason: `Dispute: ${d.reason}`, status: "PROCESSED", decidedById: actor.userId, decidedAt: new Date(), processedAt: new Date(), providerRef: gw.providerRef } });
      await recordRefund(tx, refund.id, actor.userId);
      await transitionInternal(tx, d.vendorOrderId, "REFUNDED", { actorId: actor.userId, actorRole: "ADMIN", note: `Dispute resolved: ${resolution}` });
    } else {
      // Release: a dispute opened before delivery returns to where it was and
      // must not release earnings. Anything later (delivered, completed, a
      // contested return, or legacy rows without previousStatus) completes.
      const prev = d.previousStatus as OrderStatus | null;
      const target: OrderStatus = prev && ["PAID", "CONFIRMED", "PROCESSING", "READY_TO_SHIP", "SHIPPED"].includes(prev) ? prev : "COMPLETED";
      await transitionInternal(tx, d.vendorOrderId, target, { actorId: actor.userId, actorRole: "ADMIN", note: `Dispute resolved: ${resolution}` });
    }
    await tx.dispute.update({ where: { id: disputeId }, data: { status: "RESOLVED", resolution, refundAmount: resolvedRefundMinor !== null ? fromMinor(resolvedRefundMinor) : null, assignedAdminId: actor.userId, resolvedAt: new Date() } });
    await tx.disputeMessage.create({ data: { disputeId, authorId: actor.userId, kind: "STATUS_CHANGE", body: `Resolved (${outcome}): ${resolution}` } });
    await audit(tx, { actorId: actor.userId, action: "dispute.resolve", entityType: "dispute", entityId: disputeId, after: { outcome, resolution, refundMinor } });
  }, GATEWAY_TX);
}

/** Background job: complete orders delivered more than `days` ago (buyer protection window). */
export async function autoCompleteDelivered(days = 7) {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const due = await db.vendorOrder.findMany({ where: { status: "DELIVERED", deliveredAt: { lt: cutoff } }, select: { id: true }, take: 500 });
  for (const vo of due) {
    await db.$transaction((tx) => transitionInternal(tx, vo.id, "COMPLETED", { actorId: null, actorRole: "SYSTEM", note: "Completed automatically after the buyer protection window" })).catch(() => {});
  }
  return due.length;
}
