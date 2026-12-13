import { handlePaymentWebhook } from "@/server/services/payments";

/**
 * Gateway webhooks (e.g. POST /api/payments/webhook/safepay).
 * The raw body is verified against the provider's signature before anything is
 * stored; processing is idempotent per provider event id. A 5xx asks the
 * gateway to retry; 2xx/4xx do not.
 */
export async function POST(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 64 * 1024) return Response.json({ error: "payload_too_large" }, { status: 413 });
  const raw = await req.text();
  const r = await handlePaymentWebhook(provider, raw, req.headers);
  return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
