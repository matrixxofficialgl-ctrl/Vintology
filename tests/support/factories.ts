import { db } from "@/server/db";
import { loadActor, type Actor } from "@/server/auth/actor";
import { seedCategories, seedPlatformDefaults, seedRbac, seedTagsAndLabels } from "../../prisma/seed-lib";
import type { RoleKey } from "@/domain/permissions";
import type { ListingKind, VendorStatus, VendorType, VerificationStatus } from "@/generated/prisma/client";
import { randomUUID } from "node:crypto";

let categoryIds: Record<string, string> = {};

export async function resetDb() {
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
  await seedRbac(db, { reset: true });
  categoryIds = await seedCategories(db);
  await seedPlatformDefaults(db);
  await seedTagsAndLabels(db);
  // commission is off by default; most money tests check it, so they run with it on
  await db.platformSetting.create({ data: { key: "monetisation.commissions", value: true } });
}

export const cat = (slug: string) => categoryIds[slug];

export async function makeUser(roles: RoleKey[] = ["shopper"], name = "Test User"): Promise<Actor> {
  const user = await db.user.create({ data: { email: `${randomUUID()}@test.local`, name, emailVerifiedAt: new Date() } });
  for (const key of roles) {
    const role = await db.role.findUniqueOrThrow({ where: { key } });
    await db.userRole.create({ data: { userId: user.id, roleId: role.id } });
  }
  return (await loadActor(user.id))!;
}

export async function makeVendor(opts: { type?: VendorType; status?: VendorStatus; verification?: VerificationStatus; name?: string } = {}) {
  const type = opts.type ?? "BUSINESS";
  const role: RoleKey = type === "INDIVIDUAL" ? "individual_seller" : type === "SERVICE" ? "service_provider" : "vendor";
  const owner = await makeUser(["shopper", role], opts.name ?? "Vendor Owner");
  const vendor = await db.vendor.create({
    data: {
      ownerId: owner.userId,
      type,
      status: opts.status ?? "APPROVED",
      verificationStatus: opts.verification ?? "VERIFIED",
      members: { create: { userId: owner.userId, role: "OWNER" } },
      settings: { create: { payoutMethod: { type: "bank", bankName: "Test Bank", accountTitle: "Test", last4: "1234" } } },
      store: { create: { name: opts.name ?? "Test Store", slug: `store-${randomUUID().slice(0, 8)}` } },
    },
  });
  return { vendor, actor: (await loadActor(owner.userId))! };
}

export async function makeListing(
  vendorId: string,
  opts: { price?: string; salePrice?: string; stock?: number; kind?: ListingKind; categorySlug?: string; bargain?: { min: string; autoAccept?: string; autoReject?: string; maxRounds?: number; allowCounter?: boolean; expiryHours?: number }; status?: "ACTIVE" | "PENDING_REVIEW" | "DRAFT" } = {},
) {
  const listing = await db.listing.create({
    data: {
      vendorId,
      kind: opts.kind ?? "PRODUCT",
      slug: `item-${randomUUID().slice(0, 8)}`,
      title: "Vintage Leather Jacket",
      description: "A beautiful vintage leather jacket in excellent condition.",
      categoryId: cat(opts.categorySlug ?? "mens-clothing"),
      price: opts.price ?? "12000.00",
      salePrice: opts.salePrice ?? null,
      status: opts.status ?? "ACTIVE",
      publishedAt: (opts.status ?? "ACTIVE") === "ACTIVE" ? new Date() : null,
      deliveryOptions: ["DELIVERY"],
      bargainEnabled: !!opts.bargain,
      variants: { create: { sku: "SKU-1", name: "Default", stock: opts.stock ?? 5, isDefault: true } },
      ...(opts.bargain
        ? {
            bargain: {
              create: {
                minAcceptable: opts.bargain.min,
                autoAcceptAt: opts.bargain.autoAccept ?? null,
                autoRejectBelow: opts.bargain.autoReject ?? null,
                maxRounds: opts.bargain.maxRounds ?? 3,
                allowCounter: opts.bargain.allowCounter ?? true,
                offerExpiryHours: opts.bargain.expiryHours ?? 48,
              },
            },
          }
        : {}),
    },
    include: { variants: true },
  });
  return { listing, variant: listing.variants[0] };
}

export const idem = () => randomUUID();

export const address = {
  fullName: "Ayesha Khan",
  phone: "+92 300 1234567",
  line1: "House 12, Street 4",
  city: "Lahore",
  country: "PK",
};

export function checkoutPayload(method = "sandbox_card", extra: Record<string, unknown> = {}) {
  return { newAddress: address, saveAddress: false, paymentMethod: method, acceptTerms: true, idempotencyKey: idem(), ...extra };
}
