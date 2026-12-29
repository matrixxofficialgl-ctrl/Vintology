"use server";

import { getActor } from "@/server/auth/session";
import { requireActor } from "@/server/auth/actor";
import { invalid, runAction, type ActionResult } from "@/server/errors";
import * as staff from "@/server/services/live-chat-staff";
import * as muse from "@/server/services/muse-support";
import { CHAT_SETTING_KEYS } from "@/server/services/live-chat";
import { TICKET_PRIORITIES } from "@/domain/support";

type Prev = ActionResult<unknown> | null;
const actor = async () => requireActor(await getActor());
const field = (fd: FormData, key: string) => String(fd.get(key) ?? "");

export async function chatTakeAction(_: Prev, fd: FormData) {
  return runAction(async () => staff.takeOver(await actor(), field(fd, "id")), "This chat is yours. The AI is paused.");
}
export async function chatTransferAction(_: Prev, fd: FormData) {
  return runAction(async () => staff.transferChat(await actor(), field(fd, "id"), field(fd, "toId"), field(fd, "note")), "Transferred. Your colleague was told.");
}
export async function chatResumeAiAction(_: Prev, fd: FormData) {
  return runAction(async () => staff.resumeAi(await actor(), field(fd, "id")), "The AI answers the next question.");
}
export async function chatEscalateAction(_: Prev, fd: FormData) {
  return runAction(async () => staff.escalateChat(await actor(), field(fd, "id"), field(fd, "reason")), "Escalated. The administrators were told.");
}
export async function chatLabelAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const priority = TICKET_PRIORITIES.find((p) => p === field(fd, "priority"));
    if (!priority) throw invalid("Choose a priority.");
    return staff.labelChat(await actor(), field(fd, "id"), { topic: field(fd, "topic"), priority, tags: field(fd, "tags").split(",").filter((t) => t.trim()) });
  }, "Saved.");
}
export async function chatStatusAction(_: Prev, fd: FormData) {
  return runAction(async () => staff.setChatStatus(await actor(), field(fd, "id"), field(fd, "status")), "Saved.");
}
export async function chatSettingAction(_: Prev, fd: FormData) {
  return runAction(async () => {
    const key = field(fd, "key");
    if (!Object.hasOwn(CHAT_SETTING_KEYS, key)) throw invalid("Unknown setting.");
    return staff.saveChatSetting(await actor(), key as keyof typeof CHAT_SETTING_KEYS, field(fd, "on") === "1");
  }, "Saved.");
}
export async function museKeyCreateAction(_: Prev, fd: FormData) {
  return runAction(async () => muse.createMuseKey(await actor(), { scopes: fd.getAll("scopes").map(String), days: Number(fd.get("days")) }), "Key created.");
}
export async function museKeyRevokeAction(_: Prev, fd: FormData) {
  return runAction(async () => muse.revokeMuseKey(await actor(), field(fd, "id")), "Key revoked.");
}
export async function museDraftAction(_: Prev, fd: FormData) {
  const approve = field(fd, "approve") === "1";
  return runAction(async () => muse.reviewDraft(await actor(), field(fd, "id"), approve), approve ? "Approved. Muse can send exactly this text." : "Draft rejected.");
}
export async function museProposalAction(_: Prev, fd: FormData) {
  const accept = field(fd, "accept") === "1";
  return runAction(async () => muse.reviewProposal(await actor(), field(fd, "id"), accept), accept ? "Added to what the AI may say." : "Suggestion rejected.");
}
