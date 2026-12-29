import type { Metadata } from "next";
import { pageMetadata } from "@/domain/seo";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getCategoryTree } from "@/server/services/catalog";
import { CategoryIcon } from "@/components/listing/category-icon";
import { GridSkeleton, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = pageMetadata({
  title: "All Categories: Fashion, Watches & Electronics",
  description: "Browse every Vintology category: fashion, watches, jewellery, electronics, home, collectibles, classifieds and local services in Pakistan.",
  path: "/categories",
});

export default function CategoriesPage() {
  return (
    <div className="container-vt py-8">
      <PageHeader eyebrow="Browse" title="All categories" description="Everything on Vintology, organised." />
      <Suspense fallback={<GridSkeleton count={8} />}>
        <Tree />
      </Suspense>
    </div>
  );
}

async function Tree() {
  await connection();
  const tree = await getCategoryTree();
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {tree.map((c) => (
        <section key={c.id} className="card p-6">
          <Link href={`/category/${c.slug}`} className="group flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gold-wash text-gold-ink group-hover:bg-ink group-hover:text-gold-2">
              <CategoryIcon name={c.icon} className="h-5 w-5" />
            </span>
            <h2 className="text-2xl font-semibold group-hover:text-gold-ink">{c.name}</h2>
          </Link>
          <ul className="mt-4 space-y-0.5 text-sm">
            {c.children.map((ch) => (
              <li key={ch.id}>
                <Link href={`/category/${ch.slug}`} className="tap inline-flex items-center py-1 font-medium text-ink-2 hover:text-gold-ink">{ch.name}</Link>
                {ch.children.length > 0 && (
                  <span className="text-ink-4">
                    {" — "}
                    {ch.children.map((g, i) => (
                      <span key={g.id}>
                        {i > 0 && ", "}
                        <Link href={`/category/${g.slug}`} className="hover:text-gold-ink">{g.name}</Link>
                      </span>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
