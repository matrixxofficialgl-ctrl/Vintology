"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getActor } from "@/server/auth/session";
import { requireActor } from "@/server/auth/actor";
import { invalid, runAction, type ActionResult } from "@/server/errors";
import * as cart from "@/server/services/cart";
import * as offers from "@/server/services/offers";
import * as engagement from "@/server/services/engagement";
import * as messaging from "@/server/services/messaging";
import * as notifications from "@/server/services/notifications";
import * as orders from "@/server/services/orders";
import * as support from "@/server/services/support";
import { maybeSupportAiFirstAnswer } from "@/server/services/assistant";
import { placeOrder } from "@/server/services/checkout";
import { retryHostedPayment } from "@/server/services/payments";
import { db } from "@/server/db";
import { moneyInput } from "@/schemas/listing";
import { str } from "@/lib/utils";
import type { DeliveryMethod } from "@/domain/pricing";
import type { OrderStatus } from "@/domain/order-state";

type Prev = ActionResult<unknown> | null;
const actor = async () => requireActor(await getActor());
const int = (v: FormDataEntryValue | null, d = 1) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : d;
};

// ---------------------------------------------------------------- cart

export async function addToCartAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    await cart.addToCart(await actor(), String(fd.get("variantId")), int(fd.get("quantity")));
    if (fd.get("buyNow")) redirect("/checkout");
  }, "Added to your cart.");
}

export async function updateCartAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const a = await actor();
    const itemId = String(fd.get("itemId"));
    const op = String(fd.get("op"));
    if (op === "remove") await cart.removeCartItem(a, itemId);
    else if (op === "save") await cart.toggleSaveForLater(a, itemId);
    else if (op === "variant") await cart.changeCartVariant(a, itemId, String(fd.get("variantId")));
    else await cart.updateCartQuantity(a, itemId, int(fd.get("quantity")));
  });
}

export async function couponAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const a = await actor();
    if (fd.get("remove")) await cart.removeCoupon(a, String(fd.get("remove")));
    else await cart.applyCoupon(a, String(fd.get("code") ?? ""));
  }, "Coupon updated.");
}

// ---------------------------------------------------------------- checkout

export async function checkoutAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const a = await actor();
    const delivery: Record<string, DeliveryMethod> = {};
    for (const [k, v] of fd.entries()) if (k.startsWith("delivery:")) delivery[k.slice(9)] = String(v) as DeliveryMethod;
    const useNew = !str(fd, "addressId") || str(fd, "addressId") === "new";
    const result = await placeOrder(a, {
      addressId: useNew ? undefined : str(fd, "addressId"),
      newAddress: useNew
        ? { fullName: str(fd, "fullName"), phone: str(fd, "phone"), line1: str(fd, "line1"), line2: str(fd, "line2"), city: str(fd, "city"), region: str(fd, "region"), postalCode: str(fd, "postalCode"), country: "PK" }
        : undefined,
      saveAddress: fd.get("saveAddress") === "on",
      billingSameAsShipping: true,
      delivery,
      paymentMethod: str(fd, "paymentMethod"),
      paymentToken: str(fd, "paymentToken"),
      acceptTerms: fd.get("acceptTerms") === "on",
      idempotencyKey: str(fd, "idempotencyKey"),
      notes: str(fd, "notes"),
    });
    redirect(result.next);
  });
}

/** Starts a fresh gateway session for an unpaid hosted-payment order. */
export async function retryPaymentAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const orderId = String(fd.get("orderId"));
    await retryHostedPayment(await actor(), orderId);
    redirect(`/pay/${encodeURIComponent(orderId)}`);
  });
}

// ---------------------------------------------------------------- bargaining

export async function makeOfferAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const amountMinor = moneyInput.parse(fd.get("amount"));
    const o = await offers.makeOffer(await actor(), {
      listingId: String(fd.get("listingId")),
      variantId: str(fd, "variantId"),
      amountMinor,
      quantity: int(fd.get("quantity")),
      note: str(fd, "note"),
    });
    return { offerId: o.id, status: o.status };
  });
}

export async function respondOfferAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const type = String(fd.get("type"));
    const offerId = String(fd.get("offerId"));
    const a = await actor();
    if (type === "COUNTER") await offers.respondToOffer(a, offerId, { type: "COUNTER", amount: moneyInput.parse(fd.get("amount")) });
    else if (type === "ACCEPT" || type === "REJECT" || type === "CANCEL") await offers.respondToOffer(a, offerId, { type });
    else throw invalid("Unknown action.");
  }, "Offer updated.");
}

export async function checkoutOfferAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    await cart.addOfferToCart(await actor(), String(fd.get("offerId")));
    redirect("/checkout");
  });
}

// ---------------------------------------------------------------- engagement

export async function toggleWishlistAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const added = await engagement.toggleWishlist(await actor(), String(fd.get("listingId")));
    return added;
  });
}

export async function toggleFollowAction(_: Prev, fd: FormData) {
  return runAction(async () => engagement.toggleFollow(await actor(), String(fd.get("vendorId"))));
}

export async function saveSearchAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const query = JSON.parse(String(fd.get("query") ?? "{}")) as Record<string, string>;
    await engagement.saveSearch(await actor(), String(fd.get("name") ?? "Saved search"), query);
  }, "Search saved. We'll let you know about new matches.");
}

