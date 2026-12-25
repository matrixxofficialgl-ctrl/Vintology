import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Handshake } from "lucide-react";
import { SellerGate } from "@/components/seller/seller-gate";
import { listVendorOffers } from "@/server/services/offers";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { OfferStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { cn, timeAgo, timeLeft } from "@/lib/utils";

export const metadata: Metadata = { title: "Offers", robots: { index: false } };

export default function SellerOffers({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return (
    <SellerGate path="/seller/offers">
      {async (actor, vendor) => {
        const view = (await searchParams).view === "all" ? "all" : "open";
        const rows = await listVendorOffers(actor, vendor.id, view === "open" ? ["PENDING", "COUNTERED", "ACCEPTED"] : undefined);
        return (
          <>
            <PageHeader title="Offers" description="Negotiations on your listings. Your private thresholds are applied automatically." />
            <div className="mb-4 flex gap-1.5">
              {(["open", "all"] as const).map((v) => <Link key={v} href={`/seller/offers?view=${v}`} className={cn("tap inline-flex items-center justify-center rounded-full px-3 py-1 text-[13px]", view === v ? "bg-ink text-paper" : "border border-line bg-white")}>{v === "open" ? "Open" : "All"}</Link>)}
            </div>
            {rows.length === 0 ? (
              <EmptyState icon={<Handshake className="h-8 w-8" />} title="No offers" description="Turn on “Accept offers” on a listing to start receiving them." />
            ) : (
              <Table>
                <thead><tr><Th>Listing</Th><Th>Buyer</Th><Th className="text-right">Offer</Th><Th className="text-right">List price</Th><Th>Status</Th><Th>Deadline</Th></tr></thead>
                <tbody>
                  {rows.map((o) => {
                    const yourTurn = (o.status === "PENDING" || o.status === "COUNTERED") && o.awaiting === "SELLER";
                    return (
                      <tr key={o.id} className={yourTurn ? "bg-gold-wash/50" : undefined}>
                        <Td><Link href={`/seller/offers/${o.id}`} className="font-medium hover:text-gold-ink">{o.listing.title}</Link><p className="text-[12px] text-ink-4">Round {o.round} · {timeAgo(o.updatedAt)}{yourTurn ? " · your move" : ""}</p></Td>
                        <Td>{o.buyer.name}</Td>
                        <Td className="text-right font-semibold tabular-nums">{formatMoney(o.currentAmount, o.currency)}</Td>
                        <Td className="text-right tabular-nums text-ink-4">{formatMoney(o.originalPrice, o.currency)}</Td>
                        <Td><OfferStatusBadge status={o.status} /></Td>
                        <Td className="text-[13px]">{o.status === "ACCEPTED" ? (o.checkoutExpiresAt ? `checkout ${timeLeft(o.checkoutExpiresAt)}` : "—") : o.status === "PENDING" || o.status === "COUNTERED" ? timeLeft(o.expiresAt) : "—"}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </>
        );
      }}
    </SellerGate>
  );
}
