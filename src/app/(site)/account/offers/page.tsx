import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/components/ui/link";
import { Handshake } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { listBuyerOffers } from "@/server/services/offers";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui/primitives";
import { OfferStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "My offers", robots: { index: false } };

export default function OffersPage() {
  return (
    <Gate path="/account/offers">
      {async (actor) => {
        const offers = await listBuyerOffers(actor);
        return (
          <>
            <PageHeader title="My offers" description="Every negotiation you've started, newest first." />
            {offers.length === 0 ? (
              <EmptyState icon={<Handshake className="h-8 w-8" />} title="No offers yet" description="Look for the “Make an offer” badge to start bargaining." action={<ButtonLink href="/bargain" size="sm">Visit the Bargain Zone</ButtonLink>} />
            ) : (
              <ul className="space-y-3">
                {offers.map((o) => (
                  <li key={o.id}>
                    <Link href={`/account/offers/${o.id}`} className="card flex items-center gap-4 p-4 hover:shadow-[var(--shadow-soft)]">
                      <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-paper-2">
                        {o.listing.images[0] && <Image src={o.listing.images[0].url} alt="" fill sizes="64px" className="object-cover" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{o.listing.title}</p>
                        <p className="text-[13px] text-ink-4">{o.vendor.store?.name} · updated {timeAgo(o.updatedAt)}</p>
                      </div>
                      <div className="text-right">
                        <OfferStatusBadge status={o.status} />
                        <p className="mt-1 font-semibold tabular-nums">{formatMoney(o.currentAmount, o.currency)}</p>
                        <p className="text-[12px] text-ink-4 line-through">{formatMoney(o.originalPrice, o.currency)}</p>
                      </div>
                    </Link>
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
