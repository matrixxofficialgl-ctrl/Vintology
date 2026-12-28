import type { Metadata } from "next";
import { Heart } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { listWishlist } from "@/server/services/engagement";
import { ListingCard } from "@/components/listing/listing-card";
import { ActionButton } from "@/components/ui/action-button";
import { toggleWishlistAction } from "@/app/actions/shop";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Wishlist", robots: { index: false } };

export default function WishlistPage() {
  return (
    <Gate path="/account/wishlist">
      {async (actor) => {
        const rows = await listWishlist(actor);
        return (
          <>
            <PageHeader title="Wishlist" description="We'll let you know when saved items drop in price." />
            {rows.length === 0 ? (
              <EmptyState icon={<Heart className="h-8 w-8" />} title="Nothing saved yet" action={<ButtonLink href="/" size="sm">Discover items</ButtonLink>} />
            ) : (
              <>
              <h2 className="sr-only">Saved items</h2>
              <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 xl:grid-cols-4">
                {rows.map(({ listing, priceAtSave }) => {
                  const now = Number(listing.salePrice ?? listing.price);
                  const dropped = priceAtSave && Number(priceAtSave) > now;
                  return (
                    <div key={listing.id} className="space-y-2">
                      <ListingCard listing={listing} />
                      {dropped && <p className="rounded-full bg-success-wash px-3 py-1 text-center text-[12px] font-semibold text-success">Price dropped from {formatMoney(priceAtSave!, listing.currency)}</p>}
                      {listing.status !== "ACTIVE" && <p className="text-center text-[12px] text-ink-4">No longer available</p>}
                      <ActionButton action={toggleWishlistAction} fields={{ listingId: listing.id }} variant="ghost" className="w-full">Remove</ActionButton>
                    </div>
                  );
                })}
              </div>
              </>
            )}
          </>
        );
      }}
    </Gate>
  );
}
