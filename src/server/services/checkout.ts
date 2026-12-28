import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db, type Tx } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { AppError, conflict, invalid } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { fromMinor, toMinor } from "@/lib/money";
import { DELIVERY_METHODS, type DeliveryMethod } from "@/domain/pricing";
import { paymentProvider, paymentsEnabled, PAYMENTS_DISABLED_MESSAGE, providerSupportsCurrency } from "@/server/payments";
import { HOSTED_PAYMENT_WINDOW_MIN, startHostedPayment } from "./payments";
import { recordEvent } from "./analytics";
import { priceCart } from "./cart";
import { computeVendorOrderCommission, recordSale } from "./ledger";
import { notifyUsers, notifyVendor } from "./notifications";
import { transitionInternal } from "./orders";
import type { Prisma } from "@/generated/prisma/client";

export const addressInput = z.object({
  fullName: z.string().trim().min(2).max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number."),
  line1: z.string().trim().min(3).max(120),
  line2: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2).max(60),
  region: z.string().trim().max(60).optional(),
  postalCode: z.string().trim().max(12).optional(),
  country: z.string().trim().length(2).default("PK"),
});

export const checkoutInput = z.object({
  addressId: z.string().optional(),
  newAddress: addressInput.optional(),
  saveAddress: z.boolean().default(true),
  billingSameAsShipping: z.boolean().default(true),
  billingAddress: addressInput.optional(),
  delivery: z.record(z.string(), z.enum(Object.keys(DELIVERY_METHODS) as [DeliveryMethod, ...DeliveryMethod[]])).default({}),
  paymentMethod: z.string().min(1, "Choose a payment method."),
  paymentToken: z.string().max(200).optional(),
  acceptTerms: z.literal(true, { message: "Please accept the terms to place your order." }),
  idempotencyKey: z.string().min(16).max(64),
  notes: z.string().trim().max(500).optional(),
});
export type CheckoutInput = z.infer<typeof checkoutInput>;

