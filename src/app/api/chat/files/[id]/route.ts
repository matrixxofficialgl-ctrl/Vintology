import type { NextRequest } from "next/server";
import { reply, visitor } from "@/server/chat-http";
import { readFile } from "@/server/services/live-chat";
import { AppError } from "@/server/errors";

/** A file from a chat. Access is checked on every request, so there is no link that could be passed on. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const f = await readFile(await visitor(), (await params).id);
    return new Response(f.bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "content-type": f.mime,
        // Images may show in the chat; a PDF is always downloaded.
        "content-disposition": `${f.mime.startsWith("image/") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  } catch (e) {
    return reply(async () => { throw e instanceof AppError ? e : new Error("file not readable", { cause: e }); });
  }
}
