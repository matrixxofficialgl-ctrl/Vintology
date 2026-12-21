import "server-only";
import { db, type Tx } from "@/server/db";
import { assertVendorMember, type Actor } from "@/server/auth/actor";
import { AppError, forbidden, invalid, notFound } from "@/server/errors";
import { aggregateOrderStatus, canTransition, canTransitionWithPayment, ORDER_STATUS_LABEL, RESTOCK_ON_CANCEL, type OrderActor, type OrderStatus } from "@/domain/order-state";
import { fromMinor, toMinor } from "@/lib/money";
import { registeredProvider } from "@/server/payments";
import { recordRefund, recordSale, releaseEarnings } from "./ledger";
import { notifyUsers, notifyVendor } from "./notifications";
import { audit } from "./audit";

interface TransitionMeta {
  actorId: string | null;
  actorRole: OrderActor;
  note?: string;
  trackingNumber?: string;
  carrier?: string;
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
      const refund = await tx.refund.create({ data: { vendorOrderId: vo.id, amount: vo.total, reason: "Order cancelled", status: "PROCESSED", decidedById: meta.actorId, decidedAt: new Date(), processedAt: new Date() } });
      await recordRefund(tx, refund.id, meta.actorId);
    }
  }
  if (to === "PAID") await recordSale(tx, vo.id, meta.actorId);
  if (to === "DELIVERED" && vo.order.paymentMethod === "cod") await recordSale(tx, vo.id, meta.actorId); // cash collected
  if (to === "COMPLETED") {
    await releaseEarnings(tx, vo.id);
    await tx.vendor.update({ where: { id: vo.vendorId }, data: { salesCount: { increment: 1 } } });
    for (const it of vo.items) await tx.listing.update({ where: { id: it.listingId }, data: { salesCount: { increment: it.quantity } } });
  }
  if (to === "RETURNED") {
    // goods back with the seller → restock and open a refund request for admin approval
    for (const it of vo.items) {
      await tx.listingVariant.update({ where: { id: it.variantId }, data: { stock: { increment: it.quantity } } });
      await tx.inventoryMovement.create({ data: { variantId: it.variantId, delta: it.quantity, reason: "RETURN", refType: "vendor_order", refId: vo.id, actorId: meta.actorId } });
    }
    await tx.vendorOrder.update({ where: { id: vo.id }, data: { status: "REFUND_REQUESTED" } });
    await tx.orderStatusHistory.create({ data: { vendorOrderId: vo.id, fromStatus: "RETURNED", toStatus: "REFUND_REQUESTED", actorRole: "SYSTEM", note: "Refund requested automatically after return" } });
    await tx.refund.create({ data: { vendorOrderId: vo.id, amount: vo.total, reason: "Item returned" } });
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

/** Work out which role the actor holds on this vendor order (or reject). */
async function roleOnVendorOrder(actor: Actor, voId: string): Promise<{ role: OrderActor; vo: { id: string; vendorId: string; orderId: string; buyerId: string } }> {
  const vo = await db.vendorOrder.findUnique({ where: { id: voId }, select: { id: true, vendorId: true, orderId: true, order: { select: { buyerId: true } } } });
  if (!vo) throw notFound("Order");
  const flat = { id: vo.id, vendorId: vo.vendorId, orderId: vo.orderId, buyerId: vo.order.buyerId };
  if (actor.permissions.has("order.manage_all")) return { role: "ADMIN", vo: flat };
  if (vo.order.buyerId === actor.userId) return { role: "BUYER", vo: flat };
  if (actor.vendorIds.includes(vo.vendorId) && actor.permissions.has("vendor.orders")) return { role: "SELLER", vo: flat };
  throw notFound("Order"); // never reveal other parties' orders
}

export async function transitionVendorOrder(actor: Actor, voId: string, to: OrderStatus, opts: { note?: string; trackingNumber?: string; carrier?: string } = {}) {
  const { role } = await roleOnVendorOrder(actor, voId);
  if (to === "SHIPPED" && role === "SELLER" && !opts.trackingNumber?.trim()) {
    const vo = await db.vendorOrder.findUniqueOrThrow({ where: { id: voId }, select: { deliveryMethod: true } });
    if (vo.deliveryMethod !== "COLLECTION") throw invalid("Add a tracking number before marking as shipped.");
  }
  await db.$transaction(async (tx) => {
    await transitionInternal(tx, voId, to, { actorId: actor.userId, actorRole: role, ...opts });
    if (role === "ADMIN") await audit(tx, { actorId: actor.userId, action: "order.transition", entityType: "vendor_order", entityId: voId, after: { to, note: opts.note } });
  });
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
    include: { order: { select: { number: true, placedAt: true, paymentMethod: true, buyer: { select: { name: true } } } }, items: { select: { quantity: true, titleSnapshot: true } } },
  });
}

