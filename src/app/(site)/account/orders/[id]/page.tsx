import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { getBuyerOrder } from "@/server/services/orders";
import { orNotFound } from "@/server/page-helpers";
import { allowedTransitions, ORDER_STATUS_LABEL, type OrderStatus } from "@/domain/order-state";
import { DELIVERY_METHODS, type DeliveryMethod } from "@/domain/pricing";
import { ActionButton } from "@/components/ui/action-button";
import { buyerOrderAction } from "@/app/actions/shop";
import { DisputeDialog, ReturnDialog, ReviewDialog } from "@/components/commerce/order-forms";
import { PageHeader } from "@/components/ui/primitives";
import { OrderStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Order details", robots: { index: false } };

const BUYER_ACTION: Partial<Record<OrderStatus, { label: string; confirm: string; variant: "primary" | "outline" }>> = {
  COMPLETED: { label: "Confirm received", confirm: "Confirm you received everything in good condition? This releases payment to the seller.", variant: "primary" },
  CANCELLED: { label: "Cancel order", confirm: "Cancel this order?", variant: "outline" },
  CANCELLATION_REQUESTED: { label: "Request cancellation", confirm: "Ask the seller to cancel this order?", variant: "outline" },
};

export default function OrderDetail({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Gate path="/account/orders">
      {async (actor) => {
        const { id } = await params;
        const o = await orNotFound(getBuyerOrder(actor, id));
        const addr = o.shippingAddress as Record<string, string>;
        return (
          <div className="space-y-6">
            <PageHeader eyebrow={<Link href="/account/orders" className="hover:underline">← Orders</Link>} title={`Order ${o.number}`} description={`Placed ${formatDate(o.placedAt, true)} · ${o.paymentMethod.replace("_", " ")}`} actions={<OrderStatusBadge status={o.status} />} />
            {o.vendorOrders.map((vo) => {
              const actions = allowedTransitions(vo.status as OrderStatus, "BUYER").filter((s) => BUYER_ACTION[s]);
              const canReturn = vo.status === "DELIVERED";
              const canReview = vo.status === "DELIVERED" || vo.status === "COMPLETED";
              const canDispute = allowedTransitions(vo.status as OrderStatus, "BUYER").includes("DISPUTED") && !vo.disputes.some((d) => !["RESOLVED", "CLOSED"].includes(d.status));
              return (
                <section key={vo.id} className="card overflow-hidden">
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper-2/60 px-5 py-3">
                    <div>
                      {vo.vendor.store ? <Link href={`/store/${vo.vendor.store.slug}`} className="font-semibold hover:text-gold-ink">{vo.vendor.store.name}</Link> : <span className="font-semibold">Seller</span>}
                      <p className="text-[12px] text-ink-4">{DELIVERY_METHODS[vo.deliveryMethod as DeliveryMethod]?.label}{vo.trackingNumber ? ` · ${vo.carrier ?? "Courier"} #${vo.trackingNumber}` : ""}</p>
                    </div>
                    <OrderStatusBadge status={vo.status} />
                  </header>
                  <ul className="divide-y divide-line">
                    {vo.items.map((i) => {
                      const reviewed = new Set(i.reviews.map((r) => r.target));
                      const productTarget = i.listing.kind === "SERVICE" ? "SERVICE" : "PRODUCT";
                      return (
                        <li key={i.id} className="flex flex-wrap gap-4 p-5">
                          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-paper-2">
                            {i.imageUrl && <Image src={i.imageUrl} alt="" fill sizes="80px" className="object-cover" />}
                          </div>
                          <div className="min-w-0 flex-1">
                            <Link href={`/product/${i.listing.slug}`} className="font-medium hover:text-gold-ink">{i.titleSnapshot}</Link>
                            <p className="text-[13px] text-ink-4">{i.variantName} · Qty {i.quantity} · {formatMoney(i.unitPrice, o.currency)} each{i.offerId ? " · bargained price" : ""}</p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {canReview && !reviewed.has(productTarget) && <ReviewDialog orderItemId={i.id} target={productTarget} label="Review item" />}
                              {canReview && !reviewed.has("SELLER") && <ReviewDialog orderItemId={i.id} target="SELLER" label="Rate seller" />}
                              {canReturn && <ReturnDialog orderItemId={i.id} vendorOrderId={vo.id} />}
                            </div>
                          </div>
                          <p className="font-semibold tabular-nums">{formatMoney(i.lineTotal, o.currency)}</p>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="grid grid-cols-1 gap-6 border-t border-line p-5 md:grid-cols-[minmax(0,1fr)_auto]">
                    <ol className="space-y-2 text-sm">
                      {vo.history.map((h) => (
                        <li key={h.id} className="flex gap-3">
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gold" />
                          <span>
                            <b>{ORDER_STATUS_LABEL[h.toStatus as OrderStatus] ?? h.toStatus}</b>
                            <span className="text-ink-4"> · {formatDate(h.createdAt, true)}</span>
                            {h.note && <span className="block text-[13px] text-ink-3">{h.note}</span>}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <div className="flex flex-col items-end gap-2">
                      {actions.map((to) => (
                        <ActionButton key={to} action={buyerOrderAction} fields={{ op: to, vendorOrderId: vo.id }} confirm={BUYER_ACTION[to]!.confirm} variant={BUYER_ACTION[to]!.variant}>
                          {BUYER_ACTION[to]!.label}
                        </ActionButton>
                      ))}
                      {canDispute && <DisputeDialog vendorOrderId={vo.id} />}
                      {vo.refunds.map((r) => <p key={r.id} className="text-[13px] text-ink-3">Refund {formatMoney(r.amount, o.currency)} — {r.status.toLowerCase()}</p>)}
                      {vo.disputes.map((d) => <p key={d.id} className="text-[13px] text-ink-3">Dispute — {d.status.toLowerCase().replace("_", " ")}</p>)}
                    </div>
                  </div>
                </section>
              );
            })}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="card p-5 text-sm">
                <h2 className="mb-2 text-xl font-semibold">Delivery address</h2>
                <p className="text-ink-3">{addr.fullName}<br />{addr.line1}{addr.line2 ? `, ${addr.line2}` : ""}<br />{addr.city}{addr.postalCode ? ` ${addr.postalCode}` : ""}<br />{addr.phone}</p>
              </div>
              <div className="card space-y-1 p-5 text-sm">
                <h2 className="mb-2 text-xl font-semibold">Payment</h2>
                <p className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{formatMoney(o.subtotal, o.currency)}</span></p>
                <p className="flex justify-between"><span>Delivery</span><span className="tabular-nums">{formatMoney(o.shippingTotal, o.currency)}</span></p>
                {Number(o.discountTotal) > 0 && <p className="flex justify-between text-success"><span>Discounts</span><span className="tabular-nums">−{formatMoney(o.discountTotal, o.currency)}</span></p>}
                <p className="flex justify-between border-t border-line pt-2 text-base font-semibold"><span>Total</span><span className="tabular-nums">{formatMoney(o.grandTotal, o.currency)}</span></p>
                {o.payments.map((p, n) => <p key={n} className="text-[12px] text-ink-4">{p.provider} · {p.status.toLowerCase()} · {formatDate(p.createdAt)}</p>)}
              </div>
            </div>
          </div>
        );
      }}
    </Gate>
  );
}
