import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonBody, keepGuest, reply, sameOrigin, sinceOf, visitor } from "@/server/chat-http";
import { roomToken } from "@/server/chat-bus";
import { answerChat, assertOwnChat, chatState, endChat, rateChat, requestHuman, sendMessage, summarise } from "@/server/services/live-chat";

type Ctx = { params: Promise<{ id: string }> };

/** One chat, for the customer it belongs to. Everyone else gets "not found". */
export const GET = (req: NextRequest, { params }: Ctx) =>
  reply(async () => {
    const url = new URL(req.url);
    return chatState(await visitor(), (await params).id, { since: sinceOf(url), visible: url.searchParams.get("visible") === "1" });
  });

const action = z.discriminatedUnion("do", [
  z.object({ do: z.literal("send"), body: z.string().max(4000), clientId: z.string().max(64) }),
  z.object({ do: z.literal("answer"), page: z.string().max(200).optional() }),
  z.object({ do: z.literal("human") }),
  z.object({ do: z.literal("end"), solved: z.boolean() }),
  z.object({ do: z.literal("rate"), rating: z.number() }),
  z.object({ do: z.literal("connect") }),
]);

export const POST = (req: NextRequest, { params }: Ctx) =>
  reply(async () => {
    sameOrigin(req);
    const { id } = await params;
    const input = action.parse(await jsonBody(req));
    const v = await visitor();
    switch (input.do) {
      case "send": {
        const r = await sendMessage(v, id, input);
        if (v.token) await keepGuest(v.token); // 24 hours from the newest message
        return r;
      }
      case "answer": {
        const { handedOver } = await answerChat(v, id, input.page ?? null);
        if (handedOver) after(() => summarise(id));
        return {};
      }
      case "human":
        if (await requestHuman(v, id)) after(() => summarise(id));
        return {};
      case "end":
        return void (await endChat(v, id, input.solved));
      case "rate":
        return void (await rateChat(v, id, input.rating));
      case "connect":
        await assertOwnChat(v, id);
        return { token: await roomToken(id, "customer") };
    }
  });
