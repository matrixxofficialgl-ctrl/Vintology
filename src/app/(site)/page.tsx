import type { Metadata } from "next";
import { trackView } from "@/server/services/analytics";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { BadgeCheck, Handshake, MessageCircle, ShieldCheck } from "lucide-react";
import { getHomeData, getRecentlyViewed } from "@/server/services/catalog";
import { getActor } from "@/server/auth/session";
import { ListingRail } from "@/components/listing/listing-card";
import { CategoryIcon } from "@/components/listing/category-icon";
import { ButtonLink, GridSkeleton, SectionTitle, Skeleton, Stars } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";
import { TrustBadge } from "@/components/brand/trust-badge";
import { SearchBar } from "@/components/layout/search-bar";
import { SisterBrands } from "@/components/brand/sister-brands";
import { HeroVideo } from "@/components/brand/hero-video";
import { CATEGORY_TREE } from "@/domain/categories";

export const metadata: Metadata = {
  title: { absolute: "Vintology — Discover. Bargain. Buy. Sell." },
  description: "Vintology is a premium marketplace to discover, bargain, buy and sell — new and pre-loved products, classifieds, trusted stores and local services.",
  alternates: { canonical: "/" },
  openGraph: { title: "Vintology — Discover. Bargain. Buy. Sell.", url: "/", type: "website", images: ["/brand/vintology-logo.png"] },
  twitter: { card: "summary_large_image", title: "Vintology — Discover. Bargain. Buy. Sell." },
};

export default function HomePage() {
  return (
    <>
      <Hero />
      <Suspense fallback={<HomeSkeleton />}>
        <HomeSections />
      </Suspense>
    </>
  );
}

function Hero() {
  return (
    // Fills the first screen under the sticky header (desktop header ≈ 9rem; phones also lose the
    // compact search row and the bottom nav), with the video loop behind the copy.
    <section className="relative flex min-h-[calc(100svh-12rem)] items-center overflow-hidden bg-ink text-paper md:min-h-[calc(100svh-8rem)] lg:min-h-[calc(100svh-9rem)]">
      <HeroVideo />
      <div className="container-vt relative grid grid-cols-1 w-full gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center">
        <div>
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-gold-2">Discover · Bargain · Buy · Sell</p>
          <h1 className="text-balance text-5xl font-semibold leading-[1.02] sm:text-6xl lg:text-7xl">
            Find something <em className="text-gold-2">remarkable.</em>
            <br /> Name your price.
          </h1>
          <p className="mt-5 max-w-xl text-[17px] leading-7 text-paper/70">
            New and pre-loved fashion, watches, electronics and collectibles from trusted stores and individual sellers — plus local services. Make an offer and negotiate directly with the seller.
          </p>
          <div className="mt-8 max-w-2xl">
            <Suspense fallback={<div className="h-12 rounded-full bg-white" />}>
              <SearchBar />
            </Suspense>
          </div>
          <div className="mt-5 flex flex-wrap gap-2 pb-20 sm:pb-0">
            {CATEGORY_TREE.slice(0, 6).map((c) => (
              <Link key={c.slug} href={`/category/${c.slug}`} className="tap inline-flex items-center rounded-full border border-white/15 px-3.5 py-1.5 text-sm text-paper/80 transition hover:border-gold hover:text-gold-2">
                {c.name}
              </Link>
            ))}
          </div>
        </div>
        <div className="hidden lg:block">
          <div className="relative mx-auto max-w-sm rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur">
            <p className="text-xs uppercase tracking-[0.2em] text-gold-2">How bargaining works</p>
            <ol className="mt-4 space-y-4 text-sm">
              {[
                ["Make an offer", "Propose your price on any item marked “Make an offer”."],
                ["Negotiate", "The seller accepts, declines or counters — up to the rounds they allow."],
                ["Buy at your price", "Once agreed, your price is locked for you at checkout."],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold font-display font-bold text-ink">{i + 1}</span>
                  <div>
                    <p className="font-medium text-paper">{t}</p>
                    <p className="text-paper/60">{d}</p>
                  </div>
                </li>
              ))}
            </ol>
            <ButtonLink href="/bargain" variant="gold" className="mt-6 w-full">
              Explore the Bargain Zone
            </ButtonLink>
          </div>
        </div>
      </div>
    </section>
  );
}

