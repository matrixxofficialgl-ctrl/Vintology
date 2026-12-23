import "server-only";
import { db } from "@/server/db";
import { fromMinor, toMinor } from "@/lib/money";
import type { ListingFormValue } from "./listing-form";
import type { getOwnListing } from "@/server/services/listings";

/** Categories in tree order (parent, then its children) for the select. */
export async function categoryOptions() {
  const all = await db.category.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, depth: true, parentId: true } });
  const out: typeof all = [];
  const walk = (parentId: string | null) => {
    for (const c of all.filter((x) => x.parentId === parentId)) {
      out.push(c);
      walk(c.id);
    }
  };
  walk(null);
  return out;
}

export async function brandOptions() {
  return db.brand.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

const m = (d: { toString(): string } | null | undefined) => (d === null || d === undefined ? "" : fromMinor(toMinor(d)));

export function toFormValue(l: Awaited<ReturnType<typeof getOwnListing>>): ListingFormValue {
  const specs = Array.isArray(l.specs) ? (l.specs as { name: string; value: string }[]) : [];
  return {
    kind: l.kind === "DIGITAL" ? "PRODUCT" : l.kind,
    title: l.title,
    description: l.description,
    categoryId: l.categoryId,
    brandId: l.brandId ?? "",
    condition: l.condition,
    currency: l.currency,
    price: m(l.price),
    salePrice: m(l.salePrice),
    city: l.city ?? "",
    deliveryOptions: l.deliveryOptions,
    returnPolicy: l.returnPolicy ?? "",
    specs,
    images: l.images.map((i) => i.url),
    variants: l.variants.map((v) => ({ id: v.id, name: v.name, sku: v.sku, price: m(v.priceOverride), stock: String(v.stock) })),
    bargain: {
      enabled: l.bargainEnabled,
      minAcceptable: m(l.bargain?.minAcceptable),
      autoAcceptAt: m(l.bargain?.autoAcceptAt),
      autoRejectBelow: m(l.bargain?.autoRejectBelow),
      offerExpiryHours: String(l.bargain?.offerExpiryHours ?? 48),
      maxRounds: String(l.bargain?.maxRounds ?? 3),
      allowCounter: l.bargain?.allowCounter ?? true,
    },
    service: {
      pricingModel: l.serviceDetails?.pricingModel ?? "STARTING_AT",
      isOnline: l.serviceDetails?.isOnline ?? false,
      isOnSite: l.serviceDetails?.isOnSite ?? true,
      availability: l.serviceDetails?.availability ?? "",
      deliveryDays: l.serviceDetails?.deliveryDays?.toString() ?? "",
    },
    classified: { contactPreference: (l.classifiedDetails?.contactPreference as "CHAT" | "PHONE" | "BOTH") ?? "CHAT", showPhone: l.classifiedDetails?.showPhone ?? false },
  };
}
