import "server-only";
import { db, type DbOrTx } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, forbidden, invalid, notFound } from "@/server/errors";
import { canCheckoutAtAgreedPrice } from "@/domain/bargain";
import { computeTotals, deliveryFeeMinor, freeShippingThresholdMinor, resolveUnitPrice, type CouponInput, type DeliveryMethod } from "@/domain/pricing";
import { toMinor } from "@/lib/money";
import { recordEvent } from "./analytics";
import { rateLimit } from "@/server/rate-limit";

const MAX_QTY = 20;

export async function getOrCreateCart(tx: DbOrTx, userId: string) {
  return (await tx.cart.findUnique({ where: { userId } })) ?? tx.cart.create({ data: { userId } });
}

const purchasableListing = { deletedAt: null, vendor: { status: "APPROVED" as const } };

export async function addToCart(actor: Actor, variantId: string, quantity = 1) {
  requirePermission(actor, "order.place");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) throw invalid(`Quantity must be between 1 and ${MAX_QTY}.`);
  const variant = await db.listingVariant.findFirst({ where: { id: variantId, isActive: true, listing: purchasableListing }, include: { listing: true } });
  if (!variant || variant.listing.status !== "ACTIVE") throw notFound("Item");
  if (variant.listing.kind === "SERVICE") throw invalid("Services are booked with “Request Service”.");
  if (actor.vendorIds.includes(variant.listing.vendorId)) throw forbidden("You can't buy your own listing.");
  const cart = await getOrCreateCart(db, actor.userId);
  const existing = await db.cartItem.findFirst({ where: { cartId: cart.id, variantId, offerId: null } });
  const newQty = (existing?.quantity ?? 0) + quantity;
  if (newQty > variant.stock) throw invalid(variant.stock === 0 ? "This item is out of stock." : `Only ${variant.stock} left in stock.`);
  if (existing) await db.cartItem.update({ where: { id: existing.id }, data: { quantity: Math.min(newQty, MAX_QTY), savedForLater: false } });
  else await db.cartItem.create({ data: { cartId: cart.id, variantId, quantity } });
  await recordEvent("add_to_cart", [variant.listing.vendorId]);
}

/** Adds an accepted bargain to the cart at its locked, buyer-specific price. */
export async function addOfferToCart(actor: Actor, offerId: string) {
  requirePermission(actor, "order.place");
  const offer = await db.offer.findUnique({ where: { id: offerId } });
  // only the buyer who negotiated it may use it
  if (!offer || offer.buyerId !== actor.userId) throw notFound("Offer");
  if (!canCheckoutAtAgreedPrice(offer, actor.userId, new Date())) throw invalid("This agreed price is no longer available.");
  const cart = await getOrCreateCart(db, actor.userId);
  const existing = await db.cartItem.findUnique({ where: { offerId } });
  if (existing) {
    if (existing.cartId !== cart.id) throw conflict("This offer is already in use.");
    await db.cartItem.update({ where: { id: existing.id }, data: { savedForLater: false } });
    return;
  }
  await db.cartItem.create({ data: { cartId: cart.id, variantId: offer.variantId, quantity: offer.quantity, offerId } });
}

async function ownItem(actor: Actor, itemId: string) {
  const item = await db.cartItem.findFirst({ where: { id: itemId, cart: { userId: actor.userId } }, include: { variant: true } });
  if (!item) throw notFound("Cart item");
  return item;
}

