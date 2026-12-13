import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { SellerGate } from "@/components/seller/seller-gate";
import { getOwnListing } from "@/server/services/listings";
import { orNotFound } from "@/server/page-helpers";
import { ListingForm } from "@/components/seller/listing-form";
import { brandOptions, categoryOptions, toFormValue } from "@/components/seller/listing-loaders";
import { CITIES } from "@/domain/cities";
import { PageHeader } from "@/components/ui/primitives";
import { ListingStatusBadge } from "@/components/ui/status";

export const metadata: Metadata = { title: "Edit listing", robots: { index: false } };

export default function EditListing({ params }: { params: Promise<{ id: string }> }) {
  return (
    <SellerGate path="/seller/listings">
      {async (actor) => {
        const { id } = await params;
        const [l, categories, brands] = await Promise.all([orNotFound(getOwnListing(actor, id)), categoryOptions(), brandOptions()]);
        return (
          <>
            <PageHeader eyebrow={<Link href="/seller/listings" className="hover:underline">← Listings</Link>} title="Edit listing" actions={<ListingStatusBadge status={l.status} />} />
            {l.moderationNote && <p className="mb-4 rounded-2xl bg-danger-wash p-3 text-sm text-danger">Moderator note: {l.moderationNote}</p>}
            <p className="mb-4 text-[13px] text-ink-4">Edits to a live listing send it back through review if your store isn&apos;t verified.</p>
            <ListingForm initial={toFormValue(l)} listingId={l.id} categories={categories} brands={brands} cities={CITIES} />
          </>
        );
      }}
    </SellerGate>
  );
}
