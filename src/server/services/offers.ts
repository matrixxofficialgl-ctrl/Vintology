import "server-only";
import { db, type Tx } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { AppError, conflict, forbidden, invalid, notFound } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import {
  applyAction,
  assertOpeningOffer,
  evaluateBuyerAmount,
  isExpired,
  OPEN_STATUSES,
  type BargainConfig,
  type OfferStatus,
  type Party,
  type ResponseAction,
} from "@/domain/bargain";
import { resolveUnitPrice } from "@/domain/pricing";
import { formatMoney, fromMinor, toMinor } from "@/lib/money";
import { notifyUsers, notifyVendor } from "./notifications";
import { ensureListingConversation, postMessage } from "./messaging";
import type { OfferActor } from "@/generated/prisma/client";

const HOUR = 3_600_000;

async function checkoutWindowHours(tx: Tx | typeof db) {
  const s = await tx.platformSetting.findUnique({ where: { key: "bargain.checkoutWindowHours" } });
  return typeof s?.value === "number" ? s.value : 48;
}

function configFrom(listing: { price: unknown; salePrice: unknown }, variant: { priceOverride: unknown }, b: {
  minAcceptable: unknown;
  autoAcceptAt: unknown;
  autoRejectBelow: unknown;
  offerExpiryHours: number;
  maxRounds: number;
  allowCounter: boolean;
}): BargainConfig {
  const m = (v: unknown) => (v === null || v === undefined ? null : toMinor(v as string));
  return {
    listPrice: resolveUnitPrice({ priceMinor: m(listing.price)!, salePriceMinor: m(listing.salePrice), variantOverrideMinor: m(variant.priceOverride) }),
    minAcceptable: m(b.minAcceptable)!,
    autoAcceptAt: m(b.autoAcceptAt),
    autoRejectBelow: m(b.autoRejectBelow),
    offerExpiryHours: b.offerExpiryHours,
    maxRounds: b.maxRounds,
    allowCounter: b.allowCounter,
  };
}

async function logEvent(tx: Tx, e: { offerId: string; actorId: string | null; actorRole: OfferActor; action: string; previousAmount?: number | null; newAmount?: number | null; note?: string }) {
  await tx.offerEvent.create({
    data: {
      offerId: e.offerId,
      actorId: e.actorId,
      actorRole: e.actorRole,
      action: e.action,
      previousAmount: e.previousAmount == null ? null : fromMinor(e.previousAmount),
      newAmount: e.newAmount == null ? null : fromMinor(e.newAmount),
      note: e.note,
    },
  });
}

