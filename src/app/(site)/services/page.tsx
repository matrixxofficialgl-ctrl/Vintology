import type { Metadata } from "next";
import { pageMetadata } from "@/domain/seo";
import { Suspense } from "react";
import { connection } from "next/server";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { GridSkeleton, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = pageMetadata({
  title: "Local Services in Pakistan",
  description: "Find tailors, designers, repair technicians, photographers and more in Pakistan. Compare providers, ask questions and request a quote on Vintology.",
  path: "/services",
});

export default function Page(props: { searchParams: Promise<RawParams> }) {
  return (
    <div className="container-vt py-8">
      <PageHeader eyebrow="Hire a pro" title="Services" description="Tailors, designers, repair technicians, photographers and more." />
      <Suspense fallback={<GridSkeleton count={12} />}>
        <Results searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Results({ searchParams }: { searchParams: Promise<RawParams> }) {
  await connection();
  return <BrowseResults raw={await searchParams} basePath="/services" preset={{ kind: "SERVICE" }} hide={["kind", "condition"]} />;
}