const reportSchema = z.object({
  targetType: z.enum(["LISTING", "USER", "VENDOR", "MESSAGE", "CONVERSATION", "REVIEW", "OFFER"]),
  targetId: z.string().min(1).max(40),
  reason: z.string().min(1).max(80),
  details: z.string().max(2000).optional(),
});
export async function reportAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const input = reportSchema.parse({ targetType: fd.get("targetType"), targetId: fd.get("targetId"), reason: fd.get("reason"), details: str(fd, "details") });
    await engagement.fileReport(await getActor(), input);
  }, "Thanks — our trust & safety team will review this.");
}

export async function reviewAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    await engagement.writeReview(await actor(), {
      orderItemId: String(fd.get("orderItemId")),
      target: String(fd.get("target")) as "PRODUCT" | "SELLER" | "SERVICE",
      rating: int(fd.get("rating"), 0),
      title: str(fd, "title"),
      body: String(fd.get("body") ?? ""),
    });
  }, "Thanks for your review!");
}

export async function helpfulAction(_: Prev, fd: FormData) {
  return runAction(async () => engagement.voteHelpful(await actor(), String(fd.get("reviewId"))), "Marked as helpful.");
}

// ---------------------------------------------------------------- messaging

export async function startConversationAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const c = await messaging.startConversation(await actor(), String(fd.get("listingId")), String(fd.get("body") ?? ""));
    redirect(`/messages/${c.id}`);
  });
}

export async function sendMessageAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    await messaging.sendMessage(await actor(), String(fd.get("conversationId")), String(fd.get("body") ?? ""));
  });
}

export async function blockUserAction(_: Prev, fd: FormData) {
  return runAction(async () => messaging.setBlocked(await actor(), String(fd.get("userId")), fd.get("blocked") === "1"), "Updated.");
}

// ---------------------------------------------------------------- notifications

export async function markNotificationsReadAction() {
  return runAction(async () => notifications.markAllRead(await actor()));
}

// ---------------------------------------------------------------- buyer order actions

export async function buyerOrderAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const a = await actor();
    const op = String(fd.get("op"));
    const voId = String(fd.get("vendorOrderId"));
    if (op === "return") await orders.requestReturn(a, String(fd.get("orderItemId")), String(fd.get("reason") ?? ""), str(fd, "details"));
    else if (op === "dispute") await orders.openDispute(a, voId, String(fd.get("reason") ?? ""), String(fd.get("description") ?? ""));
    else await orders.transitionVendorOrder(a, voId, op as OrderStatus, { note: str(fd, "note") });
  }, "Order updated.");
}

// ---------------------------------------------------------------- services & account

export async function requestServiceAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const budget = str(fd, "budget");
    await engagement.requestService(await actor(), {
      listingId: String(fd.get("listingId")),
      brief: String(fd.get("brief") ?? ""),
      budgetMinor: budget ? moneyInput.parse(budget) : null,
      preferredDate: str(fd, "preferredDate") ? new Date(String(fd.get("preferredDate"))) : null,
    });
  }, "Request sent! The provider will reply with a quote.");
}

export async function serviceRequestAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const quote = str(fd, "quote");
    await engagement.updateServiceRequest(await actor(), String(fd.get("id")), String(fd.get("to")), quote ? moneyInput.parse(quote) : undefined);
  }, "Request updated.");
}

const addressSchema = z.object({
  label: z.string().trim().max(30).default("Home"),
  fullName: z.string().trim().min(2).max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number."),
  line1: z.string().trim().min(3).max(120),
  line2: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2).max(60),
  region: z.string().trim().max(60).optional(),
  postalCode: z.string().trim().max(12).optional(),
});
export async function addressAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const a = await actor();
    const del = str(fd, "delete");
    if (del) {
      await db.address.deleteMany({ where: { id: del, userId: a.userId } });
      return;
    }
    const input = addressSchema.parse(Object.fromEntries([...fd.entries()].filter(([, v]) => v !== "")));
    const count = await db.address.count({ where: { userId: a.userId } });
    await db.address.create({ data: { ...input, userId: a.userId, isDefault: count === 0 } });
  }, "Addresses updated.");
}

export async function profileAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const a = await actor();
    const name = str(fd, "name");
    if (!name || name.length < 2) throw invalid("Enter your name.");
    // null, not undefined: Prisma skips undefined, so an emptied field would keep its old value
    const profile = { displayName: name, city: str(fd, "city") ?? null, bio: str(fd, "bio")?.slice(0, 500) ?? null };
    await db.user.update({ where: { id: a.userId }, data: { name: name.slice(0, 80), profile: { upsert: { create: profile, update: profile } } } });
  }, "Profile saved.");
}

export async function ticketAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const ticket = await support.openTicket(await actor(), String(fd.get("subject") ?? ""), String(fd.get("category") ?? ""), String(fd.get("body") ?? ""), str(fd, "orderId"));
    // Automated AI first answer after the response; silent if unavailable,
    // skipped for sensitive topics, and the ticket stays open for a human.
    after(() => maybeSupportAiFirstAnswer(ticket.id));
  }, "Message sent to support.");
}

export async function ticketReplyAction(_: Prev, fd: FormData) {
  return runAction(async () => support.replyAsCustomer(await actor(), String(fd.get("ticketId")), String(fd.get("body") ?? "")), "Reply sent.");
}

export async function ticketResolveAction(_: Prev, fd: FormData) {
  return runAction(async () => support.resolveMyTicket(await actor(), String(fd.get("ticketId"))), "Marked as resolved.");
}

export async function deleteSavedSearchAction(_: Prev, fd: FormData) {
  return runAction(async () => engagement.deleteSavedSearch(await actor(), String(fd.get("id"))));
}
