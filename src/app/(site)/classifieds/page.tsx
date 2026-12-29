import type { Metadata } from "next";
import { pageMetadata } from "@/domain/seo";
import { Suspense } from "react";
import { connection } from "next/server";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { GridSkeleton, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = pageMetadata({
  title: "Classifieds in Pakistan: Pre-loved Items",
  description: "Browse pre-loved items listed by individual sellers near you in Pakistan. Message the seller, ask questions and agree a price on Vintology.",
  path: "/classifieds",
});

export default function Page(props: { searchParams: Promise<RawParams> }) {
  return (
    <div className="container-vt py-8">
      <PageHeader eyebrow="Buy & sell locally" title="Classifieds" description="Pre-loved items listed by individual sellers near you." />
      <Suspense fallback={<GridSkeleton count={12} />}>
        <Results searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Results({ searchParams }: { searchParams: Promise<RawParams> }) {
  await connection();
  return <BrowseResults raw={await searchParams} basePath="/classifieds" preset={{ kind: "CLASSIFIED" }} hide={["kind"]} />;
}
