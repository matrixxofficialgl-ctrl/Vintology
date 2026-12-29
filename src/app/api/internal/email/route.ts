import { onCloudflare } from "@/server/db";
import { receiveEmail } from "@/server/services/email-inbox";

/**
 * An email for support@vintology.shop, handed over in-process by the Worker's
 * email handler (cf/worker.mjs). Protected like /api/internal/cron: the token only
 * exists in this isolate's memory during the call, so outside requests get 404.
 */
export async function POST(req: Request) {
  if (!onCloudflare) return new Response("Not found", { status: 404 });
  const tokens = (globalThis as { __VT_CRON_TOKENS?: Set<string> }).__VT_CRON_TOKENS;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!given || !tokens?.has(given)) return new Response("Not found", { status: 404 });
  const header = (name: string) => decodeURIComponent(req.headers.get(name) ?? "");
  const result = await receiveEmail(new Uint8Array(await req.arrayBuffer()), { from: header("x-envelope-from"), to: header("x-envelope-to"), truncated: req.headers.get("x-truncated") === "1" });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}
