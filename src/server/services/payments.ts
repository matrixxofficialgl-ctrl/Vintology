import { appUrl } from "@/lib/app-url";
import "server-only";
import { db, type Tx } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { AppError, conflict, forbidden, invalid, notFound } from "@/server/errors";
import { hostedProviderKeys, paymentProvider, paymentsEnabled, PAYMENTS_DISABLED_MESSAGE, registeredProvider, type PaymentProvider } from "@/server/payments";
import { rateLimit } from "@/server/rate-limit";
import { toMinor } from "@/lib/money";
import { Prisma } from "@/generated/prisma/client";
import { transitionInternal } from "./orders";
import { notifyUsers, notifyVendor } from "./notifications";
import { audit } from "./audit";

/**
 * Hosted-gateway payments (Safepay and any future redirect gateway).
 *
 * Rules (spec Part 12):
 *  - An order is marked paid only from an authenticated webhook or a
 *    server-to-server status check — never because the browser came back.
 *  - Webhooks are idempotent: (provider, eventId) is unique in payment_events.
 *  - Every capture is reconciled: the gateway's own record must say CAPTURED
 *    for the exact amount and currency of our payment row.
 *  - Captures go through one function that locks the order row, so duplicate
 *    webhooks, reconciliation and late payments can never double-apply.
 *    Money that arrives for an already-paid or cancelled order is flagged for
 *    a refund (`needsReview`), never silently kept.
 */

export const HOSTED_PAYMENT_WINDOW_MIN = 60;

/** The buyer's money arrived on this attempt, whether or not some of it has been refunded since. */
const moneyReceived = (p: { status: string }) => p.status === "CAPTURED" || p.status === "PARTIALLY_REFUNDED" || p.status === "REFUNDED";

// ------------------------------------------------------------------ starting a payment

/** Creates the provider session for an existing payment row and stores the checkout URL. */
export async function startHostedPayment(provider: PaymentProvider, payment: { id: string; orderId: string; amount: Prisma.Decimal; currency: string }, orderNumber: string) {
  const expiresAt = new Date(Date.now() + HOSTED_PAYMENT_WINDOW_MIN * 60_000);
  try {
    const r = await provider.createPayment({
      orderId: payment.orderId,
      orderNumber,
      amountMinor: toMinor(payment.amount),
      currency: payment.currency,
      attemptId: payment.id,
      returnUrl: `${appUrl()}/checkout/payment/${payment.orderId}`,
      cancelUrl: `${appUrl()}/checkout/payment/${payment.orderId}?cancelled=1`,
    });
    if (r.status !== "PENDING" || !r.redirectUrl || !r.providerRef) {
      await db.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureCode: r.failureCode ?? "gateway_rejected" } });
      return { ok: false as const };
    }
    await db.payment.update({ where: { id: payment.id }, data: { providerRef: r.providerRef, checkoutUrl: r.redirectUrl, expiresAt } });
    return { ok: true as const, redirectUrl: r.redirectUrl };
  } catch (e) {
    console.error(`[payments] ${provider.key} session failed`, e instanceof Error ? e.message : e);
    await db.payment.update({ where: { id: payment.id }, data: { status: "FAILED", failureCode: "gateway_unavailable" } });
    return { ok: false as const };
  }
}

