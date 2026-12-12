import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { GridSkeleton, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Classifieds", description: "Pre-loved items listed by individual sellers near you.", alternates: { canonical: "/classifieds" } };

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
