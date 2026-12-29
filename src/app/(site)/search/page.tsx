import { trackView } from "@/server/services/analytics";
import type { Metadata } from "next";
import { pageMetadata } from "@/domain/seo";
import { Suspense } from "react";
import { connection } from "next/server";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { GridSkeleton, PageHeader } from "@/components/ui/primitives";

export async function generateMetadata({ searchParams }: { searchParams: Promise<RawParams> }): Promise<Metadata> {
  const raw = await searchParams;
  // Filtered/query views are near-duplicates of /search: keep them crawlable
  // for link discovery but out of the index.
  const hasParams = Object.values(raw).some((v) => (Array.isArray(v) ? v.some(Boolean) : !!v));
  return {
    ...pageMetadata({ title: "Shop New and Pre-loved Items in Pakistan", description: "Search products, pre-loved finds, classifieds and services from sellers across Pakistan. Filter by price, condition and city, then buy or make an offer.", path: "/search" }),
    ...(hasParams ? { robots: { index: false, follow: true } } : {}),
  };
}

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
  const raw = await searchParams;
  await trackView(raw.q ? "search" : "page_view");
  return <BrowseResults raw={raw} basePath="/search" preset={{}} hide={[]} />;
}
