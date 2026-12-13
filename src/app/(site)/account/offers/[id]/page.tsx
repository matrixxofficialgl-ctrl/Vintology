import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { OfferView } from "@/components/offers/offer-view";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Offer", robots: { index: false } };

export default function OfferPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Gate path="/account/offers">
      {async (actor) => {
        const { id } = await params;
        return (
          <>
            <PageHeader eyebrow={<Link href="/account/offers" className="hover:underline">← Offers</Link>} title="Negotiation" />
            <OfferView actor={actor} offerId={id} />
          </>
        );
      }}
    </Gate>
  );
}
