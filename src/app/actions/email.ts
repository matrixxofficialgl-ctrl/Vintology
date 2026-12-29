"use server";

import { getActor } from "@/server/auth/session";
import { requireActor } from "@/server/auth/actor";
import { runAction, type ActionResult } from "@/server/errors";
import * as email from "@/server/services/email-support";
import { AUTO_CATEGORIES } from "@/domain/email-support";
import { str } from "@/lib/utils";

type Prev = ActionResult<unknown> | null;
const actor = async () => requireActor(await getActor());
const field = (fd: FormData, key: string) => String(fd.get(key) ?? "");

export async function emailReplyAction(prev: Prev, fd: FormData) {
  const send = fd.get("send") === "1";
  return runAction(
    async () => email.saveReply(await actor(), field(fd, "ticketId"), { replyId: str(fd, "replyId"), seenEmailId: str(fd, "seenEmailId"), body: field(fd, "body"), send }),
    send ? "Approved. It will be sent in a minute or two." : "Draft saved.",
  );
}
export async function emailRejectAction(_: Prev, fd: FormData) {
  return runAction(async () => email.rejectReply(await actor(), field(fd, "ticketId"), field(fd, "replyId")), "Reply rejected.");
}
export async function emailEscalateAction(_: Prev, fd: FormData) {
  return runAction(async () => email.escalateEmail(await actor(), field(fd, "ticketId"), field(fd, "reason")), "Escalated. The support team was told.");
}
export async function emailCategoryAction(_: Prev, fd: FormData) {
  return runAction(async () => email.setEmailCategory(await actor(), field(fd, "ticketId"), field(fd, "category")), "Topic saved.");
}
export async function emailStopAction() {
  return runAction(async () => email.stopAutomaticReplies(await actor()), "Automatic replies are off.");
}
export async function emailSettingsAction(_: Prev, fd: FormData) {
  return runAction(
    async () =>
      email.saveEmailSettings(await actor(), {
        mode: fd.get("automatic") === "on" ? "SAFE_AUTO" : "MANUAL",
        allowed: AUTO_CATEGORIES.filter((c) => fd.get(c) === "on"),
        acknowledge: fd.get("acknowledge") === "on",
        ackHours: Number(fd.get("ackHours")),
        hourlyLimit: Number(fd.get("hourlyLimit")),
        minConfidence: Number(fd.get("minConfidence")) / 100,
        facts: field(fd, "facts"),
      }),
    "Settings saved.",
  );
}