/** Buyer retries a hosted payment for an unpaid order (new attempt, new provider session). */
export async function retryHostedPayment(actor: Actor, orderId: string) {
  if (!paymentsEnabled()) throw new AppError("PAYMENTS_DISABLED", PAYMENTS_DISABLED_MESSAGE, 503);
  await rateLimit("checkout", actor.userId);
  const order = await db.order.findUnique({ where: { id: orderId }, include: { vendorOrders: { select: { status: true } }, payments: true } });
  if (!order || order.buyerId !== actor.userId) throw notFound("Order");
  if (order.payments.some(moneyReceived)) throw conflict("This order is already paid.");
  if (!order.vendorOrders.every((v) => v.status === "PENDING_PAYMENT")) throw invalid("This order can no longer be paid.");
  const provider = paymentProvider(order.paymentMethod);
  if (!provider?.hosted) throw invalid("Online payment isn't available for this order right now.");
  const payment = await db.payment.create({ data: { orderId, provider: provider.key, amount: order.grandTotal, currency: order.currency } });
  const r = await startHostedPayment(provider, payment, order.number);
  if (!r.ok) throw new AppError("PAYMENT_UNAVAILABLE", "We couldn't reach the payment provider. Please try again in a minute.", 503);
  return r.redirectUrl;
}

