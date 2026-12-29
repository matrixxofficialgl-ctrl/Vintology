import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { onCloudflare } from "./db";

/**
 * Tells open chat windows that something changed (cf/chat-room.mjs). Only that:
 * the browser then reads the chat through the normal, access-checked route, so no
 * message ever passes through here. Without it, chats still update by polling.
 */
export const AGENTS_ROOM = "agents";

const rooms = () => {
  if (!onCloudflare) return null;
  try {
    return getCloudflareContext().env.CHAT ?? null;
  } catch {
    return null;
  }
};

/** Call after the change is committed. Never throws. */
export async function chatChanged(ticketId: string) {
  const ns = rooms();
  if (!ns) return;
  const sent = await Promise.allSettled([ticketId, AGENTS_ROOM].map(async (room) => ns.getByName(room).changed(ticketId)));
  for (const r of sent) if (r.status === "rejected") console.error("[chat] update not announced", r.reason instanceof Error ? r.reason.message : r.reason);
}

/** Single-use code to open the live connection, valid for a minute. Null when there is no live connection here. */
export async function roomToken(room: string, role: "customer" | "agent"): Promise<string | null> {
  const ns = rooms();
  if (!ns) return null;
  try {
    return await ns.getByName(room).issue(role);
  } catch (e) {
    console.error("[chat] no live connection", e instanceof Error ? e.message : e);
    return null;
  }
}
