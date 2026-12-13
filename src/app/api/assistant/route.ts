import { NextResponse, type NextRequest } from "next/server";
import { getActor, clientIp } from "@/server/auth/session";
import { assistantBootstrap, handleAssistantRequest } from "@/server/services/assistant";

/**
 * VINTOLOGY Assistant endpoint.
 *  GET  → { enabled, signedIn, suggestions } for the widget (role resolved server-side)
 *  POST → streamed text/plain answer. Same-origin only; the browser never sees
 *         model names, Cloudflare credentials, prompts or account context.
 */
export async function GET() {
  const actor = await getActor();
  return NextResponse.json(await assistantBootstrap(actor), { headers: { "cache-control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== req.headers.get("host")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (Number(req.headers.get("content-length") ?? 0) > 32_000) {
    return new Response("Your message is too long.", { status: 413 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const [actor, ip] = await Promise.all([getActor(), clientIp()]);
  return handleAssistantRequest({ actor, ip: ip ?? "unknown", body, signal: req.signal });
}
