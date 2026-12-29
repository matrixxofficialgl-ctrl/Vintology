import type { Metadata } from "next";
import { pageMetadata } from "@/domain/seo";
import { Suspense } from "react";
import { connection } from "next/server";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { GridSkeleton, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = pageMetadata({
  title: "Bargain Zone: Make an Offer",
  description: "Every item in the Bargain Zone accepts offers. Name your price, negotiate directly with the seller and lock in the price you agree at checkout.",
  path: "/bargain",
});

export default function Page(props: { searchParams: Promise<RawParams> }) {
  return (
    <div className="container-vt py-8">
      <PageHeader eyebrow="Make an offer" title="Bargain Zone" description="Every item here accepts offers. Name your price and negotiate directly with the seller." />
      <Suspense fallback={<GridSkeleton count={12} />}>
        <Results searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Results({ searchParams }: { searchParams: Promise<RawParams> }) {
  await connection();
  return <BrowseResults raw={await searchParams} basePath="/bargain" preset={{ bargain: "1" }} hide={["bargain"]} />;
}
