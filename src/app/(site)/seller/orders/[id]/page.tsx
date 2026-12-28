import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { SellerGate } from "@/components/seller/seller-gate";
import { getVendorOrder } from "@/server/services/orders";
import { orNotFound } from "@/server/page-helpers";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/domain/order-state";
import { DELIVERY_METHODS, type DeliveryMethod } from "@/domain/pricing";
import { VendorOrderActions } from "@/components/seller/vendor-order-actions";
import { Card, PageHeader } from "@/components/ui/primitives";
import { OrderStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Order", robots: { index: false } };

export default function SellerOrder({ params }: { params: Promise<{ id: string }> }) {
  return (
    <SellerGate path="/seller/orders">
      {async (actor) => {
        const { id } = await params;
        const vo = await orNotFound(getVendorOrder(actor, id));
        const a = vo.order.shippingAddress as Record<string, string>;
        return (
          <div className="space-y-6">
            <PageHeader eyebrow={<Link href="/seller/orders" className="hover:underline">← Orders</Link>} title={`Order ${vo.order.number}`} description={`${formatDate(vo.order.placedAt, true)} · ${vo.order.paymentMethod.replace("_", " ")} · ${DELIVERY_METHODS[vo.deliveryMethod as DeliveryMethod]?.label ?? vo.deliveryMethod}`} actions={<OrderStatusBadge status={vo.status} />} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <Card className="divide-y divide-line">
                {vo.items.map((i) => (
                  <div key={i.id} className="flex justify-between gap-4 p-4 text-sm">
                    <span><b>{i.quantity} ×</b> {i.titleSnapshot} <span className="text-ink-4">({i.variantName}){i.offerId ? " · bargained" : ""}</span></span>
                    <span className="tabular-nums">{formatMoney(i.lineTotal, vo.order.currency)}</span>
                  </div>
                ))}
                <div className="space-y-1 p-4 text-sm">
                  <p className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{formatMoney(vo.subtotal, vo.order.currency)}</span></p>
                  <p className="flex justify-between"><span>Delivery charged</span><span className="tabular-nums">{formatMoney(vo.shipping, vo.order.currency)}</span></p>
                  {Number(vo.discount) > 0 && <p className="flex justify-between"><span>Discounts</span><span className="tabular-nums">−{formatMoney(vo.discount, vo.order.currency)}</span></p>}
                  <p className="flex justify-between"><span>Platform commission</span><span className="tabular-nums">−{formatMoney(vo.commissionAmount, vo.order.currency)}</span></p>
                  <p className="flex justify-between border-t border-line pt-2 text-base font-semibold"><span>Your earnings</span><span className="tabular-nums">{formatMoney(vo.sellerEarnings, vo.order.currency)}</span></p>
                  <p className="text-[12px] text-ink-4">Earnings become available for payout once the order is completed.</p>
                </div>
              </Card>
              <div className="space-y-6">
                <Card className="p-5">
                  <h2 className="mb-3 text-xl font-semibold">Next step</h2>
                  <VendorOrderActions id={vo.id} status={vo.status as OrderStatus} deliveryMethod={vo.deliveryMethod} paymentMethod={vo.order.paymentMethod} />
                  {vo.trackingNumber && <p className="mt-3 text-sm text-ink-3">Tracking: {vo.carrier} #{vo.trackingNumber}</p>}
                </Card>
                <Card className="p-5 text-sm">
                  <h2 className="mb-2 text-xl font-semibold">Ship to</h2>
                  <p className="text-ink-3">{a.fullName}<br />{a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />{a.city} {a.postalCode ?? ""}<br />{a.phone}</p>
                  {vo.order.notes && <p className="mt-3 rounded-xl bg-paper-2 p-3 text-[13px]">Buyer note: {vo.order.notes}</p>}
                </Card>
              </div>
            </div>
            <Card className="p-5">
              <h2 className="mb-3 text-xl font-semibold">Timeline</h2>
              <ol className="space-y-2 text-sm">
                {vo.history.map((h) => <li key={h.id}><b>{ORDER_STATUS_LABEL[h.toStatus as OrderStatus]}</b> <span className="text-ink-4">· {h.actorRole.toLowerCase()} · {formatDate(h.createdAt, true)}</span>{h.note && <span className="block text-ink-3">{h.note}</span>}</li>)}
              </ol>
              {vo.disputes.map((d) => <p key={d.id} className="mt-3 rounded-xl bg-danger-wash p-3 text-sm text-danger">Dispute ({d.status.toLowerCase()}): {d.reason}</p>)}
              {vo.refunds.map((r) => <p key={r.id} className="mt-2 text-sm text-ink-3">Refund {formatMoney(r.amount, vo.order.currency)} — {r.status.toLowerCase()}</p>)}
            </Card>
          </div>
        );
      }}
    </SellerGate>
  );
}