function orderNumber() {
  return `VT-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

async function resolveAddress(tx: Tx, actor: Actor, input: CheckoutInput) {
  if (input.addressId) {
    const a = await tx.address.findFirst({ where: { id: input.addressId, userId: actor.userId } }); // ownership
    if (!a) throw invalid("Choose a delivery address.");
    const { fullName, phone, line1, line2, city, region, postalCode, country } = a;
    return { fullName, phone, line1, line2, city, region, postalCode, country };
  }
  if (!input.newAddress) throw invalid("Add a delivery address.");
  if (input.saveAddress) {
    const count = await tx.address.count({ where: { userId: actor.userId } });
    await tx.address.create({ data: { ...input.newAddress, userId: actor.userId, isDefault: count === 0 } });
  }
  return input.newAddress;
}

/**
 * Place an order for everything purchasable in the actor's cart.
 * All prices, discounts, shipping and commissions are recomputed here.
 */
export async function placeOrder(actor: Actor, raw: unknown) {
  requirePermission(actor, "order.place");
  const input = checkoutInput.parse(raw);
  await rateLimit("checkout", actor.userId);
  const provider = paymentProvider(input.paymentMethod);
  if (!provider) throw invalid("Choose a valid payment method.");

  // idempotency: a retried submit returns the original order
  const dup = await db.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (dup) {
    if (dup.buyerId !== actor.userId) throw conflict("Duplicate request.");
    return { orderId: dup.id, number: dup.number, instructions: undefined as string | undefined, next: provider.hosted ? `/checkout/payment/${dup.id}` : `/order/${dup.id}/confirmation` };
  }

  // Kill-switch / launch gate: no new orders while payments are off. Checked
  // after the idempotency lookup so a retry of an existing order still
  // returns that order instead of an error.
  if (!paymentsEnabled()) throw new AppError("PAYMENTS_DISABLED", PAYMENTS_DISABLED_MESSAGE, 503);

  const placed = await db.$transaction(
    async (tx) => {
      const cart = await priceCart(tx, actor.userId, input.delivery);
      if (!providerSupportsCurrency(provider, cart.currency)) throw invalid(`That payment method cannot charge ${cart.currency}. Choose another method.`);
      const lines = cart.groups.flatMap((g) => g.lines);
      if (lines.length === 0) throw invalid("Your cart is empty.");
      if (cart.hasIssues) throw invalid("Some items in your cart need attention. Review your cart and try again.");

      const shipping = await resolveAddress(tx, actor, input);
      const billing = input.billingSameAsShipping ? shipping : (input.billingAddress ?? shipping);

      // reserve stock atomically (conditional decrement — no overselling)
      for (const l of lines) {
        const r = await tx.listingVariant.updateMany({ where: { id: l.variantId, isActive: true, stock: { gte: l.quantity } }, data: { stock: { decrement: l.quantity } } });
        if (r.count !== 1) throw conflict(`“${l.title}” just sold out. Please review your cart.`);
      }
      // consume negotiated prices: single use, buyer-bound, still valid
      const now = new Date();
      for (const l of lines.filter((x) => x.offerId)) {
        const r = await tx.offer.updateMany({
          where: { id: l.offerId!, buyerId: actor.userId, status: "ACCEPTED", checkoutExpiresAt: { gte: now } },
          data: { status: "CONVERTED", closedAt: now, version: { increment: 1 } },
        });
        if (r.count !== 1) throw conflict("A negotiated price in your cart is no longer valid.");
        await tx.offerEvent.create({ data: { offerId: l.offerId!, actorId: actor.userId, actorRole: "BUYER", action: "CONVERT", newAmount: fromMinor(l.unitMinor) } });
      }

      const order = await tx.order.create({
        data: {
          number: orderNumber(),
          buyerId: actor.userId,
          status: "PENDING_PAYMENT",
          subtotal: fromMinor(cart.subtotalMinor),
          shippingTotal: fromMinor(cart.shippingMinor),
          discountTotal: fromMinor(cart.discountMinor),
          taxTotal: fromMinor(cart.taxMinor),
          grandTotal: fromMinor(cart.grandTotalMinor),
          currency: cart.currency,
          shippingAddress: shipping as Prisma.InputJsonValue,
          billingAddress: billing as Prisma.InputJsonValue,
          paymentMethod: provider.key,
          notes: input.notes,
          idempotencyKey: input.idempotencyKey,
        },
      });

      for (const g of cart.groups) {
        if (g.lines.length === 0) continue;
        const { amountMinor: commission, rule } = await computeVendorOrderCommission(
          tx,
          g.vendorId,
          g.lines.map((l) => ({ categoryId: l.categoryId, kind: l.kind, lineMinor: l.lineMinor })),
          g.commissionBaseMinor,
        );
        const earnings = g.commissionBaseMinor + g.shippingMinor - commission;
        const vo = await tx.vendorOrder.create({
          data: {
            orderId: order.id,
            vendorId: g.vendorId,
            status: "PENDING_PAYMENT",
            deliveryMethod: g.deliveryMethod,
            subtotal: fromMinor(g.subtotalMinor),
            shipping: fromMinor(g.shippingMinor),
            discount: fromMinor(g.vendorDiscountMinor + g.platformDiscountMinor),
            total: fromMinor(g.totalMinor),
            commissionAmount: fromMinor(commission),
            sellerEarnings: fromMinor(earnings),
            items: {
              create: g.lines.map((l) => ({
                listingId: l.listingId,
                variantId: l.variantId,
                titleSnapshot: l.title,
                variantName: l.variantName,
                imageUrl: l.imageUrl,
                unitPrice: fromMinor(l.unitMinor),
                quantity: l.quantity,
                lineTotal: fromMinor(l.lineMinor),
                offerId: l.offerId,
              })),
            },
            commission: {
              create: { ruleId: rule?.id ?? null, ruleSnapshot: (rule ?? { scope: "NONE" }) as unknown as Prisma.InputJsonValue, baseAmount: fromMinor(g.commissionBaseMinor), amount: fromMinor(commission) },
            },
            history: { create: { toStatus: "PENDING_PAYMENT", actorId: actor.userId, actorRole: "BUYER", note: "Order placed" } },
          },
        });
        for (const l of g.lines) {
          await tx.inventoryMovement.create({ data: { variantId: l.variantId, delta: -l.quantity, reason: "ORDER", refType: "vendor_order", refId: vo.id, actorId: actor.userId } });
        }
      }

      // listings whose stock is now exhausted
      const listingIds = [...new Set(lines.map((l) => l.listingId))];
      for (const id of listingIds) {
        const left = await tx.listingVariant.aggregate({ where: { listingId: id, isActive: true }, _sum: { stock: true } });
        if ((left._sum.stock ?? 0) <= 0) {
          const l = await tx.listing.findUniqueOrThrow({ where: { id }, select: { kind: true } });
          await tx.listing.update({ where: { id }, data: { status: l.kind === "CLASSIFIED" ? "SOLD" : "OUT_OF_STOCK" } });
        }
      }

      // coupons
      for (const code of cart.appliedCoupons) {
        const c = await tx.coupon.findUniqueOrThrow({ where: { code } });
        const amount = c.scope === "PLATFORM"
          ? cart.groupsTotals.reduce((s, g) => s + g.platformDiscountMinor, 0)
          : (cart.groupsTotals.find((g) => g.vendorId === c.vendorId)?.vendorDiscountMinor ?? 0);
        if (amount === 0) continue; // e.g. below the minimum spend: the buyer keeps the coupon
        const r = await tx.coupon.updateMany({ where: { id: c.id, OR: [{ usageLimit: null }, { usedCount: { lt: c.usageLimit ?? 0 } }] }, data: { usedCount: { increment: 1 } } });
        if (r.count !== 1) throw conflict(`Coupon ${code} has just run out.`);
        await tx.couponRedemption.create({ data: { couponId: c.id, userId: actor.userId, orderId: order.id, amount: fromMinor(amount) } });
      }

      await tx.cartItem.deleteMany({ where: { id: { in: lines.map((l) => l.itemId) } } });
      await tx.cart.update({ where: { id: cart.cartId }, data: { couponCodes: [] } });
      const payment = await tx.payment.create({ data: { orderId: order.id, provider: provider.key, amount: order.grandTotal, currency: order.currency } });
      return { order, paymentId: payment.id, vendorIds: cart.groups.map((g) => g.vendorId) };
    },
    { timeout: 30_000 },
  );

  await recordEvent("order_placed", placed.vendorIds);

  // Hosted gateways: the buyer pays on the provider's page. Stock stays reserved
  // for the payment window; the order becomes PAID only via a verified webhook or
  // a server-side status check (services/payments.ts), never via the redirect.
  if (provider.hosted) {
    const payment = await db.payment.findUniqueOrThrow({ where: { id: placed.paymentId } });
    const started = await startHostedPayment(provider, payment, placed.order.number);
    await notifyUsers(db, [actor.userId], {
      category: "ORDER",
      title: `Order ${placed.order.number} is waiting for payment`,
      body: `Complete your payment within ${HOSTED_PAYMENT_WINDOW_MIN} minutes, or the items go back on sale.`,
      link: `/checkout/payment/${placed.order.id}`,
    });
    return { orderId: placed.order.id, number: placed.order.number, instructions: undefined as string | undefined, next: started.ok ? `/pay/${placed.order.id}` : `/checkout/payment/${placed.order.id}` };
  }

  // Payment happens outside the DB transaction (no network calls holding locks).
  const result = await provider.createPayment({
    orderId: placed.order.id,
    orderNumber: placed.order.number,
    amountMinor: toMinor(placed.order.grandTotal),
    currency: placed.order.currency,
    paymentToken: input.paymentToken,
  });

  if (result.status === "FAILED") {
    await db.$transaction(async (tx) => {
      await tx.payment.update({ where: { id: placed.paymentId }, data: { status: "FAILED", failureCode: result.failureCode } });
      const vos = await tx.vendorOrder.findMany({ where: { orderId: placed.order.id } });
      for (const vo of vos) await transitionInternal(tx, vo.id, "CANCELLED", { actorId: null, actorRole: "SYSTEM", note: "Payment failed" });
    });
    throw new AppError("PAYMENT_FAILED", "Your payment was declined. No money was taken — please try another method.", 402);
  }

  await db.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: placed.paymentId }, data: { status: result.status === "CAPTURED" ? "CAPTURED" : result.status === "AUTHORIZED" ? "AUTHORIZED" : "PENDING", providerRef: result.providerRef } });
    const vos = await tx.vendorOrder.findMany({ where: { orderId: placed.order.id } });
    if (result.status === "CAPTURED") {
      for (const vo of vos) {
        await transitionInternal(tx, vo.id, "PAID", { actorId: null, actorRole: "SYSTEM", note: "Payment captured" });
        await recordSale(tx, vo.id);
      }
    }
    await notifyUsers(tx, [actor.userId], {
      category: "ORDER",
      title: `Order ${placed.order.number} placed`,
      body: result.status === "CAPTURED" ? "Payment received. Sellers are preparing your items." : (result.instructions ?? "We've received your order."),
      link: `/account/orders/${placed.order.id}`,
      email: true,
    });
    for (const vo of vos) {
      await notifyVendor(tx, vo.vendorId, { category: "ORDER", title: "New order", body: `Order ${placed.order.number} — ${provider.label}.`, link: `/seller/orders/${vo.id}`, email: true });
    }
  });

  return { orderId: placed.order.id, number: placed.order.number, instructions: result.instructions, next: `/order/${placed.order.id}/confirmation` };
}
