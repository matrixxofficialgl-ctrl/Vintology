import type { NextRequest } from "next/server";
import { z } from "zod";
import { clientIp } from "@/server/auth/session";
import { jsonBody, keepGuest, reply, sameOrigin, visitor } from "@/server/chat-http";
import { AppError } from "@/server/errors";
import { chatOverview, startChat } from "@/server/services/live-chat";
import { verifyTurnstile } from "@/server/turnstile";

/** GET: is the live chat on, and my chats. POST: start a chat; guests pass Turnstile first. */
export const GET = () => reply(async () => chatOverview(await visitor()));

const start = z.object({ body: z.string().max(4000), clientId: z.string().max(64), name: z.string().max(200).optional(), email: z.string().max(200).optional(), check: z.string().max(4096).optional() });

export const POST = (req: NextRequest) =>
  reply(async () => {
    sameOrigin(req);
    const { check, ...input } = start.parse(await jsonBody(req));
    const [v, ip] = await Promise.all([visitor(), clientIp()]);
    if (!v.actor && !(await verifyTurnstile(check, ip, "chat"))) throw new AppError("CHECK_FAILED", "The security check didn't pass. Please try again.", 403);
    const { token, ...r } = await startChat(v, input, ip);
    if (token) await keepGuest(token);
    return r;
  });
