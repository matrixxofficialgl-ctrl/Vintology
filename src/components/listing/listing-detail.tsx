import { appUrl } from "@/lib/app-url";
import Link from "@/components/ui/link";
import { notFound, permanentRedirect } from "next/navigation";
import { after, connection } from "next/server";
import type { Metadata } from "next";
import { BadgeCheck, Clock, Globe, MapPin, RotateCcw, ShieldCheck, Truck } from "lucide-react";
import { getListingBySlug, recordView } from "@/server/services/catalog";
import { getActor } from "@/server/auth/session";
import { trackView } from "@/server/services/analytics";
import { db } from "@/server/db";
import { toMinor } from "@/lib/money";
import { CONDITION_LABEL } from "@/schemas/listing";
import { ListingRail, listingHref } from "./listing-card";
import { ContactSeller, Gallery, PurchasePanel, ReportButton, ServiceRequestForm } from "./product-client";
import { WishlistButton, FollowButton } from "./follow-button";
import { HelpfulButton } from "./helpful-button";
import { Badge, Price, Stars } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";
import { TrustBadge } from "@/components/brand/trust-badge";
import { formatDate, timeAgo } from "@/lib/utils";
import { JsonLd } from "@/components/seo/json-ld";
import { breadcrumbJsonLd, listingMetaDescription } from "@/domain/seo";

const APP_URL = appUrl();

export async function listingMetadata(slug: string): Promise<Metadata> {
  await connection();
  const data = await getListingBySlug(slug);
  if (!data) return { title: "Listing not found", robots: { index: false } };
  const l = data.listing;
  const description = listingMetaDescription({
    title: l.title,
    description: l.description,
    categoryName: data.path.at(-1)?.name,
    storeName: l.vendor.store?.name,
    city: l.city,
    conditionLabel: l.kind === "SERVICE" ? null : CONDITION_LABEL[l.condition],
    bargainEnabled: l.bargainEnabled,
  });
  const images = l.images.slice(0, 1).map((i) => ({ url: i.url, alt: i.alt ?? l.title }));
  return {
    title: l.title,
    description,
    alternates: { canonical: listingHref(l) },
    openGraph: { title: l.title, description, type: "website", images },
    twitter: { card: "summary_large_image", title: l.title, description, images: images.map((i) => i.url) },
  };
}

