import type { NextRequest } from "next/server";
import { reply, sameOrigin, visitor } from "@/server/chat-http";
import { AppError, invalid } from "@/server/errors";
import { assertOwnChat, sendFile } from "@/server/services/live-chat";
import { CHAT_LIMITS } from "@/domain/live-chat";

/** A photo or PDF from the customer. Checked by content, stored privately. */
export const POST = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  reply(async () => {
    sameOrigin(req);
    const { id } = await params;
    const v = await visitor();
    await assertOwnChat(v, id); // before reading the file
    const declared = Number(req.headers.get("content-length") ?? NaN);
    if (!(declared <= CHAT_LIMITS.file + 64 * 1024)) throw new AppError("TOO_LARGE", `Files can be up to ${CHAT_LIMITS.file / 1024 / 1024} MB.`, 413);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw invalid("No file received.");
    if (file.size > CHAT_LIMITS.file) throw new AppError("TOO_LARGE", `Files can be up to ${CHAT_LIMITS.file / 1024 / 1024} MB.`, 413);
    await sendFile(v, id, { bytes: Buffer.from(await file.arrayBuffer()), name: file.name, clientId: String(form.get("clientId") ?? "") });
  });
