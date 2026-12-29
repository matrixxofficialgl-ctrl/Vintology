"use server";

import { getActor } from "@/server/auth/session";
import { requireActor } from "@/server/auth/actor";
import { invalid, runAction, type ActionResult } from "@/server/errors";
import * as promotions from "@/server/services/promotions";
import { primaryVendorFor } from "@/server/services/listings";
import { PLACEMENT_KEYS } from "@/domain/promotions";
import { pakistanDay } from "@/lib/pakistan-day";
import { str } from "@/lib/utils";

type Prev = ActionResult<unknown> | null;
const actor = async () => requireActor(await getActor());
const id = (fd: FormData) => String(fd.get("id") ?? "");

// ---- sellers (the vendor comes from the session, never from the form)

export async function promotionRequestAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const a = await actor();
    const vendor = await primaryVendorFor(a);
    if (!vendor) throw invalid("Set up selling first.");
    await promotions.requestPromotion(a, vendor.id, {
      planId: String(fd.get("planId") ?? ""),
      listingIds: fd.getAll("listingIds").map(String).filter(Boolean),
      categoryId: str(fd, "categoryId"),
      note: str(fd, "note"),
      idempotencyKey: String(fd.get("idempotencyKey") ?? ""),
    });
  }, "Promotion requested. We'll let you know when it has been reviewed.");
}

export async function promotionCancelAction(_: Prev, fd: FormData) {
  return runAction(async () => promotions.cancelPromotion(await actor(), id(fd)), "Request cancelled.");
}

// ---- staff

export async function promotionSwitchesAction(_: Prev, fd: FormData) {
  return runAction(async () => promotions.setPromotionSwitches(await actor(), { enabled: fd.get("enabled") === "on", payments: fd.get("payments") === "on", instructions: str(fd, "instructions") }), "Switches saved.");
}

export async function promotionPlanAction(_: Prev, fd: FormData) {
  return runAction(
    async () =>
      promotions.savePlan(await actor(), id(fd), {
        name: fd.get("name"),
        description: str(fd, "description"),
        placements: PLACEMENT_KEYS.filter((k) => fd.get(k) === "on"),
        durationDays: fd.get("durationDays") ?? "",
        maxListings: fd.get("maxListings"),
        slots: fd.get("slots") ?? "",
        price: str(fd, "price") ?? "",
      }),
    "Plan saved.",
  );
}

export async function promotionPlanStatusAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const status = String(fd.get("status"));
    if (status !== "DRAFT" && status !== "PUBLISHED" && status !== "ARCHIVED") throw invalid("Unknown status.");
    await promotions.setPlanStatus(await actor(), id(fd), status);
  }, "Plan updated.");
}

export async function campaignAction(_: Prev, fd: FormData) {
  return runAction(
    async () =>
      promotions.saveCampaign(await actor(), id(fd) || null, {
        title: fd.get("title"),
        subtitle: str(fd, "subtitle"),
        startsAt: pakistanDay(str(fd, "startsAt")),
        endsAt: pakistanDay(str(fd, "endsAt"), "end"),
        isActive: fd.get("isActive") === "on",
      }),
    "Campaign saved.",
  );
}

export async function promotionAcceptAction(_: Prev, fd: FormData) {
  return runAction(async () => promotions.acceptPromotion(await actor(), id(fd)), "Accepted. The seller has been asked to pay.");
}

export async function promotionPaymentAction(_: Prev, fd: FormData) {
  return runAction(async () => promotions.verifyPromotionPayment(await actor(), id(fd), { method: fd.get("method"), reference: fd.get("reference"), amount: fd.get("amount") }), "Payment verified.");
}

export async function promotionApproveAction(_: Prev, fd: FormData) {
  return runAction(async () => promotions.approvePromotion(await actor(), id(fd), { startsAt: pakistanDay(str(fd, "startsAt")), campaignId: str(fd, "campaignId") }), "Promotion approved.");
}

export async function promotionEndAction(_: Prev, fd: FormData) {
  return runAction(async () => promotions.endPromotion(await actor(), id(fd), str(fd, "reason")), "Done. The seller has been told why.");
}