export async function ListingDetail({ params, kind }: { params: Promise<{ slug: string }>; kind: "product" | "service" }) {
  await connection();
  const { slug } = await params;
  const [data, actor] = await Promise.all([getListingBySlug(slug), getActor()]);
  if (!data) notFound();
  const { listing: l, path, reviews, related } = data;
  const isService = l.kind === "SERVICE";
  if (isService !== (kind === "service")) permanentRedirect(listingHref(l));

  const isOwner = actor?.vendorIds.includes(l.vendor.id) ?? false;
  const [liveOffer, wished, following] = actor
    ? await Promise.all([
        db.offer.findFirst({
          where: {
            buyerId: actor.userId,
            listingId: l.id,
            OR: [{ status: { in: ["PENDING", "COUNTERED"] }, expiresAt: { gt: new Date() } }, { status: "ACCEPTED", checkoutExpiresAt: { gt: new Date() } }],
          },
          select: { id: true },
        }),
        db.wishlistItem.findUnique({ where: { userId_listingId: { userId: actor.userId, listingId: l.id } } }),
        db.follow.findUnique({ where: { userId_vendorId: { userId: actor.userId, vendorId: l.vendor.id } } }),
      ])
    : [null, null, null];
  if (!isOwner) after(() => recordView(l.id, actor?.userId ?? null)); // runs after the response (waitUntil), not fire-and-forget
  await trackView("listing_view", { vendorId: l.vendor.id, actor });

  const listMinor = toMinor(l.salePrice ?? l.price);
  const variants = l.variants.map((v) => ({
    id: v.id,
    name: v.name,
    stock: v.stock,
    isDefault: v.isDefault,
    priceMinor: v.priceOverride ? toMinor(v.priceOverride) : listMinor,
  }));
  const specs = Array.isArray(l.specs) ? (l.specs as { name: string; value: string }[]).filter((s) => s?.name && s?.value) : [];
  const store = l.vendor.store;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": isService ? "Service" : "Product",
    name: l.title,
    description: l.description.slice(0, 500),
    image: l.images.map((i) => (i.url.startsWith("http") ? i.url : `${APP_URL}${i.url}`)),
    ...(l.brand && !isService ? { brand: { "@type": "Brand", name: l.brand.name } } : {}),
    ...(isService ? { provider: { "@type": "Organization", name: store?.name } } : {}),
    offers: {
      "@type": "Offer",
      price: (listMinor / 100).toFixed(2),
      priceCurrency: l.currency,
      availability: l.status === "ACTIVE" ? "https://schema.org/InStock" : l.status === "SOLD" ? "https://schema.org/SoldOut" : "https://schema.org/OutOfStock",
      ...(isService ? {} : { itemCondition: l.condition === "NEW" ? "https://schema.org/NewCondition" : l.condition === "REFURBISHED" ? "https://schema.org/RefurbishedCondition" : "https://schema.org/UsedCondition" }),
      url: `${APP_URL}${listingHref(l)}`,
    },
    ...(l.ratingCount > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: l.ratingAvg.toFixed(1), reviewCount: l.ratingCount } } : {}),
  };

  return (
    <div className="container-vt py-6 pb-24 lg:pb-6">
      <JsonLd data={jsonLd} />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          ...path.map((p) => ({ name: p.name, path: `/category/${p.slug}` })),
          { name: l.title, path: listingHref(l) },
        ])}
      />
      <nav aria-label="Breadcrumb" className="mb-5 text-[13px] text-ink-4">
        <Link href="/" className="hover:text-ink">Home</Link>
        {path.map((p) => (
          <span key={p.id}>
            <span className="mx-1.5">/</span>
            <Link href={`/category/${p.slug}`} className="hover:text-ink">{p.name}</Link>
          </span>
        ))}
      </nav>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Gallery images={l.images} title={l.title} />

        <div className="space-y-6">
          <div>
            <div className="mb-2 flex flex-wrap gap-2">
              {isService ? <Badge tone="info">Service</Badge> : <Badge>{CONDITION_LABEL[l.condition]}</Badge>}
              {l.kind === "CLASSIFIED" && <Badge tone="neutral">Classified</Badge>}
              {l.bargainEnabled && <Badge tone="gold">Accepts offers</Badge>}
              {l.brand && <Link href={`/search?brand=${l.brand.slug}`}><Badge tone="neutral">{l.brand.name}</Badge></Link>}
            </div>
            <h1 className="text-balance text-4xl font-semibold leading-tight">{l.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
              {l.ratingCount > 0 ? <a href="#reviews" className="inline-flex min-h-6 items-center"><Stars value={l.ratingAvg} count={l.ratingCount} /></a> : <span>No reviews yet</span>}
              {l.salesCount > 0 && <span>{l.salesCount} sold</span>}
              {l.city && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{l.city}</span>}
              {l.publishedAt && <span>Listed {timeAgo(l.publishedAt)}</span>}
            </div>
          </div>

          {isService ? (
            <div className="space-y-5">
              <div>
                <p className="text-[13px] uppercase tracking-wider text-ink-4">{l.serviceDetails?.pricingModel === "FIXED" ? "Fixed price" : l.serviceDetails?.pricingModel === "NEGOTIABLE" ? "Negotiable" : "Starting at"}</p>
                <Price value={l.salePrice ?? l.price} compareAt={l.salePrice ? l.price : null} currency={l.currency} size="lg" />
              </div>
              <ul className="grid grid-cols-2 gap-3 text-sm">
                {l.serviceDetails?.isOnline && <li className="flex items-center gap-2"><Globe className="h-4 w-4 text-gold" />Available online</li>}
                {l.serviceDetails?.isOnSite && <li className="flex items-center gap-2"><MapPin className="h-4 w-4 text-gold" />On-site{l.city ? ` in ${l.city}` : ""}</li>}
                {l.serviceDetails?.deliveryDays && <li className="flex items-center gap-2"><Clock className="h-4 w-4 text-gold" />~{l.serviceDetails.deliveryDays} day turnaround</li>}
                {l.serviceDetails?.availability && <li className="flex items-center gap-2"><Clock className="h-4 w-4 text-gold" />{l.serviceDetails.availability}</li>}
              </ul>
              <ServiceRequestForm listingId={l.id} currency={l.currency} signedIn={!!actor} isOwner={isOwner} />
            </div>
          ) : (
            <PurchasePanel
              listingId={l.id}
              variants={variants}
              listPriceMinor={listMinor}
              compareAtMinor={l.salePrice ? toMinor(l.price) : null}
              currency={l.currency}
              bargainEnabled={l.bargainEnabled && !!l.bargain}
              allowCounter={l.bargain?.allowCounter ?? true}
              offerExpiryHours={l.bargain?.offerExpiryHours ?? 48}
              signedIn={!!actor}
              isOwner={isOwner}
              sold={l.status !== "ACTIVE"}
              liveOfferId={liveOffer?.id ?? null}
              wishlist={<WishlistButton listingId={l.id} saved={!!wished} signedIn={!!actor} />}
            />
          )}

          {!isOwner && <ContactSeller listingId={l.id} signedIn={!!actor} title={l.title} />}

          {store && (
            <div className="card flex items-center justify-between gap-4 p-4">
              <Link href={`/store/${store.slug}`} className="flex min-w-0 items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ink font-display text-xl font-semibold text-gold-2">{store.name[0]}</span>
                <div className="min-w-0">
                  <p className="truncate font-semibold hover:text-gold-ink">{store.name}</p>
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-4">
                    <VerifiedBadge status={l.vendor.verificationStatus} />
                    <TrustBadge level={l.vendor.trustLevel} badges={l.vendor.trustBadges} size="sm" max={3} omit={["VERIFIED"]} />
                    {l.vendor.ratingCount > 0 && <span>{l.vendor.ratingAvg.toFixed(1)}★ ({l.vendor.ratingCount})</span>}
                    <span>Member since {formatDate(l.vendor.createdAt)}</span>
                  </div>
                </div>
              </Link>
              {!isOwner && <FollowButton vendorId={l.vendor.id} following={!!following} signedIn={!!actor} />}
            </div>
          )}

          {!isService && (
            <ul className="grid grid-cols-1 gap-3 rounded-2xl bg-paper-2 p-4 text-[13px] text-ink-2 sm:grid-cols-2">
              <li className="flex gap-2"><Truck className="h-4 w-4 shrink-0 text-gold" />{l.deliveryOptions.includes("DELIVERY") ? "Home delivery available" : "Collection only"}{l.deliveryOptions.includes("COLLECTION") && l.deliveryOptions.includes("DELIVERY") ? " · Collection available" : ""}</li>
              <li className="flex gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-gold" />Buyer protection: seller earnings are released after your order completes</li>
              <li className="flex gap-2"><RotateCcw className="h-4 w-4 shrink-0 text-gold" />{l.returnPolicy ?? "Returns per seller policy"}</li>
              <li className="flex gap-2"><BadgeCheck className="h-4 w-4 shrink-0 text-gold" />Secure checkout</li>
            </ul>
          )}
        </div>
      </div>

      <div className="mt-14 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section>
          <h2 className="mb-4 text-3xl font-semibold">Description</h2>
          <div className="prose-vt whitespace-pre-line text-[15px] leading-7 text-ink-2">{l.description}</div>
        </section>
        {specs.length > 0 && (
          <section>
            <h2 className="mb-4 text-3xl font-semibold">Specifications</h2>
            <dl className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white text-sm">
              {specs.map((s) => (
                <div key={s.name} className="grid grid-cols-2 gap-4 px-4 py-2.5">
                  <dt className="text-ink-3">{s.name}</dt>
                  <dd className="font-medium">{s.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>

      <section id="reviews" className="mt-14 scroll-mt-32">
        <div className="mb-5 flex items-end justify-between">
          <h2 className="text-3xl font-semibold">Reviews</h2>
          {l.ratingCount > 0 && <Stars value={l.ratingAvg} count={l.ratingCount} size={16} />}
        </div>
        {reviews.length === 0 ? (
          <p className="text-sm text-ink-3">No reviews yet. Reviews can only be written by verified buyers after delivery.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {reviews.map((r) => (
              <li key={r.id} className="card p-5">
                <div className="flex items-center justify-between gap-2">
                  <Stars value={r.rating} size={13} />
                  <span className="text-[12px] text-ink-4">{r.author.name ?? "Buyer"} · {timeAgo(r.createdAt)}</span>
                </div>
                <Badge tone="success" className="mt-2">Verified purchase</Badge>
                {r.title && <p className="mt-2 font-semibold">{r.title}</p>}
                <p className="mt-1 text-sm leading-6 text-ink-2">{r.body}</p>
                {r.sellerResponse && <p className="mt-3 rounded-xl bg-paper-2 p-3 text-[13px] text-ink-3"><b>Seller:</b> {r.sellerResponse}</p>}
                <div className="mt-3 flex items-center justify-between">
                  {actor ? <HelpfulButton reviewId={r.id} count={r.helpfulCount} /> : <span className="text-[12px] text-ink-4">{r.helpfulCount} found this helpful</span>}
                  {actor && <ReportButton targetType="REVIEW" targetId={r.id} label="Report" />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-10 flex justify-end">
        <ReportButton targetType="LISTING" targetId={l.id} />
      </div>

      {related.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-5 text-3xl font-semibold">You may also like</h2>
          <ListingRail items={related} />
        </section>
      )}
    </div>
  );
}
