import type { Metadata } from "next";
import { trackView } from "@/server/services/analytics";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { BadgeCheck, Handshake, MessageCircle, ShieldCheck } from "lucide-react";
import { getHomeData, getRecentlyViewed } from "@/server/services/catalog";
import { homePlacements } from "@/server/services/promotions";
import { getActor } from "@/server/auth/session";
import { ListingRail } from "@/components/listing/listing-card";
import { CategoryIcon } from "@/components/listing/category-icon";
import { ButtonLink, GridSkeleton, SectionTitle, Skeleton, Stars } from "@/components/ui/primitives";
import { StoreGrid } from "@/components/listing/store-card";
import { SearchBar } from "@/components/layout/search-bar";
import { SisterBrands } from "@/components/brand/sister-brands";
import { HeroOffer } from "@/components/brand/hero-offer";
import { HeroVideo } from "@/components/brand/hero-video";
import { CATEGORY_TREE } from "@/domain/categories";
import { pageMetadata } from "@/domain/seo";

export const metadata: Metadata = pageMetadata({
  title: "Vintology: Buy, Sell & Bargain Online in Pakistan",
  description: "Shop new and pre-loved fashion, watches, electronics and collectibles from sellers across Pakistan. Make an offer, agree a price, or list your own item.",
  path: "/",
  absolute: true,
});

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
    // compact search row and the bottom nav), with the video loop behind the copy. Phones have the
    // header's search row directly above, so the hero's own box starts at sm.
    <section className="relative flex min-h-[calc(100svh-12rem)] items-center overflow-hidden bg-ink text-paper md:min-h-[calc(100svh-8rem)] lg:min-h-[calc(100svh-9rem)]">
      <HeroVideo />
      <div className="container-vt relative grid w-full grid-cols-1 gap-10 py-8 min-[375px]:py-12 sm:py-16 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-center lg:gap-16">
        <div>
          <h1 className="max-w-[13ch] text-balance text-[2.5rem] font-semibold leading-[1.02] min-[375px]:text-5xl sm:text-6xl xl:text-7xl">Buy, sell and bargain for remarkable finds</h1>
          <p className="mt-5 max-w-xl text-[17px] leading-7 text-paper/80">
            New and pre-loved fashion, watches, electronics and collectibles from sellers across Pakistan. Like something? Make an offer and agree the price with the seller.
          </p>
          <SearchBar className="mt-8 hidden max-w-2xl sm:flex" />
          <div className="mt-8 flex flex-wrap gap-3 sm:mt-5">
            <ButtonLink href="/search" variant="gold" size="lg">Shop the marketplace</ButtonLink>
            <ButtonLink href="/sell" size="lg" className="border border-paper/60 bg-transparent hover:bg-paper hover:text-ink">Sell an item</ButtonLink>
          </div>
          <nav aria-label="Popular categories" className="mt-7">
            <ul className="flex flex-wrap gap-x-5 gap-y-1">
              {CATEGORY_TREE.slice(0, 6).map((c) => (
                <li key={c.slug}>
                  <Link href={`/category/${c.slug}`} className="inline-flex min-h-11 items-center text-[15px] text-paper/85 underline decoration-paper/30 underline-offset-[6px] transition hover:text-gold-2 hover:decoration-gold-2">
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <HeroOffer />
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

function SellCta() {
  return (
    <section className="grid grid-cols-1 gap-5 overflow-hidden rounded-3xl border border-gold/30 bg-gold-wash p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-10">
      <div>
        <h2 className="text-3xl font-semibold sm:text-4xl">Have something to sell?</h2>
        <p className="mt-2 max-w-xl text-ink-3">Registration and standard listings are free. Choose a fixed price or let buyers make offers, and keep control of your minimum.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <ButtonLink href="/sell/new" size="lg">Sell something</ButtonLink>
        <ButtonLink href="/register?intent=vendor" variant="outline" size="lg">Open a store</ButtonLink>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = {
    Buying: ["Search or browse, and message the seller if you have a question.", "Buy at the listed price, or make an offer where the seller accepts them.", "Choose delivery at checkout, or collect where the seller offers it.", "Confirm it arrived. If something is wrong, open a return or dispute from your order."],
    Selling: ["Register for free and set up your seller profile. We review stores and service providers before they go live.", "Add photos, an honest description and a price. New listings may be checked before they appear.", "Answer questions and accept, decline or counter offers.", "Arrange delivery with the buyer. Your earnings are released when the order completes."],
  };
  return (
    <section>
      <SectionTitle title="How Vintology works" />
      <div className="grid gap-8 md:grid-cols-2 md:gap-12">
        {Object.entries(steps).map(([who, list]) => (
          <div key={who}>
            <h3 className="border-b border-gold/40 pb-2 text-xl font-semibold">{who}</h3>
            <ol className="mt-4 space-y-4">
              {list.map((text, i) => (
                <li key={text} className="flex gap-4 text-[15px] leading-6 text-ink-2">
                  <span className="w-5 shrink-0 font-display text-2xl font-semibold leading-6 text-gold-ink" aria-hidden>{i + 1}</span>
                  {text}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

function Help() {
  const links = [
    { href: "/buyer-protection", t: "Buyer protection", d: "What is covered when an order goes wrong" },
    { href: "/trust", t: "Trust and badges", d: "How sellers earn their trust level" },
    { href: "/returns-policy", t: "Returns", d: "When and how you can send an item back" },
    { href: "/contact", t: "Contact support", d: "Send our team a message" },
  ];
  return (
    <section>
      <SectionTitle title="Safety and support" href="/help" linkLabel="Help centre" />
      <ul className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
        {links.map((l) => (
          <li key={l.href} className="border-t border-line">
            <Link href={l.href} className="group block min-h-11 py-4">
              <span className="block font-semibold group-hover:text-gold-ink">{l.t}</span>
              <span className="block text-sm text-ink-3">{l.d}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function HomeSections() {
  await connection();
  await trackView("page_view");
  // Never replace the homepage with the error boundary if catalog data fails
  // (e.g. Workers subrequest limits): render hero + trust strip + sell CTA.
  const [d, promoted] = await Promise.all([
    getHomeData().catch((e) => {
      console.error("[home] catalog data failed", e instanceof Error ? e.message : e);
      return null;
    }),
    homePlacements().catch((e) => {
      console.error("[home] placements failed", e instanceof Error ? e.message : e);
      return { products: [], stores: [], campaigns: [] };
    }),
  ]);
  if (!d) {
    return (
      <>
        <TrustStrip />
        <div className="container-vt space-y-14 py-12">
          <SisterBrands />
          <SellCta />
          <HowItWorks />
          <Help />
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

        {promoted.campaigns.map((c) => (
          <section key={c.id} className="rounded-3xl bg-gold-wash p-5 sm:p-8">
            <SectionTitle title={c.title} subtitle={c.subtitle ?? "Paid placements by our sellers"} />
            <ListingRail items={c.items} />
          </section>
        ))}

        <section>
          <SectionTitle title="Featured products" subtitle={promoted.products.length > 0 ? "Paid placements by our sellers" : undefined} />
          {promoted.products.length > 0 ? (
            <ListingRail items={promoted.products} />
          ) : (
            <div className="flex flex-col items-start gap-4 rounded-2xl border border-dashed border-line-2 bg-white/60 p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[15px] text-ink-3">Nothing is featured right now. See what sellers have just added.</p>
              <ButtonLink href="/search?sort=newest" variant="outline">Browse new listings</ButtonLink>
            </div>
          )}
        </section>

        {d.flashDeals.length > 0 && (
          <section className="rounded-3xl bg-gradient-to-br from-gold-wash to-paper p-5 sm:p-8">
            <SectionTitle title="Best bargains" subtitle="Items our sellers have marked down" href="/deals" />
            <ListingRail items={d.flashDeals} />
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

        {(promoted.stores.length > 0 || d.popularStores.length > 0) && (
          <section>
            <SectionTitle title={promoted.stores.length > 0 ? "Featured stores" : "Popular stores"} subtitle={promoted.stores.length > 0 ? "Paid placements by our sellers" : undefined} href="/stores" />
            <StoreGrid stores={promoted.stores.length > 0 ? promoted.stores : d.popularStores} featured={promoted.stores.length > 0} />
          </section>
        )}

        {d.classifieds.length > 0 && (
          <section>
            <SectionTitle title="Classifieds" subtitle="Deal directly with sellers near you" href="/classifieds" />
            <ListingRail items={d.classifieds} />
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

        <SellCta />
        <HowItWorks />
        <Help />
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
