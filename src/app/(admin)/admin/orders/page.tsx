import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { adminOrders } from "@/server/services/admin";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/domain/order-state";
import { VendorOrderActions } from "@/components/seller/vendor-order-actions";
import { PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { OrderStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Orders", robots: { index: false } };

export default function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return (
    <Gate path="/admin/orders" permission="order.manage_all">
      {async (actor) => {
        const s = (await searchParams).status;
        const status = s && s in ORDER_STATUS_LABEL ? s : undefined;
        const rows = await adminOrders(actor, status);
        return (
          <>
            <PageHeader title="Orders" description="Admin transitions are audited." />
            <form className="mb-4 flex gap-2">
              <select name="status" aria-label="Order status" defaultValue={status ?? ""} className="h-10 rounded-full border border-line bg-white px-3 text-sm">
                <option value="">All statuses</option>
                {Object.entries(ORDER_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <button className="h-10 rounded-full bg-ink px-5 text-sm text-paper">Filter</button>
            </form>
            <Table>
              <thead><tr><Th>Order</Th><Th>Buyer → Seller</Th><Th>Status</Th><Th className="text-right">Total</Th><Th className="text-right">Commission</Th><Th>Actions</Th></tr></thead>
              <tbody>
                {rows.map((vo) => (
                  <tr key={vo.id}>
                    <Td><span className="font-semibold">{vo.order.number}</span><p className="text-[12px] text-ink-4">{formatDate(vo.createdAt, true)} · {vo.order.paymentMethod}</p></Td>
                    <Td className="text-[13px]">{vo.order.buyer.name} → {vo.vendor.store?.name}</Td>
                    <Td><OrderStatusBadge status={vo.status} /></Td>
                    <Td className="text-right tabular-nums">{formatMoney(vo.total, vo.order.currency)}</Td>
                    <Td className="text-right tabular-nums">{formatMoney(vo.commissionAmount, vo.order.currency)}</Td>
                    <Td><details><summary className="cursor-pointer text-[13px] text-gold-ink">Manage</summary><div className="mt-2 w-64"><VendorOrderActions id={vo.id} status={vo.status as OrderStatus} deliveryMethod={vo.deliveryMethod} paymentMethod={vo.order.paymentMethod} as="ADMIN" /></div></details></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <p className="mt-3 text-[12px] text-ink-4">Showing latest 200. <Link href="/admin/disputes" className="underline">Disputes</Link> and <Link href="/admin/finance" className="underline">refunds</Link> are handled on their own pages.</p>
          </>
        );
      }}
    </Gate>
  );
}
