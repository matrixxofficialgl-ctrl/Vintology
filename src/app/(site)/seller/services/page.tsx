import type { Metadata } from "next";
import { SellerGate } from "@/components/seller/seller-gate";
import { ServiceRequestList } from "@/components/commerce/service-requests";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Service requests", robots: { index: false } };

export default function Page() {
  return (
    <SellerGate path="/seller/services">
      {async (actor) => (
        <>
          <PageHeader title="Service requests" description="Quote, accept and deliver work for your customers." />
          <ServiceRequestList actor={actor} as="vendor" />
        </>
      )}
    </SellerGate>
  );
}
