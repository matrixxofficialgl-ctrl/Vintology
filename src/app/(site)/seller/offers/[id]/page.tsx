import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { SellerGate } from "@/components/seller/seller-gate";
import { OfferView } from "@/components/offers/offer-view";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Offer", robots: { index: false } };

export default function SellerOffer({ params }: { params: Promise<{ id: string }> }) {
  return (
    <SellerGate path="/seller/offers">
      {async (actor) => {
        const { id } = await params;
        return (
          <>
            <PageHeader eyebrow={<Link href="/seller/offers" className="hover:underline">← Offers</Link>} title="Negotiation" />
            <OfferView actor={actor} offerId={id} />
          </>
        );
      }}
    </SellerGate>
  );
}
