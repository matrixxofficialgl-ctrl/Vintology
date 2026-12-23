import { handlePaymentWebhook } from "@/server/services/payments";
import { readBodyCapped } from "@/server/body";

/**
 * Gateway webhooks (e.g. POST /api/payments/webhook/safepay).
 * The raw body is verified against the provider's signature before anything is
 * stored; processing is idempotent per provider event id. A 5xx asks the
 * gateway to retry; 2xx/4xx do not.
 */
export async function POST(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const raw = await readBodyCapped(req, 64 * 1024);
  if (raw === null) return Response.json({ error: "payload_too_large" }, { status: 413 });
  const r = await handlePaymentWebhook(provider, raw, req.headers);
  return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