export async function updateCartQuantity(actor: Actor, itemId: string, quantity: number) {
  const item = await ownItem(actor, itemId);
  if (item.offerId) throw invalid("The quantity of a negotiated item is fixed by the agreement.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) throw invalid(`Quantity must be between 1 and ${MAX_QTY}.`);
  if (quantity > item.variant.stock) throw invalid(`Only ${item.variant.stock} left in stock.`);
  await db.cartItem.update({ where: { id: itemId }, data: { quantity } });
}

export async function changeCartVariant(actor: Actor, itemId: string, variantId: string) {
  const item = await ownItem(actor, itemId);
  if (item.offerId) throw invalid("The option of a negotiated item can't be changed.");
  const v = await db.listingVariant.findFirst({ where: { id: variantId, listingId: item.variant.listingId, isActive: true } });
  if (!v) throw invalid("Option not available.");
  await db.cartItem.update({ where: { id: itemId }, data: { variantId } });
}

export async function removeCartItem(actor: Actor, itemId: string) {
  await ownItem(actor, itemId);
  await db.cartItem.delete({ where: { id: itemId } });
}

export async function toggleSaveForLater(actor: Actor, itemId: string) {
  const item = await ownItem(actor, itemId);
  await db.cartItem.update({ where: { id: itemId }, data: { savedForLater: !item.savedForLater } });
}

// ---------------------------------------------------------------- coupons

async function validCoupon(tx: DbOrTx, code: string, userId: string, currency?: string) {
  const c = await tx.coupon.findUnique({ where: { code: code.toUpperCase() } });
  const now = new Date();
  if (!c || !c.isActive || (c.startsAt && c.startsAt > now) || (c.endsAt && c.endsAt < now)) return null;
  // Fixed amounts/min/max are denominated: never apply a PKR coupon to a USD cart.
  if (currency && c.currency !== currency && (c.type === "FIXED" || c.minSubtotal != null || c.maxDiscount != null)) return null;
  if (c.usageLimit !== null && c.usedCount >= c.usageLimit) return null;
  const mine = await tx.couponRedemption.count({ where: { couponId: c.id, userId } });
  if (mine >= c.perUserLimit) return null;
  return c;
}

function toCouponInput(c: { code: string; scope: "PLATFORM" | "VENDOR"; vendorId: string | null; type: "PERCENT" | "FIXED"; value: unknown; minSubtotal: unknown; maxDiscount: unknown }): CouponInput {
  return {
    code: c.code,
    scope: c.scope,
    vendorId: c.vendorId,
    type: c.type,
    value: c.type === "PERCENT" ? Number(String(c.value)) : toMinor(String(c.value)),
    minSubtotalMinor: c.minSubtotal == null ? null : toMinor(String(c.minSubtotal)),
    maxDiscountMinor: c.maxDiscount == null ? null : toMinor(String(c.maxDiscount)),
  };
}

export async function applyCoupon(actor: Actor, code: string) {
  await rateLimit("coupon", actor.userId);
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,30}$/.test(clean)) throw invalid("Enter a valid coupon code.");
  const c = await validCoupon(db, clean, actor.userId);
  if (!c) throw invalid("This coupon is invalid or has expired.");
  const cart = await getOrCreateCart(db, actor.userId);
  // one platform coupon + one per vendor
  const existing = await db.coupon.findMany({ where: { code: { in: cart.couponCodes } } });
  const keep = existing.filter((e) => !(e.scope === c.scope && e.vendorId === c.vendorId)).map((e) => e.code);
  await db.cart.update({ where: { id: cart.id }, data: { couponCodes: [...keep, c.code] } });
}

export async function removeCoupon(actor: Actor, code: string) {
  const cart = await getOrCreateCart(db, actor.userId);
  await db.cart.update({ where: { id: cart.id }, data: { couponCodes: cart.couponCodes.filter((c) => c !== code) } });
}

// ---------------------------------------------------------------- pricing (shared with checkout)

export interface PricedLine {
  itemId: string;
  variantId: string;
  listingId: string;
  vendorId: string;
  categoryId: string;
  kind: string;
  slug: string;
  title: string;
  variantName: string;
  variantOptions: unknown;
  imageUrl: string | null;
  quantity: number;
  currency: string;
  unitMinor: number;
  listUnitMinor: number;
  lineMinor: number;
  offerId: string | null;
  stock: number;
  savedForLater: boolean;
  issue: string | null; // why this line can't be purchased right now
  siblings: { id: string; name: string }[];
}

/**
 * Price the actor's cart entirely from database state. Negotiated lines use the
 * accepted offer's amount only if it belongs to this buyer and is still valid.
 */