/** Buyer makes an opening offer on a bargain-enabled listing. */
export async function makeOffer(actor: Actor, input: { listingId: string; variantId?: string; amountMinor: number; quantity?: number; note?: string }) {
  requirePermission(actor, "offer.make");
  await rateLimit("offer", actor.userId);
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw invalid("Choose a quantity between 1 and 20.");

  const listing = await db.listing.findFirst({
    where: { id: input.listingId, deletedAt: null, status: "ACTIVE", vendor: { status: "APPROVED" } },
    include: { bargain: true, variants: { where: { isActive: true } }, vendor: { select: { id: true, ownerId: true } } },
  });
  if (!listing) throw notFound("Listing");
  if (!listing.bargainEnabled || !listing.bargain) throw invalid("This seller isn't accepting offers on this item.");
  if (actor.vendorIds.includes(listing.vendorId)) throw forbidden("You can't make an offer on your own listing.");
  const variant = input.variantId ? listing.variants.find((v) => v.id === input.variantId) : (listing.variants.find((v) => v.isDefault) ?? listing.variants[0]);
  if (!variant) throw invalid("Choose an available option.");
  if (listing.kind !== "SERVICE" && variant.stock < quantity) throw invalid("Not enough stock for that quantity.");

  const cfg = configFrom(listing, variant, listing.bargain);
  assertOpeningOffer(cfg, input.amountMinor);
  const outcome = evaluateBuyerAmount(cfg, input.amountMinor);
  const now = new Date();
  const windowHours = await checkoutWindowHours(db);

  return db.$transaction(async (tx) => {
    // one live negotiation per buyer per listing
    const live = await tx.offer.findFirst({
      where: {
        buyerId: actor.userId,
        listingId: listing.id,
        OR: [{ status: { in: ["PENDING", "COUNTERED"] }, expiresAt: { gt: now } }, { status: "ACCEPTED", checkoutExpiresAt: { gt: now } }],
      },
    });
    if (live) throw conflict("You already have an active offer on this item. Continue the negotiation from My Offers.");

    const accepted = outcome === "AUTO_ACCEPT";
    const status: OfferStatus = accepted ? "ACCEPTED" : outcome === "AUTO_REJECT" ? "REJECTED" : "PENDING";
    const offer = await tx.offer.create({
      data: {
        listingId: listing.id,
        variantId: variant.id,
        buyerId: actor.userId,
        vendorId: listing.vendorId,
        quantity,
        currency: listing.currency,
        originalPrice: fromMinor(cfg.listPrice),
        offeredAmount: fromMinor(input.amountMinor),
        currentAmount: fromMinor(input.amountMinor),
        status,
        awaiting: status === "PENDING" ? "SELLER" : "SYSTEM",
        expiresAt: new Date(now.getTime() + cfg.offerExpiryHours * HOUR),
        acceptedAt: accepted ? now : null,
        checkoutExpiresAt: accepted ? new Date(now.getTime() + windowHours * HOUR) : null,
        closedAt: status === "REJECTED" ? now : null,
      },
    });
    await logEvent(tx, { offerId: offer.id, actorId: actor.userId, actorRole: "BUYER", action: "OFFER", newAmount: input.amountMinor, note: input.note?.slice(0, 300) });
    if (outcome !== "AWAIT_SELLER") {
      await logEvent(tx, { offerId: offer.id, actorId: null, actorRole: "SYSTEM", action: outcome, newAmount: input.amountMinor });
    }

    const convo = await ensureListingConversation(tx, { buyerId: actor.userId, vendorId: listing.vendorId, listingId: listing.id, subject: listing.title });
    const amountText = formatMoney(fromMinor(input.amountMinor), listing.currency);
    await postMessage(tx, { conversationId: convo.id, senderId: actor.userId, type: "OFFER", body: `Offered ${amountText}${input.note ? ` — ${input.note.slice(0, 300)}` : ""}`, metadata: { offerId: offer.id } });

    if (outcome === "AWAIT_SELLER") {
      await notifyVendor(tx, listing.vendorId, { category: "OFFER", title: "New offer received", body: `${amountText} offered for “${listing.title}”.`, link: `/seller/offers/${offer.id}`, email: true });
    } else if (accepted) {
      await postMessage(tx, { conversationId: convo.id, senderId: null, type: "SYSTEM", body: `Offer accepted automatically at ${amountText}. Checkout at this price is reserved for the buyer.` });
      await notifyVendor(tx, listing.vendorId, { category: "OFFER", title: "Offer auto-accepted", body: `${amountText} for “${listing.title}” met your auto-accept price.`, link: `/seller/offers/${offer.id}` });
      await notifyUsers(tx, [actor.userId], { category: "OFFER", title: "Offer accepted!", body: `Your offer of ${amountText} was accepted. Check out within ${windowHours} hours.`, link: `/account/offers/${offer.id}`, email: true });
    } else {
      await postMessage(tx, { conversationId: convo.id, senderId: null, type: "SYSTEM", body: "The seller couldn't accept this offer." });
      await notifyUsers(tx, [actor.userId], { category: "OFFER", title: "Offer not accepted", body: `Your offer on “${listing.title}” wasn't accepted. You can try a different amount.`, link: `/account/offers/${offer.id}` });
    }
    return offer;
  });
}

function roleFor(actor: Actor, offer: { buyerId: string; vendorId: string }): Party | null {
  if (offer.buyerId === actor.userId) return "BUYER";
  if (actor.vendorIds.includes(offer.vendorId) && actor.permissions.has("vendor.offers")) return "SELLER";
  return null;
}

