import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { db } from "@/server/db";
import { PUBLIC_LISTING_WHERE } from "@/server/services/listing-shapes";

const APP_URL = process.env.APP_URL ?? "http://localhost:3000";
const STATIC = ["", "/search", "/categories", "/classifieds", "/services", "/deals", "/bargain", "/stores", "/sell", "/about", "/contact", "/help", "/seller-centre", "/buyer-protection", "/trust", "/seller-guidelines", "/returns-policy", "/shipping-policy", "/terms", "/privacy", "/cookie-policy", "/download"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (process.env.VT_ENV === "staging") return [];
  await connection();
  const [listings, categories, stores] = await Promise.all([
    db.listing.findMany({ where: PUBLIC_LISTING_WHERE, select: { slug: true, kind: true, updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 45000 }),
    db.category.findMany({ where: { isActive: true }, select: { slug: true } }),
    db.store.findMany({ where: { vendor: { status: "APPROVED", deletedAt: null } }, select: { slug: true, updatedAt: true } }),
  ]);
  return [
    ...STATIC.map((p) => ({ url: `${APP_URL}${p}`, changeFrequency: "weekly" as const, priority: p === "" ? 1 : 0.6 })),
    ...categories.map((c) => ({ url: `${APP_URL}/category/${c.slug}`, changeFrequency: "daily" as const, priority: 0.7 })),
    ...stores.map((s) => ({ url: `${APP_URL}/store/${s.slug}`, lastModified: s.updatedAt, priority: 0.5 })),
    ...listings.map((l) => ({ url: `${APP_URL}/${l.kind === "SERVICE" ? "service" : "product"}/${l.slug}`, lastModified: l.updatedAt, priority: 0.8 })),
  ];
}
