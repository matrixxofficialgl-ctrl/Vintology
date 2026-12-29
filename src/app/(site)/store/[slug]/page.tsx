import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { MapPin, Package, Star, CalendarDays } from "lucide-react";
import { getStoreBySlug } from "@/server/services/catalog";
import { getActor } from "@/server/auth/session";
import { trackView } from "@/server/services/analytics";
import { db } from "@/server/db";
import { BrowseResults, type RawParams } from "@/components/listing/browse";
import { FollowButton } from "@/components/listing/follow-button";
import { GridSkeleton, Skeleton, Stars } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";
import { TrustBadge } from "@/components/brand/trust-badge";
import { formatDate, timeAgo } from "@/lib/utils";
import { JsonLd } from "@/components/seo/json-ld";
import { pageMetadata, storeJsonLd, truncateMeta } from "@/domain/seo";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<RawParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const data = await getStoreBySlug((await params).slug);
  if (!data) return { title: "Store not found", robots: { index: false, follow: false } };
  const { store } = data;
  const own = store.description ?? store.tagline ?? "";
  return pageMetadata({
    title: store.name,
    description: own.trim().length >= 60 ? truncateMeta(own) : truncateMeta(`${own.trim() ? `${own.trim().replace(/[.!]$/, "")}. ` : ""}Shop ${store.name} on Vintology${store.city ? `, based in ${store.city}` : ""}. See listings and reviews, message the seller and make an offer.`),
    path: `/store/${store.slug}`,
    image: store.bannerUrl ? { url: store.bannerUrl, alt: store.name } : null,
  });
}

export default function StorePage(props: Props) {
  return (
    <Suspense fallback={<div className="container-vt py-8"><Skeleton className="mb-8 h-48 rounded-3xl" /><GridSkeleton count={8} /></div>}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Props) {
  await connection();
  const { slug } = await params;
  const [data, actor] = await Promise.all([getStoreBySlug(slug), getActor()]);
  if (!data) notFound();
  const { store, reviews, categories } = data;
  const following = actor ? !!(await db.follow.findUnique({ where: { userId_vendorId: { userId: actor.userId, vendorId: store.vendorId } } })) : false;
  const isOwner = actor?.vendorIds.includes(store.vendorId) ?? false;
  await trackView("store_view", { vendorId: store.vendorId, actor });
  return (
    <>
      <JsonLd data={storeJsonLd({ ...store, ratingAvg: store.vendor.ratingAvg, ratingCount: store.vendor.ratingCount })} />
      <section className="relative bg-ink text-paper">
        <div className="pointer-events-none absolute inset-0 opacity-[0.10]" style={{ backgroundImage: "radial-gradient(circle at 80% 30%, var(--color-gold) 0, transparent 45%)" }} />
        <div className="container-vt relative flex flex-col gap-6 py-10 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-center gap-5">
            <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full border-2 border-gold bg-ink-2 font-display text-4xl font-semibold text-gold-2">{store.name[0]}</span>
            <div>
              <h1 className="text-4xl font-semibold">{store.name}</h1>
              {store.tagline && <p className="mt-1 text-paper/70">{store.tagline}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-paper/70">
                <VerifiedBadge status={store.vendor.verificationStatus} />
                <TrustBadge level={store.vendor.trustLevel} badges={store.vendor.trustBadges} size="md" omit={["VERIFIED"]} className="[&>a]:text-paper/70" />
                {store.city && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{store.city}</span>}
                <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5" />{store.vendor.ratingCount > 0 ? `${store.vendor.ratingAvg.toFixed(1)} (${store.vendor.ratingCount})` : "New"}</span>
                <span className="inline-flex items-center gap-1"><Package className="h-3.5 w-3.5" />{store.vendor.salesCount} sold</span>
                <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />Since {formatDate(store.vendor.createdAt)}</span>
                <span>{store.followersCount} followers</span>
              </div>
            </div>
          </div>
          {isOwner ? (
            <Link href="/seller/settings" className="rounded-full border border-white/30 px-4 py-2 text-sm hover:border-gold">Edit store</Link>
          ) : (
            <div className="[&_a]:border-white/40 [&_a]:text-paper [&_button]:border-white/40 [&_button]:text-paper">
              <FollowButton vendorId={store.vendorId} following={following} signedIn={!!actor} />
            </div>
          )}
        </div>
      </section>
      <div className="container-vt grid gap-10 py-8">
        {categories.length > 0 && (
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {categories.map((c) => (
              <Link key={c.slug} href={`/store/${store.slug}?category=${c.slug}`} className="tap inline-flex shrink-0 items-center rounded-full border border-line bg-white px-4 py-1.5 text-sm hover:border-gold">{c.name}</Link>
            ))}
          </div>
        )}
        <BrowseResults raw={await searchParams} preset={{ store: store.slug }} basePath={`/store/${store.slug}`} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section>
            <h2 className="mb-4 text-2xl font-semibold">Customer reviews</h2>
            {reviews.length === 0 ? (
              <p className="text-sm text-ink-3">No reviews yet.</p>
            ) : (
              <ul className="space-y-4">
                {reviews.map((r) => (
                  <li key={r.id} className="card p-4">
                    <div className="flex items-center justify-between">
                      <Stars value={r.rating} size={13} />
                      <span className="text-[12px] text-ink-4">{r.author.name ?? "Buyer"} · {timeAgo(r.createdAt)}</span>
                    </div>
                    <p className="mt-2 text-sm">{r.body}</p>
                    {r.sellerResponse && <p className="mt-2 rounded-lg bg-paper-2 p-3 text-[13px] text-ink-3"><b>Store reply:</b> {r.sellerResponse}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <aside className="card space-y-4 p-5 text-sm">
            <h2 className="text-xl font-semibold">About this store</h2>
            {store.description && <p className="whitespace-pre-line text-ink-3">{store.description}</p>}
            {store.vendor.settings?.shippingPolicy && <div><p className="font-semibold">Shipping</p><p className="text-ink-3">{store.vendor.settings.shippingPolicy}</p></div>}
            {store.vendor.settings?.returnPolicy && <div><p className="font-semibold">Returns</p><p className="text-ink-3">{store.vendor.settings.returnPolicy}</p></div>}
            {store.vendor.settings?.handlingDays != null && <p className="text-ink-3">Usually ships within {store.vendor.settings.handlingDays} day(s).</p>}
          </aside>
        </div>
      </div>
    </>
  );
}