function TrustStrip() {
  const items = [
    { icon: ShieldCheck, t: "Buyer protection", d: "Seller earnings are released after your order completes." },
    { icon: Handshake, t: "Fair bargaining", d: "Negotiate privately — your agreed price is locked." },
    { icon: BadgeCheck, t: "Seller verification badges", d: "Businesses are reviewed before they can trade." },
    { icon: MessageCircle, t: "Direct messaging", d: "Ask sellers anything before you buy." },
  ];
  return (
    <section className="border-b border-line bg-white">
      <div className="container-vt grid grid-cols-2 gap-4 py-6 lg:grid-cols-4">
        {items.map(({ icon: Icon, t, d }) => (
          <div key={t} className="flex items-start gap-3">
            <Icon className="mt-0.5 h-6 w-6 shrink-0 text-gold" strokeWidth={1.5} />
            <div>
              <p className="text-sm font-semibold">{t}</p>
              <p className="hidden text-[13px] text-ink-3 sm:block">{d}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

async function HomeSections() {
  await connection();
  await trackView("page_view");
  // Never replace the homepage with the error boundary if catalog data fails
  // (e.g. Workers subrequest limits): render hero + trust strip + sell CTA.
  const d = await getHomeData().catch((e) => {
    console.error("[home] catalog data failed", e instanceof Error ? e.message : e);
    return null;
  });
  if (!d) {
    return (
      <>
        <TrustStrip />
        <div className="container-vt space-y-14 py-12">
          <SisterBrands />
          <section className="grid gap-5 overflow-hidden rounded-3xl border border-gold/30 bg-gold-wash p-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-10">
            <div>
              <h2 className="text-3xl font-semibold sm:text-4xl">Have something to sell?</h2>
              <p className="mt-2 max-w-xl text-ink-3">List it in minutes. Choose a fixed price or let buyers make offers — you stay in control of your minimum.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/sell/new" size="lg">Sell something</ButtonLink>
              <ButtonLink href="/register?intent=vendor" variant="outline" size="lg">Open a store</ButtonLink>
            </div>
          </section>
        </div>
      </>
    );
  }
  return (
    <>
      <TrustStrip />
      <div className="container-vt space-y-14 py-12">
        <section>
          <SectionTitle title="Shop by category" href="/categories" />
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {d.categories.map((c) => (
              <Link key={c.id} href={`/category/${c.slug}`} className="group flex flex-col items-center gap-2.5 rounded-2xl border border-line bg-white p-4 text-center transition hover:-translate-y-0.5 hover:border-gold/50 hover:shadow-[var(--shadow-soft)]">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gold-wash text-gold-ink transition group-hover:bg-ink group-hover:text-gold-2">
                  <CategoryIcon name={c.icon} className="h-6 w-6" />
                </span>
                <span className="text-[13px] font-medium">{c.name}</span>
              </Link>
            ))}
          </div>
        </section>

        <SisterBrands />

        {d.flashDeals.length > 0 && (
          <section className="rounded-3xl bg-gradient-to-br from-gold-wash to-paper p-5 sm:p-8">
            <SectionTitle title="Flash deals" subtitle="Limited-time price drops from our sellers" href="/deals" />
            <ListingRail items={d.flashDeals} />
          </section>
        )}

        {d.sponsored.length > 0 && (
          <section>
            <SectionTitle title="Sponsored picks" />
            <ListingRail items={d.sponsored} />
          </section>
        )}

        <section>
          <SectionTitle title="Trending now" href="/search?sort=popular" />
          <ListingRail items={d.trending} />
        </section>

        {d.bargain.length > 0 && (
          <section className="overflow-hidden rounded-3xl bg-ink p-5 text-paper sm:p-8">
            <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.25em] text-gold-2">Bargain zone</p>
                <h2 className="mt-1 text-3xl font-semibold">Make an offer they can’t refuse</h2>
              </div>
              <Link href="/bargain" className="text-sm font-medium text-gold-2 hover:underline">
                See all bargain items →
              </Link>
            </div>
            <div className="[&_h3]:text-paper [&_.text-ink]:text-paper">
              <ListingRail items={d.bargain} />
            </div>
          </section>
        )}

        <section>
          <SectionTitle title="Recently added" href="/search?sort=newest" />
          <ListingRail items={d.recent} />
        </section>

        {d.featuredStores.length > 0 && (
          <section>
            <SectionTitle title="Featured stores" href="/stores" />
            <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
              {d.featuredStores.map((s) => (
                <Link key={s.id} href={`/store/${s.slug}`} className="card group p-5 transition hover:shadow-[var(--shadow-lift)]">
                  <div className="flex items-center gap-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ink font-display text-xl font-semibold text-gold-2">{s.name[0]}</span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold group-hover:text-gold-ink">{s.name}</p>
                      <span className="flex flex-wrap items-center gap-1.5"><VerifiedBadge status={s.vendor.verificationStatus} /><TrustBadge level={s.vendor.trustLevel} badges={s.vendor.trustBadges} size="xs" omit={["VERIFIED"]} /></span>
                    </div>
                  </div>
                  <p className="mt-3 line-clamp-2 text-[13px] text-ink-3">{s.tagline ?? s.description}</p>
                  <div className="mt-3 flex items-center justify-between text-[12px] text-ink-4">
                    {s.vendor.ratingCount > 0 ? <Stars value={s.vendor.ratingAvg} count={s.vendor.ratingCount} size={12} /> : <span>New store</span>}
                    <span>{s.followersCount} followers</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {d.used.length > 0 && (
          <section>
            <SectionTitle title="Pre-loved & vintage" subtitle="Used, like-new and refurbished finds" href="/search?condition=USED" />
            <ListingRail items={d.used} />
          </section>
        )}

        {d.newest.length > 0 && (
          <section>
            <SectionTitle title="Brand new" href="/search?condition=NEW" />
            <ListingRail items={d.newest} />
          </section>
        )}

        {d.services.length > 0 && (
          <section>
            <SectionTitle title="Services marketplace" subtitle="Tailors, designers, technicians and more" href="/services" />
            <ListingRail items={d.services} />
          </section>
        )}

        <Suspense fallback={null}>
          <RecentlyViewed />
        </Suspense>

        {d.topRated.length > 0 && (
          <section>
            <SectionTitle title="Top rated" href="/search?sort=rating" />
            <ListingRail items={d.topRated} />
          </section>
        )}

        {d.topSellers.length > 0 && (
          <section>
            <SectionTitle title="Top-rated sellers" href="/stores" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {d.topSellers.map((v) => (
                <Link key={v.id} href={v.store ? `/store/${v.store.slug}` : "/stores"} className="card flex flex-col items-center p-4 text-center transition hover:shadow-[var(--shadow-lift)]">
                  <span className="mb-2 flex h-14 w-14 items-center justify-center rounded-full border-2 border-gold bg-ink font-display text-2xl font-semibold text-gold-2">{v.store?.name[0]}</span>
                  <p className="line-clamp-1 text-sm font-semibold">{v.store?.name}</p>
                  <Stars value={v.ratingAvg} count={v.ratingCount} size={11} />
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="grid grid-cols-1 gap-5 overflow-hidden rounded-3xl border border-gold/30 bg-gold-wash p-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-10">
          <div>
            <h2 className="text-3xl font-semibold sm:text-4xl">Have something to sell?</h2>
            <p className="mt-2 max-w-xl text-ink-3">List it in minutes. Choose a fixed price or let buyers make offers — you stay in control of your minimum.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href="/sell/new" size="lg">Sell something</ButtonLink>
            <ButtonLink href="/register?intent=vendor" variant="outline" size="lg">Open a store</ButtonLink>
          </div>
        </section>
      </div>
    </>
  );
}

async function RecentlyViewed() {
  const actor = await getActor();
  if (!actor) return null;
  const items = await getRecentlyViewed(actor.userId);
  if (items.length === 0) return null;
  return (
    <section>
      <SectionTitle title="Recently viewed" href="/account/recently-viewed" />
      <ListingRail items={items} />
    </section>
  );
}

function HomeSkeleton() {
  return (
    <div className="container-vt space-y-12 py-12">
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <GridSkeleton count={5} />
      <GridSkeleton count={5} />
    </div>
  );
}
