import { Suspense } from "react";
import { ListingDetail, listingMetadata } from "@/components/listing/listing-detail";
import { PageSkeleton } from "@/components/ui/primitives";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  return listingMetadata((await params).slug);
}

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ListingDetail params={params} kind="service" />
    </Suspense>
  );
}
