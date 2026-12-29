import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getCategoryBySlug } from "@/server/services/catalog";
import { categoryStores } from "@/server/services/promotions";
import { StoreGrid } from "@/components/listing/store-card";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbJsonLd, categoryMetadata } from "@/domain/seo";
import { GridSkeleton, PageHeader, Skeleton } from "@/components/ui/primitives";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<RawParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const c = await getCategoryBySlug((await params).slug);
  if (!c) return { title: "Category not found", robots: { index: false, follow: false } };
  return categoryMetadata({ name: c.name, slug: c.slug, parents: [c.parent?.parent, c.parent].filter((x) => !!x) });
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
  const featured = await categoryStores(c.id);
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
            <Link key={ch.id} href={`/category/${ch.slug}`} className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-line bg-white px-4 text-sm hover:border-gold hover:text-gold-ink">
              {ch.name}
            </Link>
          ))}
        </div>
      )}
      {featured.length > 0 && (
        <section aria-label="Featured stores" className="mb-10">
          <h2 className="mb-3 text-2xl font-semibold">Featured stores</h2>
          <StoreGrid stores={featured} featured />
        </section>
      )}
      <BrowseResults raw={await searchParams} preset={{ category: c.slug }} basePath={`/category/${c.slug}`} hide={["category"]} />
    </>
  );
}