export async function priceCart(tx: DbOrTx, userId: string, deliveryByVendor: Record<string, DeliveryMethod> = {}) {
  const cart = await getOrCreateCart(tx, userId);
  const items = await tx.cartItem.findMany({
    where: { cartId: cart.id },
    orderBy: { createdAt: "asc" },
    include: {
      offer: true,
      variant: {
        include: {
          listing: {
            include: {
              images: { take: 1, orderBy: { sortOrder: "asc" } },
              vendor: { select: { id: true, status: true, deletedAt: true, store: { select: { name: true, slug: true } } } },
              variants: { where: { isActive: true }, select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });
  const now = new Date();
  const lines: PricedLine[] = items.map((it) => {
    const l = it.variant.listing;
    const listUnit = resolveUnitPrice({
      priceMinor: toMinor(l.price),
      salePriceMinor: l.salePrice === null ? null : toMinor(l.salePrice),
      variantOverrideMinor: it.variant.priceOverride === null ? null : toMinor(it.variant.priceOverride),
    });
    let unit = listUnit;
    let issue: string | null = null;
    if (it.offerId) {
      if (it.offer && canCheckoutAtAgreedPrice(it.offer, userId, now) && it.offer.variantId === it.variantId) unit = toMinor(it.offer.currentAmount);
      else issue = "Your agreed price has expired.";
    }
    if (l.deletedAt || l.status !== "ACTIVE" || l.vendor.status !== "APPROVED" || l.vendor.deletedAt) issue = "No longer available.";
    else if (!it.variant.isActive) issue = "This option is no longer available.";
    else if (it.variant.stock < it.quantity) issue = it.variant.stock === 0 ? "Out of stock." : `Only ${it.variant.stock} left.`;
    return {
      itemId: it.id,
      variantId: it.variantId,
      listingId: l.id,
      vendorId: l.vendorId,
      categoryId: l.categoryId,
      kind: l.kind,
      slug: l.slug,
      title: l.title,
      variantName: it.variant.name,
      variantOptions: it.variant.options,
      imageUrl: l.images[0]?.url ?? null,
      quantity: it.quantity,
      currency: l.currency,
      unitMinor: unit,
      listUnitMinor: listUnit,
      lineMinor: unit * it.quantity,
      offerId: it.offerId,
      stock: it.variant.stock,
      savedForLater: it.savedForLater,
      issue,
      siblings: l.variants,
    };
  });

  const active = lines.filter((l) => !l.savedForLater);
  // One order = one currency (charged as listed; no silent conversion).
  const cartCurrency = active.find((l) => !l.issue)?.currency ?? "PKR";
  for (const l of active) if (!l.issue && l.currency !== cartCurrency) l.issue = `Priced in ${l.currency} — check out ${cartCurrency} items separately.`;
  const purchasable = active.filter((l) => !l.issue);
  const vendorIds = [...new Set(active.map((l) => l.vendorId))];
  const stores = new Map(items.map((i) => [i.variant.listing.vendorId, i.variant.listing.vendor.store]));

  const coupons: CouponInput[] = [];
  for (const code of cart.couponCodes) {
    const c = await validCoupon(tx, code, userId, cartCurrency);
    if (c && (c.scope === "PLATFORM" || (c.vendorId && vendorIds.includes(c.vendorId)))) coupons.push(toCouponInput(c));
  }

  const groupsInput = vendorIds.map((vendorId) => {
    const vLines = purchasable.filter((l) => l.vendorId === vendorId);
    const subtotalMinor = vLines.reduce((s, l) => s + l.lineMinor, 0);
    const method: DeliveryMethod = deliveryByVendor[vendorId] ?? "STANDARD";
    const fee = deliveryFeeMinor(method, cartCurrency);
    const shippingMinor = vLines.length === 0 ? 0 : method === "STANDARD" && subtotalMinor >= freeShippingThresholdMinor(cartCurrency) ? 0 : fee;
    return { vendorId, subtotalMinor, shippingMinor };
  });
  const totals = computeTotals(groupsInput, coupons);
  const groups = totals.groups.map((g) => ({
    ...g,
    store: stores.get(g.vendorId) ?? null,
    deliveryMethod: (deliveryByVendor[g.vendorId] ?? "STANDARD") as DeliveryMethod,
    lines: active.filter((l) => l.vendorId === g.vendorId),
  }));
  return {
    ...totals,
    cartId: cart.id,
    currency: cartCurrency,
    couponCodes: cart.couponCodes,
    appliedCoupons: coupons.map((c) => c.code),
    groups,
    saved: lines.filter((l) => l.savedForLater),
    hasIssues: active.some((l) => l.issue),
    itemCount: active.reduce((s, l) => s + l.quantity, 0),
    groupsTotals: totals.groups,
  };
}

export type PricedCart = Awaited<ReturnType<typeof priceCart>>;

export async function cartCount(userId: string) {
  const r = await db.cartItem.aggregate({ where: { cart: { userId }, savedForLater: false }, _sum: { quantity: true } });
  return r._sum.quantity ?? 0;
}