export async function getVendorOrder(actor: Actor, voId: string) {
  const vo = await db.vendorOrder.findUnique({
    where: { id: voId },
    include: {
      order: { select: { id: true, number: true, placedAt: true, paymentMethod: true, shippingAddress: true, notes: true, buyer: { select: { id: true, name: true } } } },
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
      data: { vendorOrderId: voId, openedById: actor.userId, openedByRole: role, reason: reason.trim().slice(0, 120), description: description.trim().slice(0, 3000), messages: { create: { authorId: actor.userId, body: description.trim().slice(0, 3000) } } },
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
      return;
    }
    const amount = amountMinor ?? max;
    if (!Number.isInteger(amount) || amount <= 0 || amount > max) throw invalid("Refund amount must be between 1 and the amount paid.");
    // refund against the attempt that actually took the money (hosted orders can have several attempts)
    const pays = refund.vendorOrder.order.payments;
    const payment = pays.find((p) => p.status === "CAPTURED" || p.status === "PARTIALLY_REFUNDED") ?? pays[0];
    const gw = registeredProvider(payment?.provider ?? "cod");
    const res = gw ? await gw.refund(payment?.providerRef ?? null, amount) : { ok: true, ref: null };
    if (!res.ok) throw new AppError("REFUND_FAILED", "The payment provider rejected the refund.", 502);
    const before = { status: refund.status, amount: refund.amount.toString() };
    await tx.refund.update({ where: { id: refundId }, data: { status: "PROCESSED", amount: fromMinor(amount), decidedById: actor.userId, decidedAt: new Date(), processedAt: new Date() } });
    await recordRefund(tx, refundId, actor.userId);
    if (refund.vendorOrder.status === "REFUND_REQUESTED") await transitionInternal(tx, refund.vendorOrderId, "REFUNDED", { actorId: actor.userId, actorRole: "ADMIN", note: "Refund processed" });
    await audit(tx, { actorId: actor.userId, action: "refund.approve", entityType: "refund", entityId: refundId, before, after: { status: "PROCESSED", amount: fromMinor(amount) } });
  });
}

/** Admin: resolve a dispute by refunding the buyer or releasing funds to the seller. */
export async function resolveDispute(actor: Actor, disputeId: string, outcome: "refund" | "release", resolution: string, refundMinor?: number) {
  if (!actor.permissions.has("dispute.resolve")) throw forbidden();
  await db.$transaction(async (tx) => {
    const d = await tx.dispute.findUnique({ where: { id: disputeId }, include: { vendorOrder: true } });
    if (!d) throw notFound("Dispute");
    if (["RESOLVED", "CLOSED"].includes(d.status)) throw invalid("This dispute is already resolved.");
    if (outcome === "refund") {
      const amount = refundMinor ?? toMinor(d.vendorOrder.total);
      if (amount <= 0 || amount > toMinor(d.vendorOrder.total)) throw invalid("Invalid refund amount.");
      const refund = await tx.refund.create({ data: { vendorOrderId: d.vendorOrderId, amount: fromMinor(amount), reason: `Dispute: ${d.reason}`, status: "PROCESSED", decidedById: actor.userId, decidedAt: new Date(), processedAt: new Date() } });
      await recordRefund(tx, refund.id, actor.userId);
      await transitionInternal(tx, d.vendorOrderId, "REFUNDED", { actorId: actor.userId, actorRole: "ADMIN", note: `Dispute resolved: ${resolution}` });
    } else {
      await transitionInternal(tx, d.vendorOrderId, "COMPLETED", { actorId: actor.userId, actorRole: "ADMIN", note: `Dispute resolved: ${resolution}` });
    }
    await tx.dispute.update({ where: { id: disputeId }, data: { status: "RESOLVED", resolution, refundAmount: outcome === "refund" ? fromMinor(refundMinor ?? toMinor(d.vendorOrder.total)) : null, assignedAdminId: actor.userId, resolvedAt: new Date() } });
    await tx.disputeMessage.create({ data: { disputeId, authorId: actor.userId, kind: "STATUS_CHANGE", body: `Resolved (${outcome}): ${resolution}` } });
    await audit(tx, { actorId: actor.userId, action: "dispute.resolve", entityType: "dispute", entityId: disputeId, after: { outcome, resolution, refundMinor } });
  });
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
