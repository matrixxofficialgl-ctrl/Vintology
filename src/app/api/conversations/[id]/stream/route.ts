import { getActor } from "@/server/auth/session";
import { assertParticipant, bus } from "@/server/services/messaging";

/**
 * Server-Sent Events stream of "new message" pings for one conversation.
 * Participants only. Clients re-fetch on ping, so no message content crosses
 * this channel. Behind multiple instances, swap `bus` for Redis pub/sub.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const actor = await getActor();
  if (!actor) return new Response("Unauthorized", { status: 401 });
  try {
    await assertParticipant(actor, id);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (s: string) => {
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          cleanup();
        }
      };
      send("retry: 5000\n\n");
      const unsub = bus.subscribe(id, (p) => send(`event: message\ndata: ${JSON.stringify({ id: p.id })}\n\n`));
      const ping = setInterval(() => send(": ping\n\n"), 25_000);
      cleanup = () => {
        clearInterval(ping);
        unsub();
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
}
