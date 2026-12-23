import { z } from "zod";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";

/** Major-unit money string/number from a form → validated integer minor units. */
export const moneyInput = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).replace(/[, ]/g, "").trim())
  .refine((v) => /^\d{1,12}(\.\d{1,2})?$/.test(v), "Enter a valid amount.")
  .transform((v) => {
    const [w, f = ""] = v.split(".");
    return Number(w) * 100 + Number((f + "00").slice(0, 2));
  });

// Optional money: missing, null or "" all mean "not set". `.nullish()` keeps the key optional under Zod 4.
const optionalMoney = z
  .union([z.literal(""), moneyInput])
  .nullish()
  .transform((v): number | null => (v === "" || v === null || v === undefined ? null : v));

export const LISTING_KINDS = ["PRODUCT", "CLASSIFIED", "SERVICE"] as const;
export const CONDITIONS = ["NEW", "LIKE_NEW", "USED", "REFURBISHED", "FOR_PARTS"] as const;
export const DELIVERY_OPTIONS = ["DELIVERY", "COLLECTION", "ONLINE", "ON_SITE"] as const;

export const CONDITION_LABEL: Record<(typeof CONDITIONS)[number], string> = {
  NEW: "New",
  LIKE_NEW: "Like New",
  USED: "Used",
  REFURBISHED: "Refurbished",
  FOR_PARTS: "For Parts",
};

const imageUrl = z
  .string()
  .trim()
  .max(500)
  .refine((u) => u.startsWith("/uploads/") || u.startsWith("/demo/") || /^https:\/\//.test(u), "Invalid image URL.");

export const variantInput = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(60).default("Default"),
  sku: z.string().trim().min(1, "SKU required").max(60).regex(/^[A-Za-z0-9._-]+$/, "Letters, numbers, dot, dash and underscore only."),
  colour: z.string().trim().max(30).optional(),
  size: z.string().trim().max(30).optional(),
  price: optionalMoney,
  stock: z.coerce.number().int().min(0).max(1_000_000),
});

export const bargainInput = z.object({
  enabled: z.boolean().default(false),
  minAcceptable: optionalMoney,
  autoAcceptAt: optionalMoney,
  autoRejectBelow: optionalMoney,
  offerExpiryHours: z.coerce.number().int().min(1).max(336).default(48),
  maxRounds: z.coerce.number().int().min(1).max(10).default(3),
  allowCounter: z.boolean().default(true),
});

export const listingInput = z.object({
  kind: z.enum(LISTING_KINDS),
  title: z.string().trim().min(5, "Title must be at least 5 characters.").max(120),
  description: z.string().trim().min(20, "Describe the item in at least 20 characters.").max(5000),
  categoryId: z.string().min(1, "Choose a category."),
  brandId: z.string().optional().nullable(),
  condition: z.enum(CONDITIONS).default("NEW"),
  currency: z.enum(SUPPORTED_CURRENCIES).default("PKR"),
  price: moneyInput.refine((v) => v > 0, "Price must be greater than zero."),
  salePrice: optionalMoney,
  city: z.string().trim().max(60).optional(),
  deliveryOptions: z.array(z.enum(DELIVERY_OPTIONS)).min(1, "Choose at least one delivery option."),
  returnPolicy: z.string().trim().max(1000).optional(),
  specs: z.array(z.object({ name: z.string().trim().min(1).max(40), value: z.string().trim().min(1).max(200) })).max(30).default([]),
  images: z.array(imageUrl).min(1, "Add at least one photo.").max(10),
  variants: z.array(variantInput).min(1).max(50),
  bargain: bargainInput.default({ enabled: false, minAcceptable: null, autoAcceptAt: null, autoRejectBelow: null, offerExpiryHours: 48, maxRounds: 3, allowCounter: true }),
  service: z
    .object({
      pricingModel: z.enum(["FIXED", "NEGOTIABLE", "STARTING_AT"]).default("STARTING_AT"),
      isOnline: z.boolean().default(false),
      isOnSite: z.boolean().default(true),
      availability: z.string().trim().max(120).optional(),
      deliveryDays: z.coerce.number().int().min(0).max(365).optional(),
    })
    .optional(),
  classified: z
    .object({ contactPreference: z.enum(["CHAT", "PHONE", "BOTH"]).default("CHAT"), showPhone: z.boolean().default(false) })
    .optional(),
  submit: z.boolean().default(true), // false = save as draft
});

export type ListingInput = z.infer<typeof listingInput>;

export const searchQuery = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().max(80).optional(),
  kind: z.enum(LISTING_KINDS).optional(),
  brand: z.string().max(80).optional(),
  condition: z.enum(CONDITIONS).optional(),
  city: z.string().max(60).optional(),
  min: z.coerce.number().min(0).optional(),
  max: z.coerce.number().min(0).optional(),
  rating: z.coerce.number().min(1).max(5).optional(),
  bargain: z.enum(["1"]).optional(),
  verified: z.enum(["1"]).optional(),
  delivery: z.enum(DELIVERY_OPTIONS).optional(),
  store: z.string().max(80).optional(),
  deals: z.enum(["1"]).optional(),
  sort: z.enum(["recommended", "newest", "price_asc", "price_desc", "popular", "rating"]).default("recommended"),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type SearchQuery = z.infer<typeof searchQuery>;
