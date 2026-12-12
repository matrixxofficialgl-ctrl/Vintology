import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { ServiceRequestList } from "@/components/commerce/service-requests";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Service requests", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/account/services">
      {async (actor) => (
        <>
          <PageHeader title="Service requests" description="Quotes, bookings and progress for services you've requested." />
          <ServiceRequestList actor={actor} as="buyer" />
        </>
      )}
    </Gate>
  );
}