/** Accept / reject / counter / cancel. Concurrency-safe via the offer's version column. */
export async function respondToOffer(actor: Actor, offerId: string, action: ResponseAction) {
  const offer = await db.offer.findUnique({
    where: { id: offerId },
    include: { listing: { include: { bargain: true } }, variant: true, events: { where: { actorRole: "BUYER", newAmount: { not: null } }, orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!offer) throw notFound("Offer");
  const role = roleFor(actor, offer);
  if (!role) throw notFound("Offer"); // non-parties cannot see or touch it
  if (!offer.listing.bargain) throw invalid("Bargaining has been turned off for this listing.");

  const now = new Date();
  if (isExpired({ status: offer.status, expiresAt: offer.expiresAt, checkoutExpiresAt: offer.checkoutExpiresAt }, now)) {
    await expireOffer(offer.id, offer.version);
    throw new AppError("EXPIRED", "This offer has expired.", 410);
  }

  const cfg = configFrom(offer.listing, offer.variant, offer.listing.bargain);
  const lastBuyer = offer.events[0]?.newAmount ? toMinor(offer.events[0].newAmount) : toMinor(offer.offeredAmount);
  const t = applyAction(
    cfg,
    { status: offer.status, awaiting: offer.awaiting, currentAmount: toMinor(offer.currentAmount), lastBuyerAmount: lastBuyer, round: offer.round, expiresAt: offer.expiresAt, checkoutExpiresAt: offer.checkoutExpiresAt },
    role,
    action,
    now,
  );

  const windowHours = await checkoutWindowHours(db);
  const previous = toMinor(offer.currentAmount);
  return db.$transaction(async (tx) => {
    const res = await tx.offer.updateMany({
      where: { id: offer.id, version: offer.version, status: { in: OPEN_STATUSES } },
      data: {
        status: t.status,
        awaiting: t.awaiting,
        currentAmount: fromMinor(t.currentAmount),
        round: t.round,
        version: { increment: 1 },
        expiresAt: t.status === "COUNTERED" ? new Date(now.getTime() + cfg.offerExpiryHours * HOUR) : offer.expiresAt,
        acceptedAt: t.accepted ? now : null,
        checkoutExpiresAt: t.accepted ? new Date(now.getTime() + windowHours * HOUR) : null,
        closedAt: ["REJECTED", "CANCELLED"].includes(t.status) ? now : null,
      },
    });
    if (res.count !== 1) throw conflict("This offer was updated by the other party. Refresh to see the latest.");

    const isAuto = t.event === "AUTO_ACCEPT" || t.event === "AUTO_REJECT";
    await logEvent(tx, {
      offerId: offer.id,
      actorId: actor.userId,
      actorRole: role,
      action: isAuto ? "COUNTER" : t.event,
      previousAmount: previous,
      newAmount: action.type === "COUNTER" ? action.amount : t.currentAmount,
    });
    if (isAuto) await logEvent(tx, { offerId: offer.id, actorId: null, actorRole: "SYSTEM", action: t.event, newAmount: t.currentAmount });

    const convo = await ensureListingConversation(tx, { buyerId: offer.buyerId, vendorId: offer.vendorId, listingId: offer.listingId, subject: offer.listing.title });
    const amt = formatMoney(fromMinor(t.currentAmount), offer.currency);
    const title = offer.listing.title;
    const buyerLink = `/account/offers/${offer.id}`;
    const sellerLink = `/seller/offers/${offer.id}`;
    const who = role === "BUYER" ? "Buyer" : "Seller";

    const msgs: Record<string, string> = {
      ACCEPT: `${who} accepted ${amt}. The buyer can now check out at this price.`,
      AUTO_ACCEPT: `Counteroffer of ${amt} accepted automatically. The buyer can now check out at this price.`,
      REJECT: `${who} declined the offer.`,
      AUTO_REJECT: "The seller couldn't accept this counteroffer.",
      COUNTER: `${who} countered with ${amt}.`,
      CANCEL: "Buyer withdrew the offer.",
    };
    await postMessage(tx, { conversationId: convo.id, senderId: t.event === "COUNTER" ? actor.userId : null, type: t.event === "COUNTER" ? "OFFER" : "SYSTEM", body: msgs[t.event], metadata: { offerId: offer.id } });

    if (t.accepted) {
      await notifyUsers(tx, [offer.buyerId], { category: "OFFER", title: "Offer accepted!", body: `Your price of ${amt} for “${title}” is locked for ${windowHours} hours.`, link: buyerLink, email: true });
      await notifyVendor(tx, offer.vendorId, { category: "OFFER", title: "Bargain agreed", body: `${amt} agreed for “${title}”.`, link: sellerLink });
    } else if (t.event === "COUNTER") {
      if (role === "SELLER") await notifyUsers(tx, [offer.buyerId], { category: "OFFER", title: "Counteroffer received", body: `The seller countered with ${amt} for “${title}”.`, link: buyerLink, email: true });
      else await notifyVendor(tx, offer.vendorId, { category: "OFFER", title: "Buyer countered", body: `New counteroffer of ${amt} for “${title}”.`, link: sellerLink, email: true });
    } else if (t.event === "REJECT" || t.event === "AUTO_REJECT") {
      if (role === "SELLER") await notifyUsers(tx, [offer.buyerId], { category: "OFFER", title: "Offer declined", body: `Your offer on “${title}” was declined.`, link: buyerLink });
      else if (t.event === "REJECT") await notifyVendor(tx, offer.vendorId, { category: "OFFER", title: "Buyer declined your counter", body: `The buyer declined your counteroffer for “${title}”.`, link: sellerLink });
      else await notifyUsers(tx, [offer.buyerId], { category: "OFFER", title: "Counteroffer not accepted", body: `The seller couldn't accept your counteroffer on “${title}”.`, link: buyerLink });
    } else if (t.event === "CANCEL") {
      await notifyVendor(tx, offer.vendorId, { category: "OFFER", title: "Offer withdrawn", body: `The buyer withdrew their offer on “${title}”.`, link: sellerLink });
    }
    return tx.offer.findUniqueOrThrow({ where: { id: offer.id } });
  });
}

async function expireOffer(offerId: string, version: number) {
  await db.$transaction(async (tx) => {
    const offer = await tx.offer.findUnique({ where: { id: offerId }, include: { listing: { select: { title: true } } } });
    if (!offer) return;
    const res = await tx.offer.updateMany({ where: { id: offerId, version, status: { in: ["PENDING", "COUNTERED", "ACCEPTED"] } }, data: { status: "EXPIRED", awaiting: "SYSTEM", closedAt: new Date(), version: { increment: 1 } } });
    if (res.count !== 1) return;
    await tx.cartItem.deleteMany({ where: { offerId } });
    await logEvent(tx, { offerId, actorId: null, actorRole: "SYSTEM", action: "EXPIRE", previousAmount: toMinor(offer.currentAmount) });
    await notifyUsers(tx, [offer.buyerId], { category: "OFFER", title: "Offer expired", body: `Your offer on “${offer.listing.title}” has expired.`, link: `/account/offers/${offerId}` });
    await notifyVendor(tx, offer.vendorId, { category: "OFFER", title: "Offer expired", body: `An offer on “${offer.listing.title}” expired.`, link: `/seller/offers/${offerId}` });
  });
}

/** Background job: expire overdue negotiations and lapsed agreed-price checkouts. */
export async function expireStaleOffers(now = new Date()) {
  const stale = await db.offer.findMany({
    where: { OR: [{ status: { in: ["PENDING", "COUNTERED"] }, expiresAt: { lt: now } }, { status: "ACCEPTED", checkoutExpiresAt: { lt: now } }] },
    select: { id: true, version: true },
    take: 500,
  });
  for (const o of stale) await expireOffer(o.id, o.version);
  return stale.length;
}

/** Offer detail for one of its two parties. Seller view adds a private "below minimum" hint. */
export async function getOfferForParty(actor: Actor, offerId: string) {
  const offer = await db.offer.findUnique({
    where: { id: offerId },
    include: {
      listing: { select: { id: true, title: true, slug: true, currency: true, images: { take: 1, orderBy: { sortOrder: "asc" }, select: { url: true } }, bargain: true } },
      variant: { select: { name: true } },
      buyer: { select: { id: true, name: true, trustLevel: true, trustBadges: true } },
      vendor: { select: { id: true, trustLevel: true, trustBadges: true, store: { select: { name: true, slug: true } } } },
      events: { orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } } },
      orderItem: { select: { vendorOrder: { select: { orderId: true } } } },
    },
  });
  if (!offer) throw notFound("Offer");
  const role = roleFor(actor, offer);
  if (!role) throw notFound("Offer");
  const { bargain, ...listing } = offer.listing;
  const status = isExpired(offer, new Date()) ? ("EXPIRED" as const) : offer.status;
  return {
    ...offer,
    status,
    listing,
    role,
    maxRounds: bargain?.maxRounds ?? 1,
    allowCounter: bargain?.allowCounter ?? false,
    // seller-only private insight; never computed for the buyer
    belowMinimum: role === "SELLER" && bargain ? toMinor(offer.currentAmount) < toMinor(bargain.minAcceptable) : undefined,
  };
}

export async function listBuyerOffers(actor: Actor, statuses?: OfferStatus[]) {
  return db.offer.findMany({
    where: { buyerId: actor.userId, ...(statuses ? { status: { in: statuses } } : {}) },
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: { listing: { select: { title: true, slug: true, images: { take: 1, orderBy: { sortOrder: "asc" }, select: { url: true } } } }, vendor: { select: { store: { select: { name: true } } } } },
  });
}

export async function listVendorOffers(actor: Actor, vendorId: string, statuses?: OfferStatus[]) {
  requirePermission(actor, "vendor.offers");
  if (!actor.vendorIds.includes(vendorId)) throw forbidden("You can only view offers for your own store.");
  return db.offer.findMany({
    where: { vendorId, ...(statuses ? { status: { in: statuses } } : {}) },
    orderBy: [{ updatedAt: "desc" }],
    take: 200,
    include: { listing: { select: { title: true, slug: true, images: { take: 1, orderBy: { sortOrder: "asc" }, select: { url: true } } } }, buyer: { select: { name: true } } },
  });
}
