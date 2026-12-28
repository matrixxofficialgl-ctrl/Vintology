import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { adminOffers } from "@/server/services/admin";
import { PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { OfferStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Bargains", robots: { index: false } };

const VIEWS = { live: ["PENDING", "COUNTERED", "ACCEPTED"], closed: ["REJECTED", "EXPIRED", "CANCELLED", "CONVERTED"] } as const;

export default function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return (
    <Gate path="/admin/offers" permission="admin.dashboard">
      {async (actor) => {
        const view = (await searchParams).view === "closed" ? "closed" : "live";
        const rows = await adminOffers(actor, [...VIEWS[view]]);
        return (
          <>
            <PageHeader title="Bargains" description="Read-only monitoring of negotiations across the marketplace." />
            <div className="mb-4 flex flex-wrap gap-1.5">{(["live", "closed"] as const).map((v) => <Link key={v} href={`/admin/offers?view=${v}`} className={cn("tap inline-flex items-center justify-center rounded-full px-3 py-1 text-[13px]", view === v ? "bg-ink text-paper" : "border border-line bg-white")}>{v}</Link>)}</div>
            <Table>
              <thead><tr><Th>Listing</Th><Th>Buyer → Store</Th><Th className="text-right">Current</Th><Th className="text-right">List</Th><Th>Status</Th><Th className="text-right">Events</Th></tr></thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id}>
                    <Td><Link href={`/product/${o.listing.slug}`} className="hover:underline">{o.listing.title}</Link><p className="text-[12px] text-ink-4">round {o.round} · {timeAgo(o.updatedAt)}</p></Td>
                    <Td className="text-[13px]">{o.buyer.name} → {o.vendor.store?.name}</Td>
                    <Td className="text-right tabular-nums">{formatMoney(o.currentAmount, o.currency)}</Td>
                    <Td className="text-right tabular-nums text-ink-4">{formatMoney(o.originalPrice, o.currency)}</Td>
                    <Td><OfferStatusBadge status={o.status} /></Td>
                    <Td className="text-right tabular-nums">{o._count.events}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        );
      }}
    </Gate>
  );
}
