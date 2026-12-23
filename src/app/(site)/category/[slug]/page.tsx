import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getCategoryBySlug } from "@/server/services/catalog";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbJsonLd, truncateMeta } from "@/domain/seo";
import { GridSkeleton, PageHeader, Skeleton } from "@/components/ui/primitives";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<RawParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const c = await getCategoryBySlug((await params).slug);
  if (!c) return { title: "Category not found", robots: { index: false, follow: false } };
  return {
    title: c.name,
    description: truncateMeta(c.description ?? `Shop ${c.name} on Vintology — new, pre-loved and bargain-friendly listings from trusted sellers.`),
    alternates: { canonical: `/category/${c.slug}` },
  };
}

export default function CategoryPage(props: Props) {
  return (
    <div className="container-vt py-8">
      <Suspense fallback={<><Skeleton className="mb-8 h-20 w-1/2" /><GridSkeleton count={12} /></>}>
        <Content {...props} />
      </Suspense>
    </div>
  );
}

async function Content({ params, searchParams }: Props) {
  await connection();
  const { slug } = await params;
  const c = await getCategoryBySlug(slug);
  if (!c) notFound();
  const crumbs = [c.parent?.parent, c.parent].filter(Boolean) as { slug: string; name: string }[];
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Categories", path: "/categories" },
          ...crumbs.map((p) => ({ name: p.name, path: `/category/${p.slug}` })),
          { name: c.name, path: `/category/${c.slug}` },
        ])}
      />
      <nav aria-label="Breadcrumb" className="mb-3 text-[13px] text-ink-4">
        <Link href="/" className="hover:text-ink">Home</Link>
        <span className="mx-1.5">/</span>
        <Link href="/categories" className="hover:text-ink">Categories</Link>
        {crumbs.map((p) => (
          <span key={p.slug}>
            <span className="mx-1.5">/</span>
            <Link href={`/category/${p.slug}`} className="hover:text-ink">{p.name}</Link>
          </span>
        ))}
      </nav>
      <PageHeader title={c.name} description={c.description ?? undefined} />
      {c.children.length > 0 && (
        <div className="no-scrollbar -mt-2 mb-8 flex gap-2 overflow-x-auto pb-1">
          {c.children.map((ch) => (
            <Link key={ch.id} href={`/category/${ch.slug}`} className="shrink-0 rounded-full border border-line bg-white px-4 py-2 text-sm hover:border-gold hover:text-gold-ink">
              {ch.name}
            </Link>
          ))}
        </div>
      )}
      <BrowseResults raw={await searchParams} preset={{ category: c.slug }} basePath={`/category/${c.slug}`} hide={["category"]} />
    </>
  );
}
