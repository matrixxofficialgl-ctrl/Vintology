import type { Metadata } from "next";
import { pageMetadata } from "@/domain/seo";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Store } from "lucide-react";
import { listStores } from "@/server/services/catalog";
import { FeaturedMark, isFeatured } from "@/components/listing/listing-card";
import { EmptyState, GridSkeleton, PageHeader, Stars, buttonClass } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";
import { TrustBadge } from "@/components/brand/trust-badge";

export const metadata: Metadata = pageMetadata({
  title: "Online Stores and Sellers in Pakistan",
  description: "Browse stores and service providers on Vintology. Check ratings and verification badges, see what each one sells and buy from them directly.",
  path: "/stores",
});

type Props = { searchParams: Promise<{ q?: string; page?: string }> };

export default function StoresPage(props: Props) {
  return (
    <div className="container-vt py-8">
      <PageHeader eyebrow="Sellers" title="Stores" description="Shop directly from businesses and service providers." />
      <Suspense fallback={<GridSkeleton count={8} />}>
        <List {...props} />
      </Suspense>
    </div>
  );
}

async function List({ searchParams }: Props) {
  await connection();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const q = sp.q?.slice(0, 80);
  const { stores, total } = await listStores(page, q);
  return (
    <>
      <form className="mb-6 flex max-w-md gap-2">
        <input name="q" defaultValue={q} placeholder="Search stores" aria-label="Search stores" className="h-10 flex-1 rounded-full border border-line bg-white px-4 text-sm" />
        <button className={buttonClass("primary", "md")}>Search</button>
      </form>
      {stores.length === 0 ? (
        <EmptyState icon={<Store className="h-8 w-8" />} title="No stores found" />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stores.map((s) => (
            <Link key={s.id} href={`/store/${s.slug}`} className="card group p-5 transition hover:shadow-[var(--shadow-lift)]">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ink font-display text-xl font-semibold text-gold-2">{s.name[0]}</span>
                <div className="min-w-0">
                  <p className="truncate font-semibold group-hover:text-gold-ink">{s.name}</p>
                  <p className="text-[12px] text-ink-4">{s.vendor.type === "SERVICE" ? "Service provider" : "Store"}{s.city ? ` · ${s.city}` : ""}</p>
                  {isFeatured(s.featuredUntil) && <FeaturedMark />}
                </div>
              </div>
              <p className="mt-3 line-clamp-2 min-h-10 text-[13px] text-ink-3">{s.tagline ?? s.description}</p>
              <div className="mt-3 flex items-center justify-between">
                {s.vendor.ratingCount > 0 ? <Stars value={s.vendor.ratingAvg} count={s.vendor.ratingCount} size={12} /> : <span className="text-[12px] text-ink-4">No reviews yet</span>}
                <span className="flex items-center gap-1"><VerifiedBadge status={s.vendor.verificationStatus} compact /><TrustBadge level={s.vendor.trustLevel} badges={s.vendor.trustBadges} size="xs" omit={["VERIFIED"]} /></span>
              </div>
            </Link>
          ))}
        </div>
      )}
      {total > 24 && (
        <nav className="mt-8 flex justify-center gap-2">
          {page > 1 && <Link className={buttonClass("outline", "sm")} href={`/stores?page=${page - 1}${q ? `&q=${encodeURIComponent(q)}` : ""}`}>← Previous</Link>}
          {page * 24 < total && <Link className={buttonClass("outline", "sm")} href={`/stores?page=${page + 1}${q ? `&q=${encodeURIComponent(q)}` : ""}`}>Next →</Link>}
        </nav>
      )}
    </>
  );
}
