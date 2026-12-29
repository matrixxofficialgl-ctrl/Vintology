import type { NextRequest } from "next/server";
import { z } from "zod";
import { getActor } from "@/server/auth/session";
import { requirePermission } from "@/server/auth/actor";
import { AGENTS_ROOM, roomToken } from "@/server/chat-bus";
import { jsonBody, reply, sameOrigin } from "@/server/chat-http";
import { presence } from "@/server/services/live-chat-staff";

/** Heartbeat of an open Support Centre, the "available" switch, and the code for its live connection. */
export const POST = (req: NextRequest) =>
  reply(async () => {
    sameOrigin(req);
    const actor = requirePermission(await getActor(), "support.handle");
    const { available, connect } = z.object({ available: z.boolean().optional(), connect: z.boolean().optional() }).parse(await jsonBody(req));
    return { ...(await presence(actor, available)), token: connect ? await roomToken(AGENTS_ROOM, "agent") : null };
  });
