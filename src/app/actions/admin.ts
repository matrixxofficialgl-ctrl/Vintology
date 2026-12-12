"use server";

import { getActor } from "@/server/auth/session";
import { requireActor } from "@/server/auth/actor";
import { invalid, runAction, type ActionResult } from "@/server/errors";
import * as admin from "@/server/services/admin";
import * as orders from "@/server/services/orders";
import * as payouts from "@/server/services/payouts";
import * as engagement from "@/server/services/engagement";
import { moneyInput } from "@/schemas/listing";
import { str } from "@/lib/utils";
import type { CommissionScope, CommissionType, PayoutStatus, VendorStatus, VerificationStatus } from "@/generated/prisma/client";
import type { RoleKey } from "@/domain/permissions";

type Prev = ActionResult<unknown> | null;
const actor = async () => requireActor(await getActor());

export async function moderateListingAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const d = String(fd.get("decision"));
    if (d !== "APPROVE" && d !== "REJECT" && d !== "SUSPEND") throw invalid("Invalid decision.");
    await admin.moderateListing(await actor(), String(fd.get("listingId")), d, str(fd, "reason"));
  }, "Listing moderated.");
}

export async function vendorStatusAction(_: Prev, fd: FormData) {
  return runAction(async () => admin.setVendorStatus(await actor(), String(fd.get("vendorId")), String(fd.get("status")) as VendorStatus, str(fd, "reason")), "Vendor updated.");
}

export async function verificationStatusAction(_: Prev, fd: FormData) {
  return runAction(async () => admin.setVerificationStatus(await actor(), String(fd.get("vendorId")), String(fd.get("status")) as VerificationStatus, str(fd, "note")), "Verification updated.");
}

export async function userStatusAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const s = String(fd.get("status"));
    if (s !== "ACTIVE" && s !== "SUSPENDED") throw invalid("Invalid status.");
    await admin.setUserStatus(await actor(), String(fd.get("userId")), s, str(fd, "reason"));
  }, "User updated.");
}

export async function userRoleAction(_: Prev, fd: FormData) {
  return runAction(async () => admin.setUserRole(await actor(), String(fd.get("userId")), String(fd.get("role")) as RoleKey, fd.get("grant") === "1"), "Roles updated.");
}

export async function commissionAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const fixed = str(fd, "fixed");
    await admin.upsertCommissionRule(await actor(), {
      id: str(fd, "id"),
      scope: String(fd.get("scope")) as CommissionScope,
      categoryId: str(fd, "categoryId") ?? null,
      vendorId: str(fd, "vendorId") ?? null,
      type: String(fd.get("type")) as CommissionType,
      percent: Number(fd.get("percent") ?? 0) || 0,
      fixedMinor: fixed ? moneyInput.parse(fixed) : 0,
      isActive: fd.get("isActive") === "on",
    });
  }, "Commission rule saved.");
}

export async function categoryAction(_: Prev, fd: FormData) {
  return runAction(
    async () =>
      admin.saveCategory(await actor(), {
        id: str(fd, "id"),
        name: String(fd.get("name") ?? ""),
        parentId: str(fd, "parentId") ?? null,
        sortOrder: Number(fd.get("sortOrder") ?? 0) || 0,
        isActive: fd.get("isActive") === "on",
      }),
    "Category saved.",
  );
}

export async function settingAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const key = String(fd.get("key"));
    const kind = String(fd.get("kind"));
    const value = kind === "boolean" ? fd.get("value") === "on" : Number(fd.get("value"));
    if (kind === "number" && !Number.isFinite(value)) throw invalid("Enter a number.");
    await admin.updateSetting(await actor(), key, value);
  }, "Setting saved.");
}

export async function payoutStatusAction(_: Prev, fd: FormData) {
  return runAction(async () => payouts.updatePayoutStatus(await actor(), String(fd.get("payoutId")), String(fd.get("to")) as PayoutStatus, { reference: str(fd, "reference"), note: str(fd, "note") }), "Payout updated.");
}

export async function refundDecisionAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const amount = str(fd, "amount");
    await orders.decideRefund(await actor(), String(fd.get("refundId")), fd.get("approve") === "1", amount ? moneyInput.parse(amount) : undefined);
  }, "Refund decided.");
}

export async function disputeResolveAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const outcome = String(fd.get("outcome")) === "refund" ? "refund" : "release";
    const amount = str(fd, "amount");
    const resolution = str(fd, "resolution");
    if (!resolution) throw invalid("Write a resolution note.");
    await orders.resolveDispute(await actor(), String(fd.get("disputeId")), outcome, resolution, amount ? moneyInput.parse(amount) : undefined);
  }, "Dispute resolved.");
}

export async function adminOrderAction(_: Prev, fd: FormData) {
  return runAction(async () => orders.transitionVendorOrder(await actor(), String(fd.get("vendorOrderId")), String(fd.get("to")) as never, { note: str(fd, "note") }), "Order updated.");
}

export async function reportHandleAction(_: Prev, fd: FormData) {
  return runAction(async () => admin.handleReport(await actor(), String(fd.get("reportId")), String(fd.get("status")) === "RESOLVED" ? "RESOLVED" : "DISMISSED"), "Report handled.");
}

export async function reviewModerateAction(_: Prev, fd: FormData) {
  return runAction(async () => engagement.moderateReview(await actor(), String(fd.get("reviewId")), String(fd.get("status")) === "HIDDEN" ? "HIDDEN" : "PUBLISHED", str(fd, "reason")), "Review updated.");
}

export async function broadcastAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const n = await admin.broadcast(await actor(), String(fd.get("title") ?? "").slice(0, 100), String(fd.get("body") ?? "").slice(0, 500));
    return n;
  }, "Notification sent.");
}

export async function ticketReplyAction(_: Prev, fd: FormData) {
  return runAction(async () => engagement.replyTicket(await actor(), String(fd.get("ticketId")), String(fd.get("body") ?? "")), "Reply sent.");
}
