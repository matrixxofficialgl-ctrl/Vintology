import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/server/auth/session";
import { checkoutRedirectFor } from "@/server/services/payments";

/**
 * Hands the buyer over to the gateway's hosted checkout. The target URL is read
 * from our own payment row (never from the query string) and must be on the
 * provider's allowlisted host, so this can't be used as an open redirect.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const back = new URL(`/checkout/payment/${encodeURIComponent(orderId)}`, req.nextUrl.origin);
  const actor = await getActor();
  if (!actor) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(back.pathname)}`, req.nextUrl.origin), 303);
  const target = await checkoutRedirectFor(actor, orderId).catch(() => null);
  const res = NextResponse.redirect(target ?? back, 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
