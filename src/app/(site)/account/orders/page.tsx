import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/components/ui/link";
import { Package } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { listBuyerOrders } from "@/server/services/orders";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui/primitives";
import { OrderStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { cn, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "My orders", robots: { index: false } };

const TABS = [["all", "All"], ["active", "Active"], ["completed", "Completed"], ["cancelled", "Cancelled"], ["returns", "Returns & disputes"]] as const;
type Filter = (typeof TABS)[number][0];

export default function OrdersPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return (
    <Gate path="/account/orders">
      {async (actor) => {
        const tab = ((await searchParams).tab ?? "all") as Filter;
        const filter: Filter = TABS.some(([k]) => k === tab) ? tab : "all";
        const orders = await listBuyerOrders(actor, filter);
        return (
          <>
            <PageHeader title="Orders" />
            <div className="no-scrollbar mb-5 flex gap-2 overflow-x-auto">
              {TABS.map(([k, l]) => (
                <Link key={k} href={`/account/orders?tab=${k}`} className={cn("tap inline-flex shrink-0 items-center justify-center rounded-full px-4 py-1.5 text-sm", filter === k ? "bg-ink text-paper" : "border border-line bg-white")}>{l}</Link>
              ))}
            </div>
            {orders.length === 0 ? (
              <EmptyState icon={<Package className="h-8 w-8" />} title="No orders here" action={<ButtonLink href="/" size="sm">Start shopping</ButtonLink>} />
            ) : (
              <ul className="space-y-4">
                {orders.map((o) => (
                  <li key={o.id} className="card overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper-2/60 px-5 py-3 text-sm">
                      <span><b>{o.number}</b> · {formatDate(o.placedAt)}</span>
                      <span className="flex items-center gap-3"><OrderStatusBadge status={o.status} /><b className="tabular-nums">{formatMoney(o.grandTotal, o.currency)}</b></span>
                    </div>
                    {o.vendorOrders.map((vo) => (
                      <div key={vo.id} className="flex items-center gap-4 px-5 py-3">
                        <div className="flex -space-x-3">
                          {vo.items.map((i) => (
                            <div key={i.id} className="relative h-14 w-14 overflow-hidden rounded-xl border-2 border-white bg-paper-2">
                              {i.imageUrl && <Image src={i.imageUrl} alt="" fill sizes="56px" className="object-cover" />}
                            </div>
                          ))}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{vo.items.map((i) => i.titleSnapshot).join(", ")}</p>
                          <p className="text-[12px] text-ink-4">{vo.vendor.store?.name}</p>
                        </div>
                        <OrderStatusBadge status={vo.status} />
                      </div>
                    ))}
                    <div className="border-t border-line px-5 py-3 text-right">
                      <Link href={`/account/orders/${o.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-gold-ink hover:underline">View details →</Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        );
      }}
    </Gate>
  );
}
