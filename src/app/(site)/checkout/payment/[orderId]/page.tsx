import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckCircle2, Clock, ShieldCheck, XCircle } from "lucide-react";
import { requirePageActor } from "@/server/auth/session";
import { paymentStatusForBuyer, HOSTED_PAYMENT_WINDOW_MIN } from "@/server/services/payments";
import { orNotFound } from "@/server/page-helpers";
import { ButtonLink, PageSkeleton } from "@/components/ui/primitives";
import { PaymentPoll, RetryPaymentButton } from "@/components/commerce/payment-status";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Payment", robots: { index: false } };

type Props = { params: Promise<{ orderId: string }>; searchParams: Promise<{ cancelled?: string }> };

export default function PaymentStatusPage(props: Props) {
  return (
    <div className="container-vt max-w-xl py-12">
      <Suspense fallback={<PageSkeleton />}>
        <Content {...props} />
      </Suspense>
    </div>
  );
}

/**
 * Where the gateway sends the buyer back. Arriving here proves nothing: the page
 * asks the gateway server-to-server (and the webhook may already have landed)
 * before it shows "paid".
 */
async function Content({ params, searchParams }: Props) {
  const { orderId } = await params;
  const { cancelled } = await searchParams;
  const actor = await requirePageActor(`/checkout/payment/${orderId}`);
  const s = await orNotFound(paymentStatusForBuyer(actor, orderId, { reconcile: true }));
  const total = formatMoney(s.order.grandTotal, s.order.currency);

  if (s.state === "PAID") {
    return (
      <div className="text-center">
        <CheckCircle2 className="mx-auto h-14 w-14 text-success" strokeWidth={1.5} />
        <h1 className="mt-4 text-4xl font-semibold">Payment received</h1>
        <p className="mt-2 text-ink-3">
          We&apos;ve confirmed your payment of {total} for order <b className="text-ink">{s.order.number}</b>. Sellers are preparing your items.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <ButtonLink href={`/order/${s.order.id}/confirmation`}>View order</ButtonLink>
          <ButtonLink href="/" variant="outline">Keep shopping</ButtonLink>
        </div>
      </div>
    );
  }

  if (s.state === "CANCELLED") {
    return (
      <div className="text-center">
        <XCircle className="mx-auto h-14 w-14 text-ink-4" strokeWidth={1.5} />
        <h1 className="mt-4 text-4xl font-semibold">Order cancelled</h1>
        <p className="mt-2 text-ink-3">
          Order <b className="text-ink">{s.order.number}</b> was cancelled because payment wasn&apos;t completed within {HOSTED_PAYMENT_WINDOW_MIN} minutes.{" "}
          {s.refundDue ? "A payment reached us after that, so our team will refund it in full — you don't need to do anything." : "No money was taken."}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <ButtonLink href="/cart">Back to cart</ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <div className="text-center">
      <Clock className="mx-auto h-14 w-14 text-gold" strokeWidth={1.5} />
      <h1 className="mt-4 text-4xl font-semibold">{cancelled ? "Payment not completed" : "Waiting for payment"}</h1>
      <p className="mt-2 text-ink-3">
        Order <b className="text-ink">{s.order.number}</b> · {total} via {s.providerLabel}.{" "}
        {s.state === "WAITING" && !cancelled
          ? "If you've just paid, this page updates on its own once the payment is confirmed."
          : "Your items are reserved for a short while — you can try again."}
      </p>
      {s.state === "WAITING" && !cancelled && <PaymentPoll />}
      <div className="mt-6 flex flex-col items-center gap-3">
        {s.state === "WAITING" ? (
          <ButtonLink href={`/pay/${s.order.id}`} prefetch={false}>Continue to secure payment</ButtonLink>
        ) : s.canRetry ? (
          <RetryPaymentButton orderId={s.order.id} />
        ) : (
          <p className="text-sm text-ink-3">Online payment is unavailable right now. Please try again later or contact support.</p>
        )}
        <ButtonLink href={`/account/orders/${s.order.id}`} variant="ghost" size="sm">View order details</ButtonLink>
      </div>
      <p className="mt-8 flex items-center justify-center gap-1.5 text-[13px] text-ink-4">
        <ShieldCheck className="h-4 w-4" /> Card details are entered on {s.providerLabel}&apos;s secure page — Vintology never sees them.
      </p>
    </div>
  );
}
