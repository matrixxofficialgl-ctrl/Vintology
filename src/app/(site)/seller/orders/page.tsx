import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Package } from "lucide-react";
import { SellerGate } from "@/components/seller/seller-gate";
import { listVendorOrders } from "@/server/services/orders";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/domain/order-state";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { OrderStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { cn, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Orders", robots: { index: false } };

const TABS: OrderStatus[] = ["PAID", "CONFIRMED", "PROCESSING", "READY_TO_SHIP", "SHIPPED", "DELIVERED", "COMPLETED", "CANCELLATION_REQUESTED", "RETURN_REQUESTED", "DISPUTED", "CANCELLED"];

export default function SellerOrders({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return (
    <SellerGate path="/seller/orders">
      {async (actor, vendor) => {
        const s = (await searchParams).status as OrderStatus | undefined;
        const status = s && TABS.includes(s) ? s : undefined;
        const rows = await listVendorOrders(actor, vendor.id, status);
        return (
          <>
            <PageHeader title="Orders" />
            <div className="no-scrollbar mb-4 flex gap-1.5 overflow-x-auto">
              <Link href="/seller/orders" className={cn("tap inline-flex shrink-0 items-center justify-center rounded-full px-3 py-1 text-[13px]", !status ? "bg-ink text-paper" : "border border-line bg-white")}>All</Link>
              {TABS.map((t) => <Link key={t} href={`/seller/orders?status=${t}`} className={cn("tap inline-flex shrink-0 items-center justify-center rounded-full px-3 py-1 text-[13px]", status === t ? "bg-ink text-paper" : "border border-line bg-white")}>{ORDER_STATUS_LABEL[t]}</Link>)}
            </div>
            {rows.length === 0 ? (
              <EmptyState icon={<Package className="h-8 w-8" />} title="No orders" />
            ) : (
              <Table>
                <thead><tr><Th>Order</Th><Th>Buyer</Th><Th>Items</Th><Th>Status</Th><Th className="text-right">Total</Th><Th className="text-right">Your earnings</Th></tr></thead>
                <tbody>
                  {rows.map((vo) => (
                    <tr key={vo.id}>
                      <Td><Link href={`/seller/orders/${vo.id}`} className="font-semibold hover:text-gold-ink">{vo.order.number}</Link><p className="text-[12px] text-ink-4">{formatDate(vo.createdAt)} · {vo.order.paymentMethod.replace("_", " ")}</p></Td>
                      <Td>{vo.order.buyer.name}</Td>
                      <Td className="max-w-64 truncate">{vo.items.map((i) => `${i.quantity}× ${i.titleSnapshot}`).join(", ")}</Td>
                      <Td><OrderStatusBadge status={vo.status} /></Td>
                      <Td className="text-right tabular-nums">{formatMoney(vo.total, vo.order.currency)}</Td>
                      <Td className="text-right tabular-nums">{formatMoney(vo.sellerEarnings, vo.order.currency)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </>
        );
      }}
    </SellerGate>
  );
}
