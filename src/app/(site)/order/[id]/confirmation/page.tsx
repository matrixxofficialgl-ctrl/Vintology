import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckCircle2 } from "lucide-react";
import { requirePageActor } from "@/server/auth/session";
import { getBuyerOrder } from "@/server/services/orders";
import { orNotFound } from "@/server/page-helpers";
import { ButtonLink, PageSkeleton } from "@/components/ui/primitives";
import { OrderStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { DELIVERY_METHODS, type DeliveryMethod } from "@/domain/pricing";
import { bankTransferDetails, hostedProviderKeys } from "@/server/payments";

export const metadata: Metadata = { title: "Order placed", robots: { index: false } };

type Props = { params: Promise<{ id: string }> };

export default function ConfirmationPage(props: Props) {
  return (
    <div className="container-vt max-w-3xl py-12">
      <Suspense fallback={<PageSkeleton />}>
        <Content {...props} />
      </Suspense>
    </div>
  );
}

async function Content({ params }: Props) {
  const { id } = await params;
  const actor = await requirePageActor(`/order/${id}/confirmation`);
  const order = await orNotFound(getBuyerOrder(actor, id));
  const addr = order.shippingAddress as { fullName?: string; line1?: string; city?: string; phone?: string };
  return (
    <div className="space-y-8">
      <div className="text-center">
        <CheckCircle2 className="mx-auto h-14 w-14 text-success" strokeWidth={1.5} />
        <h1 className="mt-4 text-5xl font-semibold">Thank you!</h1>
        <p className="mt-2 text-ink-3">
          Order <b className="text-ink">{order.number}</b> has been placed. We&apos;ve sent a confirmation to your inbox.
        </p>
        {hostedProviderKeys().includes(order.paymentMethod) && order.vendorOrders.every((vo) => vo.status === "PENDING_PAYMENT") && (
          <p className="mx-auto mt-4 max-w-md rounded-2xl bg-warning-wash p-4 text-sm text-warning">
            We haven&apos;t received payment for this order yet.{" "}
            <a href={`/checkout/payment/${order.id}`} className="font-semibold underline">Complete payment</a>
          </p>
        )}
        {order.paymentMethod === "bank_transfer" && (
          <div className="mx-auto mt-4 max-w-md rounded-2xl bg-info-wash p-4 text-left text-sm text-info">
            <p>
              Please transfer {formatMoney(order.grandTotal, order.currency)} using reference <b>{order.number}</b>. Your sellers will start processing once we confirm payment.
            </p>
            {bankTransferDetails() ? (
              <p className="mt-2 whitespace-pre-line font-medium">{bankTransferDetails()}</p>
            ) : (
              <p className="mt-2">Please contact support for the bank account details before transferring.</p>
            )}
          </div>
        )}
      </div>
      <div className="card divide-y divide-line">
        {order.vendorOrders.map((vo) => (
          <div key={vo.id} className="p-5">
            <div className="mb-2 flex items-center justify-between">
              <p className="font-semibold">{vo.vendor.store?.name ?? "Seller"}</p>
              <OrderStatusBadge status={vo.status} />
            </div>
            <ul className="space-y-1 text-sm text-ink-2">
              {vo.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-4">
                  <span>{i.quantity} × {i.titleSnapshot} <span className="text-ink-4">({i.variantName})</span></span>
                  <span className="tabular-nums">{formatMoney(i.lineTotal, order.currency)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] text-ink-4">{DELIVERY_METHODS[vo.deliveryMethod as DeliveryMethod]?.label ?? vo.deliveryMethod}</p>
          </div>
        ))}
        <div className="grid grid-cols-1 gap-4 p-5 text-sm sm:grid-cols-2">
          <div>
            <p className="font-semibold">Delivering to</p>
            <p className="text-ink-3">{addr.fullName}<br />{addr.line1}, {addr.city}<br />{addr.phone}</p>
          </div>
          <div className="space-y-1 sm:text-right">
            <p>Subtotal: <span className="tabular-nums">{formatMoney(order.subtotal, order.currency)}</span></p>
            <p>Delivery: <span className="tabular-nums">{formatMoney(order.shippingTotal, order.currency)}</span></p>
            {Number(order.discountTotal) > 0 && <p className="text-success">Discount: −{formatMoney(order.discountTotal, order.currency)}</p>}
            <p className="text-lg font-semibold">Total: {formatMoney(order.grandTotal, order.currency)}</p>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <ButtonLink href={`/account/orders/${order.id}`}>Track your order</ButtonLink>
        <ButtonLink href="/" variant="outline">Continue shopping</ButtonLink>
      </div>
    </div>
  );
}