/** Where /pay/[orderId] may send the buyer: the newest live session, on an allowed host. */
export async function checkoutRedirectFor(actor: Actor, orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { buyerId: true, payments: { where: { status: "PENDING", checkoutUrl: { not: null } }, orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!order || order.buyerId !== actor.userId) return null;
  const p = order.payments[0];
  if (!p?.checkoutUrl || (p.expiresAt && p.expiresAt < new Date())) return null;
  const provider = registeredProvider(p.provider);
  const host = new URL(p.checkoutUrl).hostname;
  return provider?.checkoutHosts?.includes(host) ? p.checkoutUrl : null;
}

// ------------------------------------------------------------------ capture / failure

type CaptureResult = "CAPTURED" | "ALREADY_CAPTURED" | "AMOUNT_MISMATCH" | "DUPLICATE_CHARGE" | "LATE_CAPTURE";

/**
 * The single place where a hosted payment becomes "paid". Idempotent and
 * serialised per order (row lock), so concurrent webhooks/reconciliation are safe.
 */
export async function applyCapture(paymentId: string, verified: { amountMinor: number | null; currency: string | null; providerChargeRef?: string | null }, source: string): Promise<CaptureResult> {
  return db.$transaction(async (tx) => {
    const p0 = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { orderId: true } });
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${p0.orderId} FOR UPDATE`;
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { order: { include: { payments: true, vendorOrders: true } } } });
    if (moneyReceived(payment)) return "ALREADY_CAPTURED"; // a late webhook must not undo a refund

    const order = payment.order;
    if (verified.amountMinor !== toMinor(payment.amount) || (verified.currency ?? "").toUpperCase() !== payment.currency.toUpperCase()) {
      if (payment.failureCode === "amount_mismatch") return "AMOUNT_MISMATCH"; // already flagged; don't reopen what finance resolved
      await tx.payment.update({ where: { id: payment.id }, data: { needsReview: true, failureCode: "amount_mismatch" } });
      await audit(tx, { actorId: null, action: "payment.amount_mismatch", entityType: "payment", entityId: payment.id, before: { expected: toMinor(payment.amount), currency: payment.currency }, after: { ...verified, source } });
      return "AMOUNT_MISMATCH";
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: { status: "CAPTURED", capturedAt: new Date(), failureCode: null, ...(verified.providerChargeRef ? { providerChargeRef: verified.providerChargeRef } : {}) },
    });
    if (order.payments.some((p) => p.id !== payment.id && moneyReceived(p))) {
      await tx.payment.update({ where: { id: payment.id }, data: { needsReview: true, failureCode: "duplicate_charge" } });
      await audit(tx, { actorId: null, action: "payment.duplicate_charge", entityType: "payment", entityId: payment.id, after: { orderId: order.id, source } });
      return "DUPLICATE_CHARGE";
    }
    const unpaid = order.vendorOrders.filter((v) => v.status === "PENDING_PAYMENT");
    if (unpaid.length === 0) {
      await tx.payment.update({ where: { id: payment.id }, data: { needsReview: true, failureCode: "late_capture" } });
      await audit(tx, { actorId: null, action: "payment.late_capture", entityType: "payment", entityId: payment.id, after: { orderId: order.id, source } });
      return "LATE_CAPTURE";
    }
    for (const vo of unpaid) await transitionInternal(tx, vo.id, "PAID", { actorId: null, actorRole: "SYSTEM", note: `Payment confirmed (${payment.provider})` }); // posts the sale to the ledger
    await audit(tx, { actorId: null, action: "payment.captured", entityType: "payment", entityId: payment.id, after: { orderId: order.id, amount: toMinor(payment.amount), source } });
    await notifyUsers(tx, [order.buyerId], { category: "ORDER", title: `Payment received for ${order.number}`, body: "Sellers are preparing your items.", link: `/account/orders/${order.id}`, email: true });
    for (const vo of unpaid) await notifyVendor(tx, vo.vendorId, { category: "ORDER", title: "New paid order", body: `Order ${order.number} has been paid.`, link: `/seller/orders/${vo.id}`, email: true });
    return "CAPTURED";
  });
}

/** A declined/cancelled attempt. The order stays open for a retry until the payment window ends. */
export async function applyFailure(paymentId: string, code: string) {
  await db.payment.updateMany({ where: { id: paymentId, status: "PENDING" }, data: { status: "FAILED", failureCode: code.slice(0, 60) } });
}

/** Server-to-server status check for one attempt (also used when the buyer returns). */
export async function reconcilePayment(paymentId: string) {
  const p = await db.payment.findUnique({ where: { id: paymentId } });
  if (!p || p.status !== "PENDING" || !p.providerRef) return p?.status ?? null;
  const provider = registeredProvider(p.provider);
  if (!provider?.fetchPayment) return p.status;
  await db.payment.update({ where: { id: p.id }, data: { lastCheckedAt: new Date() } });
  const g = await provider.fetchPayment(p.providerRef);
  if (g.state === "CAPTURED") {
    await applyCapture(p.id, g, "reconcile");
    return "CAPTURED";
  }
  if (g.state === "FAILED") await applyFailure(p.id, "gateway_reports_failed");
  return g.state;
}

// ------------------------------------------------------------------ webhooks

export async function handlePaymentWebhook(providerKey: string, rawBody: string, headers: Headers): Promise<{ status: number; body: string }> {
  const provider = registeredProvider(providerKey);
  if (!provider?.verifyWebhook) return { status: 404, body: "Unknown provider" };
  if (rawBody.length > 64_000) return { status: 413, body: "Too large" };
  let ev;
  try {
    ev = await provider.verifyWebhook(rawBody, headers);
  } catch {
    ev = null;
  }
  if (!ev) return { status: 401, body: "Invalid signature" }; // nothing is stored for unauthenticated requests

  let event = await db.paymentEvent.findUnique({ where: { provider_eventId: { provider: provider.key, eventId: ev.eventId } } });
  if (event && (event.status === "PROCESSED" || event.status === "IGNORED")) return { status: 200, body: "Duplicate" };
  if (event) {
    event = await db.paymentEvent.update({ where: { id: event.id }, data: { attempts: { increment: 1 } } });
  } else {
    try {
      event = await db.paymentEvent.create({ data: { provider: provider.key, eventId: ev.eventId, type: ev.type.slice(0, 60), providerRef: ev.providerRef, summary: ev.summary as Prisma.InputJsonValue } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { status: 200, body: "Duplicate" }; // concurrent redelivery
      throw e;
    }
  }

  const done = (status: "PROCESSED" | "IGNORED", paymentId: string | null, error?: string) =>
    db.paymentEvent.update({ where: { id: event.id }, data: { status, paymentId, error: error ?? null, processedAt: new Date() } });

  try {
    // Match by session/tracker ref OR charge/payment-intent ref (Stripe
    // refund/dispute events carry only the latter), plus any ids in summary.
    const summaryIds = [ev.summary.chargeId, ev.summary.paymentIntentId].filter((x): x is string => typeof x === "string" && !!x);
    const candidates = [...new Set([ev.providerRef, ...(ev.providerRefCandidates ?? []), ...summaryIds].filter((x): x is string => !!x))];
    const payment = candidates.length
      ? await db.payment.findFirst({
          where: { provider: provider.key, OR: [{ providerRef: { in: candidates } }, { providerChargeRef: { in: candidates } }] },
          orderBy: { createdAt: "desc" },
        })
      : null;
    if (!payment) {
      if (ev.outcome === "disputed") {
        // A chargeback we cannot match still needs a human: audit + log, no ledger action.
        console.error(`[payments] unmatched dispute webhook ${provider.key}/${ev.eventId}`, ev.summary);
        await audit(db, { actorId: null, action: "payment.dispute_unmatched", entityType: "payment_event", entityId: event.id, after: { type: ev.type, summary: ev.summary } });
      }
      await done("IGNORED", null, "No matching payment");
      return { status: 200, body: "Ignored" };
    }
    if (ev.outcome === "succeeded") {
      // reconcile against the gateway's own record before trusting the event
      const verified = provider.fetchPayment ? await provider.fetchPayment(payment.providerRef!) : { state: "CAPTURED" as const, amountMinor: ev.amountMinor, currency: ev.currency };
      if (verified.state !== "CAPTURED") {
        await done("IGNORED", payment.id, `Gateway reports ${verified.state}`);
        return { status: 200, body: "Ignored" };
      }
      const r = await applyCapture(payment.id, verified, `webhook:${ev.eventId}`);
      await done("PROCESSED", payment.id, r === "CAPTURED" || r === "ALREADY_CAPTURED" ? undefined : r);
    } else if (ev.outcome === "failed") {
      await applyFailure(payment.id, "declined");
      await done("PROCESSED", payment.id);
    } else if (ev.outcome === "disputed") {
      // Chargeback: flag for the evidence process and alert finance. The
      // ledger is deliberately NOT auto-reversed — dispute outcomes (won /
      // lost / refunded) are decided by a human with the gateway evidence.
      await db.$transaction(async (tx) => {
        await tx.payment.update({ where: { id: payment.id }, data: { needsReview: true, failureCode: "charge_disputed" } });
        await audit(tx, { actorId: null, action: "payment.disputed", entityType: "payment", entityId: payment.id, after: { type: ev.type, orderId: payment.orderId, summary: ev.summary } });
        const admins = await tx.user.findMany({
          where: { status: "ACTIVE", deletedAt: null, roles: { some: { role: { permissions: { some: { permission: { key: { in: ["finance.view", "refund.decide"] } } } } } } } },
          select: { id: true },
        });
        await notifyUsers(tx, admins.map((a) => a.id), {
          category: "PAYMENT",
          title: ev.type.endsWith(".closed") ? "Payment dispute (chargeback) closed" : "Payment dispute (chargeback) needs review",
          body: `A ${provider.key} dispute (${ev.type}) needs evidence/review. Payment ${payment.id} is flagged in Admin → Payments; the ledger has not been changed automatically.`,
          link: "/admin/payments",
          email: true,
        });
      });
      await done("PROCESSED", payment.id, ev.type);
    } else if (ev.outcome === "refunded") {
      // Our own refunds are recorded in the ledger before the webhook arrives.
      // If the gateway's cumulative refunded amount exceeds what we recorded,
      // someone refunded outside the admin (e.g. gateway dashboard): flag it
      // so finance reconciles the ledger instead of silently drifting.
      const gatewayRefunded = typeof ev.summary.amountRefunded === "number" ? ev.summary.amountRefunded : null;
      let external = false;
      if (gatewayRefunded !== null) {
        const agg = await db.refund.aggregate({ where: { status: "PROCESSED", vendorOrder: { orderId: payment.orderId } }, _sum: { amount: true } });
        external = gatewayRefunded > toMinor(agg._sum.amount ?? 0);
      }
      if (external) {
        await db.$transaction(async (tx) => {
          await tx.payment.update({ where: { id: payment.id }, data: { needsReview: true, failureCode: "external_refund" } });
          await audit(tx, { actorId: null, action: "payment.external_refund", entityType: "payment", entityId: payment.id, after: { orderId: payment.orderId, gatewayRefundedMinor: gatewayRefunded, summary: ev.summary } });
        });
        await done("PROCESSED", payment.id, "External refund flagged for review");
      } else {
        await done("IGNORED", payment.id, "Refund notice");
      }
    } else {
      await done("IGNORED", payment.id, "Unhandled event type");
    }
    return { status: 200, body: "OK" };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[payments] webhook ${provider.key}/${ev.eventId} failed`, msg);
    await db.paymentEvent.update({ where: { id: event.id }, data: { status: "FAILED", error: msg.slice(0, 500) } });
    return { status: 500, body: "Retry later" }; // the provider redelivers; the inbox makes it safe
  }
}

