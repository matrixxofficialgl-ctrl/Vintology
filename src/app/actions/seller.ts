"use server";

import { redirect } from "next/navigation";
import { getActor } from "@/server/auth/session";
import { requireActor } from "@/server/auth/actor";
import { invalid, runAction, type ActionResult } from "@/server/errors";
import * as listings from "@/server/services/listings";
import * as orders from "@/server/services/orders";
import * as vendor from "@/server/services/vendor";
import * as payouts from "@/server/services/payouts";
import * as engagement from "@/server/services/engagement";
import { listingInput, moneyInput } from "@/schemas/listing";
import { safeNext, str } from "@/lib/utils";
import type { OrderStatus } from "@/domain/order-state";

type Prev = ActionResult<unknown> | null;
const actor = async () => requireActor(await getActor());

async function myVendorId() {
  const a = await actor();
  const v = await listings.primaryVendorFor(a);
  if (!v) throw invalid("Set up your seller account first.");
  return { a, vendorId: v.id };
}

export async function saveListingAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const { a, vendorId } = await myVendorId();
    let raw: unknown;
    try {
      raw = JSON.parse(String(fd.get("payload") ?? "{}"));
    } catch {
      throw invalid("Invalid form data.");
    }
    const input = listingInput.parse(raw);
    const id = str(fd, "listingId");
    const saved = id ? await listings.updateListing(a, id, input) : await listings.createListing(a, vendorId, input);
    const back = safeNext(str(fd, "returnTo"), "/seller/listings");
    redirect(`${back}?saved=${saved.status}`);
  });
}

export async function listingStatusAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const to = String(fd.get("to"));
    if (!["PAUSED", "ACTIVE", "SOLD", "PENDING_REVIEW"].includes(to)) throw invalid("Invalid status.");
    await listings.setListingStatus(await actor(), String(fd.get("listingId")), to as "PAUSED");
  }, "Listing updated.");
}

export async function deleteListingAction(_: Prev, fd: FormData) {
  return runAction(async () => listings.deleteListing(await actor(), String(fd.get("listingId"))), "Listing removed.");
}

export async function stockAction(_: Prev, fd: FormData) {
  return runAction(async () => listings.adjustStock(await actor(), String(fd.get("variantId")), Number(fd.get("stock"))), "Stock updated.");
}

export async function vendorOrderAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    await orders.transitionVendorOrder(await actor(), String(fd.get("vendorOrderId")), String(fd.get("to")) as OrderStatus, {
      note: str(fd, "note"),
      trackingNumber: str(fd, "trackingNumber"),
      carrier: str(fd, "carrier"),
    });
  }, "Order updated.");
}

export async function storeSettingsAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const { a, vendorId } = await myVendorId();
    await vendor.updateStoreSettings(a, vendorId, {
      name: String(fd.get("name") ?? ""),
      tagline: str(fd, "tagline"),
      description: str(fd, "description"),
      city: str(fd, "city"),
      logoUrl: str(fd, "logoUrl"),
      bannerUrl: str(fd, "bannerUrl"),
      returnPolicy: str(fd, "returnPolicy"),
      shippingPolicy: str(fd, "shippingPolicy"),
      handlingDays: Number(fd.get("handlingDays") ?? 2) || 2,
      payoutBank: str(fd, "payoutBank"),
      payoutTitle: str(fd, "payoutTitle"),
      payoutIbanLast4: str(fd, "payoutIbanLast4"),
      contactPhone: str(fd, "contactPhone"),
    });
  }, "Store settings saved.");
}

export async function verificationAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const { a, vendorId } = await myVendorId();
    const docs = fd.getAll("documentKey").map(String).filter((k) => k.startsWith(`private/${a.userId}/`));
    await vendor.submitVerification(a, vendorId, {
      legalName: String(fd.get("legalName") ?? ""),
      businessRegNo: str(fd, "businessRegNo"),
      documents: docs.map((k) => ({ type: String(fd.get("documentType") ?? "BUSINESS_REGISTRATION"), storageKey: k })),
    });
  }, "Verification submitted. We'll review it within 2 business days.");
}

export async function payoutRequestAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const { a, vendorId } = await myVendorId();
    await payouts.requestPayout(a, vendorId, moneyInput.parse(fd.get("amount")));
  }, "Payout requested.");
}

export async function couponCreateAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const { a, vendorId } = await myVendorId();
    const type = String(fd.get("type")) === "FIXED" ? "FIXED" : "PERCENT";
    const min = str(fd, "minSubtotal");
    await vendor.createVendorCoupon(a, vendorId, {
      code: String(fd.get("code") ?? ""),
      type,
      value: type === "FIXED" ? moneyInput.parse(fd.get("value")) : Number(fd.get("value")),
      minSubtotalMinor: min ? moneyInput.parse(min) : null,
      endsAt: str(fd, "endsAt") ? new Date(String(fd.get("endsAt"))) : null,
      usageLimit: str(fd, "usageLimit") ? Number(fd.get("usageLimit")) : null,
    });
  }, "Coupon created.");
}

export async function couponToggleAction(_: Prev, fd: FormData) {
  return runAction(async () => vendor.toggleVendorCoupon(await actor(), String(fd.get("couponId"))), "Coupon updated.");
}

export async function reviewResponseAction(_: Prev, fd: FormData) {
  return runAction(async () => engagement.respondToReview(await actor(), String(fd.get("reviewId")), String(fd.get("response") ?? "")), "Response posted.");
}
