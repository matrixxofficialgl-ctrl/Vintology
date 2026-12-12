import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { GridSkeleton, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Search the marketplace", description: "Products, pre-loved finds, classifieds and services from sellers across Pakistan.", alternates: { canonical: "/search" } };

export default function Page(props: { searchParams: Promise<RawParams> }) {
  return (
    <div className="container-vt py-8">
      <PageHeader eyebrow="Shop" title="Search the marketplace" description="Products, pre-loved finds, classifieds and services from sellers across Pakistan." />
      <Suspense fallback={<GridSkeleton count={12} />}>
        <Results searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Results({ searchParams }: { searchParams: Promise<RawParams> }) {
  await connection();
  return <BrowseResults raw={await searchParams} basePath="/search" preset={{}} hide={[]} />;
}
