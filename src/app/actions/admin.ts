"use server";

import { getActor } from "@/server/auth/session";
import { requireActor } from "@/server/auth/actor";
import { invalid, runAction, type ActionResult } from "@/server/errors";
import * as admin from "@/server/services/admin";
import * as orders from "@/server/services/orders";
import * as payouts from "@/server/services/payouts";
import * as engagement from "@/server/services/engagement";
import * as reputation from "@/server/services/reputation";
import * as assistant from "@/server/services/assistant";
import * as brands from "@/server/services/brands";
import * as staff from "@/server/services/staff";
import * as payments from "@/server/services/payments";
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

// ------------------------------------------------------------------ trust & reputation

export async function reputationRecomputeAction() {
  return runAction(async () => {
    const n = await reputation.requestRecalculation(await actor());
    return n;
  }, "Reputation recalculated for all members.");
}

export async function reputationAdjustAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const subject = String(fd.get("subject"));
    if (subject !== "USER" && subject !== "VENDOR") throw invalid("Choose a buyer or a store.");
    const id = String(fd.get("subjectId") ?? "").trim();
    if (!id) throw invalid("Enter the user or vendor ID.");
    await reputation.adjustReputation(await actor(), subject, id, Number(fd.get("points")), str(fd, "reason") ?? "");
  }, "Adjustment recorded.");
}

export async function earlyAdopterWindowAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const from = str(fd, "from");
    const until = str(fd, "until");
    if (!!from !== !!until) throw invalid("Set both dates, or clear both to turn the badge off.");
    const toIso = (d: string, end: boolean) => new Date(`${d}T${end ? "23:59:59.999" : "00:00:00.000"}Z`).toISOString();
    await reputation.setEarlyAdopterWindow(await actor(), from && until ? { from: toIso(from, false), until: toIso(until, true) } : null);
  }, "Early-adopter period saved; badges recalculated.");
}

// ------------------------------------------------------------------ assistant

export async function assistantSettingsAction(_: Prev, fd: FormData) {
  return runAction(async () => assistant.updateAssistantSettings(await actor(), { enabled: fd.get("enabled") === "on", model: String(fd.get("model") ?? "") }), "Assistant settings saved.");
}

// ------------------------------------------------------------------ brands

export async function brandSaveAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const id = str(fd, "id") ?? null;
    await brands.saveBrand(await actor(), id, { name: String(fd.get("name") ?? ""), slug: str(fd, "slug"), isActive: id ? fd.get("isActive") === "on" : true });
  }, "Brand saved.");
}

export async function brandActiveAction(_: Prev, fd: FormData) {
  return runAction(async () => brands.setBrandActive(await actor(), String(fd.get("id")), fd.get("active") === "1"), "Brand updated.");
}

export async function brandDeleteAction(_: Prev, fd: FormData) {
  return runAction(async () => brands.deleteBrand(await actor(), String(fd.get("id"))), "Brand deleted.");
}

export async function brandMergeAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const from = String(fd.get("from") ?? "");
    const into = String(fd.get("into") ?? "");
    if (!from || !into) throw invalid("Choose both brands.");
    return brands.mergeBrands(await actor(), from, into);
  }, "Brands merged.");
}

// ------------------------------------------------------------------ staff & roles

const roleForm = (fd: FormData) => ({ name: String(fd.get("name") ?? ""), description: str(fd, "description"), permissions: fd.getAll("perm") });

export async function roleCreateAction(_: Prev, fd: FormData) {
  return runAction(async () => void (await staff.createRole(await actor(), roleForm(fd))), "Role created.");
}

export async function roleUpdateAction(_: Prev, fd: FormData) {
  return runAction(async () => staff.updateRole(await actor(), String(fd.get("key")), roleForm(fd)), "Role saved.");
}

export async function roleResetAction(_: Prev, fd: FormData) {
  return runAction(async () => staff.resetRole(await actor(), String(fd.get("key"))), "Role reset to its defaults.");
}

export async function roleDeleteAction(_: Prev, fd: FormData) {
  return runAction(async () => staff.deleteRole(await actor(), String(fd.get("key"))), "Role deleted.");
}

export async function staffRoleAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const userId = str(fd, "userId");
    const email = str(fd, "email");
    if (!userId && !email) throw invalid("Enter the person's email address.", { email: ["Enter an email address."] });
    await staff.setStaffRole(await actor(), { userId, email }, String(fd.get("role") ?? ""), fd.get("grant") !== "0");
  }, "Staff access updated.");
}

export async function paymentReviewResolveAction(_: Prev, fd: FormData) {
  return runAction(async () => payments.resolvePaymentReview(await actor(), String(fd.get("paymentId")), str(fd, "note") ?? ""), "Marked as handled.");
}

// ------------------------------------------------------------------ tags (admin server actions)

import * as tags from "@/server/services/tags";
import * as labels from "@/server/services/customer-labels";

export async function createTagAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    return tags.createTag(await actor(), {
      name: String(fd.get("name")),
      slug: String(fd.get("slug")),
      color: str(fd, "color") ?? null,
      description: str(fd, "description") ?? null,
      sortOrder: Number(fd.get("sortOrder") ?? 0),
    });
  }, "Tag created.");
}

export async function updateTagAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    return tags.updateTag(await actor(), String(fd.get("tagId")), {
      name: str(fd, "name") ?? undefined,
      slug: str(fd, "slug") ?? undefined,
      color: str(fd, "color") ?? null,
      description: str(fd, "description") ?? null,
      sortOrder: fd.get("sortOrder") != null ? Number(fd.get("sortOrder")) : undefined,
      isActive: fd.get("isActive") === "true",
    });
  }, "Tag updated.");
}

export async function deleteTagAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    await tags.deleteTag(await actor(), String(fd.get("tagId")), fd.get("force") === "true");
  }, "Tag deleted.");
}

export async function setListingTagsAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const tagIds = fd.getAll("tagIds").map(String).filter(Boolean);
    await tags.setListingTags(await actor(), String(fd.get("listingId")), tagIds);
  }, "Tags updated.");
}

export async function customerAccountStatsAction() {
  return runAction(async () => admin.customerAccountStats(await actor()));
}

export async function taggedProductStatsAction() {
  return runAction(async () => admin.taggedProductStats(await actor()));
}

// ------------------------------------------------------------------ customer labels (admin server actions)

export async function createLabelAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    return labels.createLabel(await actor(), {
      name: String(fd.get("name")),
      slug: String(fd.get("slug")),
      color: str(fd, "color") ?? null,
      description: str(fd, "description") ?? null,
    });
  }, "Label created.");
}

export async function updateLabelAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    return labels.updateLabel(await actor(), String(fd.get("labelId")), {
      name: str(fd, "name") ?? undefined,
      slug: str(fd, "slug") ?? undefined,
      color: str(fd, "color") ?? null,
      description: str(fd, "description") ?? null,
      isActive: fd.get("isActive") === "true",
    });
  }, "Label updated.");
}

export async function assignLabelAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    await labels.assignLabel(await actor(), String(fd.get("userId")), String(fd.get("labelId")), str(fd, "note") ?? undefined);
  }, "Label assigned.");
}

export async function removeLabelAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    await labels.removeLabel(await actor(), String(fd.get("userId")), String(fd.get("labelId")));
  }, "Label removed.");
}
