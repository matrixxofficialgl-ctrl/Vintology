/** Listing form value shape and defaults. Plain module: usable from server pages and the client form. */
import type { CONDITIONS } from "@/schemas/listing";

export type ListingFormValue = {
  kind: "PRODUCT" | "CLASSIFIED" | "SERVICE";
  title: string;
  description: string;
  categoryId: string;
  brandId: string;
  condition: (typeof CONDITIONS)[number];
  currency: string;
  price: string;
  salePrice: string;
  city: string;
  deliveryOptions: string[];
  returnPolicy: string;
  specs: { name: string; value: string }[];
  images: string[];
  variants: { id?: string; name: string; sku: string; price: string; stock: string }[];
  bargain: { enabled: boolean; minAcceptable: string; autoAcceptAt: string; autoRejectBelow: string; offerExpiryHours: string; maxRounds: string; allowCounter: boolean };
  service: { pricingModel: "FIXED" | "NEGOTIABLE" | "STARTING_AT"; isOnline: boolean; isOnSite: boolean; availability: string; deliveryDays: string };
  classified: { contactPreference: "CHAT" | "PHONE" | "BOTH"; showPhone: boolean };
};

export function emptyListing(kind: ListingFormValue["kind"], city = ""): ListingFormValue {
  return {
    kind,
    title: "",
    description: "",
    categoryId: "",
    brandId: "",
    condition: kind === "CLASSIFIED" ? "USED" : "NEW",
    currency: "PKR",
    price: "",
    salePrice: "",
    city,
    deliveryOptions: kind === "SERVICE" ? ["ON_SITE"] : kind === "CLASSIFIED" ? ["COLLECTION"] : ["DELIVERY"],
    returnPolicy: "",
    specs: [],
    images: [],
    variants: [{ name: "Default", sku: `SKU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, price: "", stock: kind === "SERVICE" ? "999" : "1" }],
    bargain: { enabled: kind === "CLASSIFIED", minAcceptable: "", autoAcceptAt: "", autoRejectBelow: "", offerExpiryHours: "48", maxRounds: "3", allowCounter: true },
    service: { pricingModel: "STARTING_AT", isOnline: false, isOnSite: true, availability: "", deliveryDays: "" },
    classified: { contactPreference: "CHAT", showPhone: false },
  };
}
