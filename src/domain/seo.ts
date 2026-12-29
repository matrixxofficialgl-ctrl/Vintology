import type { Metadata } from "next";
import { appUrl } from "@/lib/app-url";

/**
 * Pure SEO helpers: meta-description truncation, listing description fallback
 * and JSON-LD builders. No invented business facts — the organisation block
 * carries only the name, site URL, logo and the public support address.
 */

const APP_URL = appUrl;

/** Collapse whitespace and truncate to `max` chars on a word boundary, with an ellipsis. */
export function truncateMeta(text: string | null | undefined, max = 155): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const base = (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.\-–—]+$/, "");
  return `${base}…`;
}

/**
 * Meta description for a listing: the seller's own description when it says
 * enough, otherwise a factual template built from listing fields only.
 */
export function listingMetaDescription(input: {
  title: string;
  description?: string | null;
  categoryName?: string | null;
  storeName?: string | null;
  city?: string | null;
  conditionLabel?: string | null;
  bargainEnabled?: boolean;
}): string {
  const own = (input.description ?? "").replace(/\s+/g, " ").trim();
  if (own.length >= 60) return truncateMeta(own);
  const parts = [
    `${input.title}${input.conditionLabel ? ` (${input.conditionLabel.toLowerCase()})` : ""} on Vintology`,
    input.categoryName ? `in ${input.categoryName}` : null,
    input.storeName ? `from ${input.storeName}` : null,
    input.city ? `in ${input.city}` : null,
  ].filter(Boolean);
  const template = `${parts.join(" ")}.${input.bargainEnabled ? " Make an offer and negotiate directly with the seller." : ""}${own ? ` ${own}` : ""}`;
  return truncateMeta(template);
}

/** 1200x630 card shown when a page without its own picture is shared. */
export const SHARE_IMAGE = { url: "/brand/share.jpg", width: 1200, height: 630, alt: "Vintology: buy, sell and bargain in Pakistan" };

/** Title, description, canonical address and share card for one public page. `absolute` leaves off the "· Vintology" ending. */
export function pageMetadata({ title, description, path, absolute = false, image }: { title: string; description: string; path: string; absolute?: boolean; image?: { url: string; alt: string } | null }): Metadata {
  const images = [image ?? SHARE_IMAGE];
  return {
    title: absolute ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: "Vintology", locale: "en_PK", url: path, title, description, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

/** Category pages: the parent makes names like "For Rent" clear, and services aren't goods. */
export function categoryMetadata(c: { name: string; slug: string; parents: { name: string; slug: string }[] }): Metadata {
  const parent = c.parents.at(-1);
  const within = (slug: string) => [c, ...c.parents].some((x) => x.slug === slug);
  const service = within("services");
  const goods = c.slug === "other" ? "everything else" : parent ? `${c.name.toLowerCase()} in ${parent.name.toLowerCase()}` : c.name.toLowerCase();
  return pageMetadata({
    title: c.slug === "services" ? "All Service Categories in Pakistan" : parent ? `${c.name} – ${parent.name} in Pakistan` : `${c.name} in Pakistan`,
    description: service
      ? `Find ${c.slug === "services" ? "local services" : c.name.toLowerCase() === "it services" ? "IT services" : c.name.toLowerCase()} from providers across Pakistan. Compare prices and reviews, ask questions and request a quote on Vintology.`
      : within("property")
        ? `Find property ${parent ? c.name.toLowerCase() : "for rent and for sale"} across Pakistan: houses, flats, plots and shops. See photos and prices, then message the owner or agent on Vintology.`
        : `Browse ${goods} from sellers across Pakistan. Compare new and pre-loved listings, message the seller or make an offer on Vintology.`,
    path: `/category/${c.slug}`,
  });
}

export function organizationJsonLd() {
  const url = APP_URL();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${url}/#organization`,
        name: "Vintology",
        url: `${url}/`,
        logo: `${url}/icons/icon-512.png`,
        contactPoint: { "@type": "ContactPoint", contactType: "customer support", email: "support@vintology.shop" },
      },
      {
        "@type": "WebSite",
        "@id": `${url}/#website`,
        name: "Vintology",
        url: `${url}/`,
        publisher: { "@id": `${url}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: `${url}/search?q={search_term_string}` },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  const url = APP_URL();
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: item.path.startsWith("http") ? item.path : `${url}${item.path}`,
    })),
  };
}

export function faqJsonLd(sections: { h: string; p: string[] }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: sections.map((s) => ({
      "@type": "Question",
      name: s.h,
      acceptedAnswer: { "@type": "Answer", text: s.p.join(" ") },
    })),
  };
}

export function storeJsonLd(store: {
  name: string;
  slug: string;
  tagline?: string | null;
  description?: string | null;
  city?: string | null;
  logoUrl?: string | null;
  ratingAvg?: number;
  ratingCount?: number;
}) {
  const url = APP_URL();
  return {
    "@context": "https://schema.org",
    "@type": "Store",
    name: store.name,
    url: `${url}/store/${store.slug}`,
    ...(store.tagline || store.description ? { description: truncateMeta(store.tagline ?? store.description, 300) } : {}),
    ...(store.logoUrl ? { image: store.logoUrl.startsWith("http") ? store.logoUrl : `${url}${store.logoUrl}` } : {}),
    ...(store.city ? { address: { "@type": "PostalAddress", addressLocality: store.city } } : {}),
    ...(store.ratingCount && store.ratingCount > 0
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: (store.ratingAvg ?? 0).toFixed(1), reviewCount: store.ratingCount } }
      : {}),
  };
}
