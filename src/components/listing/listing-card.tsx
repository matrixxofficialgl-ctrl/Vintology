import Image from "next/image";
import Link from "@/components/ui/link";
import { Handshake, MapPin } from "lucide-react";
import type { PublicListingCard } from "@/server/services/listing-shapes";
import { Price, Stars } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";
import { TrustBadge } from "@/components/brand/trust-badge";
import { CONDITION_LABEL } from "@/schemas/listing";
import { cn } from "@/lib/utils";

export function listingHref(l: { kind: string; slug: string }) {
  return l.kind === "SERVICE" ? `/service/${l.slug}` : `/product/${l.slug}`;
}

/** The mark is cleared by the scheduled job; this covers the minute before it runs. */
export const isFeatured = (until: Date | string | null) => until !== null && new Date(until).getTime() > Date.now();

/** Says that a seller paid for the position. */
export function FeaturedMark() {
  return <span title="Paid placement by the seller" className="rounded-full bg-ink/85 px-2 py-0.5 text-[11px] font-semibold text-gold-2">Featured</span>;
}

export function ListingCard({ listing, priority = false, className }: { listing: PublicListingCard; priority?: boolean; className?: string }) {
  const img = listing.images[0];
  const price = listing.salePrice ?? listing.price;
  return (
    <Link href={listingHref(listing)} className={cn("group block min-w-0", className)}>
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl border border-line bg-paper-2">
        {img ? (
          <Image src={img.url} alt={img.alt ?? listing.title} fill priority={priority} sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw" className="object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
        ) : (
          <div className="flex h-full items-center justify-center font-display text-3xl text-ink-4">V</div>
        )}
        <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
          {isFeatured(listing.featuredUntil) && <FeaturedMark />}
          {listing.condition !== "NEW" && listing.kind !== "SERVICE" && (
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-ink-2 backdrop-blur">{CONDITION_LABEL[listing.condition]}</span>
          )}
          {listing.kind === "SERVICE" && <span className="rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-ink-2">Service</span>}
        </div>
        {listing.bargainEnabled && (
          <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-gold px-2.5 py-1 text-[11px] font-semibold text-ink shadow">
            <Handshake className="h-3.5 w-3.5" /> Make an offer
          </span>
        )}
        {listing.status === "SOLD" && <div className="absolute inset-0 flex items-center justify-center bg-ink/50 font-display text-3xl font-semibold tracking-widest text-paper">SOLD</div>}
      </div>
      <div className="mt-2.5 space-y-1 px-0.5">
        <h3 className="line-clamp-2 text-[14px] font-medium leading-5 text-ink group-hover:text-gold-ink">{listing.title}</h3>
        <Price value={price} compareAt={listing.salePrice ? listing.price : null} currency={listing.currency} size="sm" />
        {/* wraps on narrow 2-column phone grids instead of widening the card */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[12px] text-ink-4">
          {listing.ratingCount > 0 ? <Stars value={listing.ratingAvg} count={listing.ratingCount} size={12} /> : <span className="truncate">{listing.vendor.store?.name}</span>}
          <span className="flex min-w-0 items-center gap-1">
            <VerifiedBadge status={listing.vendor.verificationStatus} compact />
            <TrustBadge level={listing.vendor.trustLevel} badges={listing.vendor.trustBadges} size="xs" max={1} omit={["VERIFIED", "EARLY_ADOPTER"]} />
            {listing.city && (
              <>
                <MapPin className="h-3 w-3 shrink-0" />
                <span className="truncate">{listing.city}</span>
              </>
            )}
          </span>
        </div>
      </div>
    </Link>
  );
}

export function ListingGrid({ items, className }: { items: PublicListingCard[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 xl:grid-cols-5", className)}>
      {items.map((l, i) => (
        <ListingCard key={l.id} listing={l} priority={i < 4} />
      ))}
    </div>
  );
}

export function ListingRail({ items }: { items: PublicListingCard[] }) {
  return (
    <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:gap-5 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:px-0">
      {items.map((l) => (
        <ListingCard key={l.id} listing={l} className="w-[44%] shrink-0 snap-start sm:w-[30%] lg:w-auto" />
      ))}
    </div>
  );
}