// ------------------------------------------------------------------ scheduled jobs

/** Catches missed webhooks: asks the gateway about attempts that have been pending a while. */
export async function reconcilePendingPayments(limit = 20) {
  const now = Date.now();
  const due = await db.payment.findMany({
    where: { status: "PENDING", providerRef: { not: null }, checkoutUrl: { not: null }, createdAt: { lt: new Date(now - 2 * 60_000) }, OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now - 5 * 60_000) } }] },
    orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
    take: limit,
    select: { id: true },
  });
  let captured = 0;
  for (const p of due) {
    try {
      if ((await reconcilePayment(p.id)) === "CAPTURED") captured++;
    } catch (e) {
      console.error("[payments] reconcile failed", p.id, e instanceof Error ? e.message : e);
    }
  }
  if (captured) console.info(`[payments] reconciliation captured ${captured} missed payment(s)`);
  return due.length;
}

/** Releases stock held by hosted-payment orders nobody paid within the window. */
export async function expireUnpaidOrders(limit = 20) {
  const cutoff = new Date();
  const orders = await db.order.findMany({
    where: {
      paymentMethod: { in: hostedProviderKeys() },
      placedAt: { lt: new Date(cutoff.getTime() - HOSTED_PAYMENT_WINDOW_MIN * 60_000) },
      vendorOrders: { every: { status: "PENDING_PAYMENT" } },
      // no successful payment and no attempt still inside its window
      payments: { none: { OR: [{ status: "CAPTURED" }, { status: "PENDING", expiresAt: { gte: cutoff } }] } },
    },
    orderBy: { placedAt: "asc" },
    take: limit,
    include: { payments: true, vendorOrders: { select: { id: true } } },
  });
  let expired = 0;
  for (const o of orders) {
    // last word from the gateway before giving the stock back
    let paid = false;
    for (const p of o.payments.filter((x) => x.status === "PENDING")) {
      try {
        if ((await reconcilePayment(p.id)) === "CAPTURED") paid = true;
      } catch {
        paid = true; // gateway unreachable: don't cancel on uncertainty, try next run
      }
    }
    if (paid) continue;
    await db.$transaction(async (tx: Tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${o.id} FOR UPDATE`;
      if (await tx.payment.count({ where: { orderId: o.id, status: "CAPTURED" } })) return;
      await tx.payment.updateMany({ where: { orderId: o.id, status: "PENDING" }, data: { status: "FAILED", failureCode: "expired" } });
      for (const vo of o.vendorOrders) {
        const cur = await tx.vendorOrder.findUnique({ where: { id: vo.id }, select: { status: true } });
        if (cur?.status === "PENDING_PAYMENT") await transitionInternal(tx, vo.id, "CANCELLED", { actorId: null, actorRole: "SYSTEM", note: "Payment not completed in time" });
      }
      await notifyUsers(tx, [o.buyerId], { category: "ORDER", title: `Order ${o.number} cancelled`, body: "We didn't receive your payment in time, so the items went back on sale. No money was taken.", link: `/account/orders/${o.id}` });
    });
    expired++;
  }
  return expired;
}

// ------------------------------------------------------------------ buyer + admin views

export async function paymentStatusForBuyer(actor: Actor, orderId: string, opts: { reconcile?: boolean } = {}) {
  const load = () => db.order.findUnique({ where: { id: orderId }, include: { payments: { orderBy: { createdAt: "desc" } }, vendorOrders: { select: { status: true } } } });
  let order = await load();
  if (!order || order.buyerId !== actor.userId) throw notFound("Order");
  const first = order.payments[0];
  if (opts.reconcile && first?.status === "PENDING" && first.providerRef && (!first.lastCheckedAt || Date.now() - first.lastCheckedAt.getTime() > 8_000)) {
    try {
      await reconcilePayment(first.id);
      order = (await load()) ?? order; // the check may have just marked it paid
    } catch (e) {
      console.error("[payments] buyer-side status check failed", e instanceof Error ? e.message : e);
    }
  }
  const latest = order.payments[0];
  const received = order.payments.some(moneyReceived);
  const cancelled = order.vendorOrders.every((v) => v.status === "CANCELLED");
  const paid = received && !cancelled;
  const live = !!latest && latest.status === "PENDING" && !!latest.checkoutUrl && (!latest.expiresAt || latest.expiresAt > new Date());
  const provider = registeredProvider(order.paymentMethod);
  return {
    order: { id: order.id, number: order.number, grandTotal: order.grandTotal, currency: order.currency, paymentMethod: order.paymentMethod },
    providerLabel: provider?.label ?? order.paymentMethod,
    state: paid ? ("PAID" as const) : cancelled ? ("CANCELLED" as const) : live ? ("WAITING" as const) : ("RETRY" as const),
    canRetry: paymentsEnabled() && !received && !cancelled && !!paymentProvider(order.paymentMethod)?.hosted,
    /** money arrived after the order was cancelled: finance refunds it (flagged for review) */
    refundDue: cancelled && order.payments.some((p) => p.status === "CAPTURED"),
    expiresAt: latest?.expiresAt ?? null,
  };
}

export async function paymentsOverview(actor: Actor) {
  requirePermission(actor, "finance.view");
  const [review, events, pending, failedEvents] = await Promise.all([
    db.payment.findMany({ where: { needsReview: true }, orderBy: { updatedAt: "desc" }, take: 50, include: { order: { select: { id: true, number: true } } } }),
    db.paymentEvent.findMany({ orderBy: { receivedAt: "desc" }, take: 30 }),
    db.payment.count({ where: { status: "PENDING", checkoutUrl: { not: null } } }),
    db.paymentEvent.count({ where: { status: "FAILED" } }),
  ]);
  const gateways = ["safepay", "stripe"].map((k) => {
    const p = registeredProvider(k);
    return { key: k, label: p?.label ?? k, configured: !!p?.isAvailable?.(), webhookUrl: `${appUrl()}/api/payments/webhook/${k}` };
  });
  return { review, events, pending, failedEvents, gateways };
}

/** Finance marks a flagged payment as handled (e.g. refunded in the gateway dashboard). */
export async function resolvePaymentReview(actor: Actor, paymentId: string, note: string) {
  requirePermission(actor, "refund.decide");
  if (note.trim().length < 10) throw invalid("Describe what was done (at least 10 characters).");
  await db.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!p) throw notFound("Payment");
    if (!p.needsReview) throw forbidden("This payment isn't flagged.");
    await tx.payment.update({ where: { id: paymentId }, data: { needsReview: false } });
    await audit(tx, { actorId: actor.userId, action: "payment.review_resolved", entityType: "payment", entityId: paymentId, before: { failureCode: p.failureCode }, after: { note: note.trim().slice(0, 500) } });
  });
}
