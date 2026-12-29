import type { NextRequest } from "next/server";
import { z } from "zod";
import { getActor } from "@/server/auth/session";
import { requirePermission } from "@/server/auth/actor";
import { jsonBody, reply, sameOrigin, sinceOf } from "@/server/chat-http";
import { roomToken } from "@/server/chat-bus";
import { agentReply, agentState } from "@/server/services/live-chat-staff";
import { workable } from "@/server/services/support";
import { db } from "@/server/db";

type Ctx = { params: Promise<{ id: string }> };

/** The live part of a chat in the Support Centre: read, answer, connect. */
export const GET = (req: NextRequest, { params }: Ctx) =>
  reply(async () => {
    const actor = requirePermission(await getActor(), "support.handle");
    const url = new URL(req.url);
    return agentState(actor, (await params).id, { since: sinceOf(url), visible: url.searchParams.get("visible") === "1" });
  });

const action = z.discriminatedUnion("do", [z.object({ do: z.literal("send"), body: z.string().max(4000), clientId: z.string().regex(/^[\w-]{8,64}$/) }), z.object({ do: z.literal("connect") })]);

export const POST = (req: NextRequest, { params }: Ctx) =>
  reply(async () => {
    sameOrigin(req);
    const actor = requirePermission(await getActor(), "support.handle");
    const { id } = await params;
    const input = action.parse(await jsonBody(req));
    if (input.do === "send") return void (await agentReply(actor, id, input.body, input.clientId));
    await workable(db, actor, id);
    return { token: await roomToken(id, "agent") };
  });
