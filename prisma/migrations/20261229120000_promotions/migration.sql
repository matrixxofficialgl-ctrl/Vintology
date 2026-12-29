-- Paid placements ("promotions"). Additive only: new tables, and one new nullable
-- column on listings and stores. No existing row is changed. Everything stays off
-- until a Super Admin turns on promotions.enabled and promotions.manualPayments.
-- Roll back: deploy the previous version; the new tables and columns can stay unused.

-- CreateEnum
CREATE TYPE "PlacementType" AS ENUM ('PRODUCT_FEATURED', 'PRODUCT_HOMEPAGE', 'STORE_FEATURED', 'STORE_CATEGORY', 'STORE_HOMEPAGE');

-- CreateEnum
CREATE TYPE "PromotionPlanStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PromotionStatus" AS ENUM ('REQUESTED', 'AWAITING_PAYMENT', 'PAYMENT_VERIFIED', 'APPROVED', 'ACTIVE', 'EXPIRED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "listings" ADD COLUMN     "featuredUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "featuredUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "promotion_plans" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isPackage" BOOLEAN NOT NULL DEFAULT false,
    "placements" "PlacementType"[],
    "durationDays" INTEGER,
    "maxListings" INTEGER NOT NULL DEFAULT 1,
    "slots" INTEGER,
    "price" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'PKR',
    "status" "PromotionPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotion_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_campaigns" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotion_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_requests" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "campaignId" TEXT,
    "requestedById" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "price" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "status" "PromotionStatus" NOT NULL DEFAULT 'REQUESTED',
    "sellerNote" TEXT,
    "decisionNote" TEXT,
    "paymentMethod" TEXT,
    "paymentReference" TEXT,
    "paymentVerifiedAt" TIMESTAMP(3),
    "paymentVerifiedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_placements" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "type" "PlacementType" NOT NULL,
    "listingId" TEXT,
    "storeId" TEXT,
    "categoryId" TEXT,
    "openKey" TEXT,
    "viewsStart" INTEGER,
    "viewsEnd" INTEGER,

    CONSTRAINT "promotion_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promotion_events" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "fromStatus" "PromotionStatus",
    "toStatus" "PromotionStatus" NOT NULL,
    "actorId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotion_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "promotion_plans_key_key" ON "promotion_plans"("key");

-- CreateIndex
CREATE INDEX "promotion_plans_status_sortOrder_idx" ON "promotion_plans"("status", "sortOrder");

-- CreateIndex
CREATE INDEX "promotion_campaigns_isActive_startsAt_endsAt_idx" ON "promotion_campaigns"("isActive", "startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "promotion_requests_paymentReference_key" ON "promotion_requests"("paymentReference");

-- CreateIndex
CREATE UNIQUE INDEX "promotion_requests_idempotencyKey_key" ON "promotion_requests"("idempotencyKey");

-- CreateIndex
CREATE INDEX "promotion_requests_vendorId_createdAt_idx" ON "promotion_requests"("vendorId", "createdAt");

-- CreateIndex
CREATE INDEX "promotion_requests_status_createdAt_idx" ON "promotion_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "promotion_requests_planId_status_idx" ON "promotion_requests"("planId", "status");

-- CreateIndex
CREATE INDEX "promotion_requests_campaignId_idx" ON "promotion_requests"("campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "promotion_placements_openKey_key" ON "promotion_placements"("openKey");

-- CreateIndex
CREATE INDEX "promotion_placements_requestId_idx" ON "promotion_placements"("requestId");

-- CreateIndex
CREATE INDEX "promotion_placements_type_categoryId_idx" ON "promotion_placements"("type", "categoryId");

-- CreateIndex
CREATE INDEX "promotion_placements_listingId_idx" ON "promotion_placements"("listingId");

-- CreateIndex
CREATE INDEX "promotion_placements_storeId_idx" ON "promotion_placements"("storeId");

-- CreateIndex
CREATE INDEX "promotion_events_requestId_createdAt_idx" ON "promotion_events"("requestId", "createdAt");

-- AddForeignKey
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_planId_fkey" FOREIGN KEY ("planId") REFERENCES "promotion_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "promotion_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_paymentVerifiedById_fkey" FOREIGN KEY ("paymentVerifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_requests" ADD CONSTRAINT "promotion_requests_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_placements" ADD CONSTRAINT "promotion_placements_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "promotion_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_placements" ADD CONSTRAINT "promotion_placements_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_placements" ADD CONSTRAINT "promotion_placements_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_placements" ADD CONSTRAINT "promotion_placements_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_events" ADD CONSTRAINT "promotion_events_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "promotion_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promotion_events" ADD CONSTRAINT "promotion_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the application also enforces.
ALTER TABLE "promotion_plans"
  ADD CONSTRAINT "promotion_plans_values" CHECK (("price" IS NULL OR "price" > 0) AND ("durationDays" IS NULL OR "durationDays" BETWEEN 1 AND 365) AND "maxListings" BETWEEN 1 AND 50 AND ("slots" IS NULL OR "slots" > 0)),
  ADD CONSTRAINT "promotion_plans_published_complete" CHECK ("status" <> 'PUBLISHED' OR ("price" IS NOT NULL AND "durationDays" IS NOT NULL AND cardinality("placements") > 0));
ALTER TABLE "promotion_campaigns" ADD CONSTRAINT "promotion_campaigns_dates" CHECK ("endsAt" > "startsAt");
ALTER TABLE "promotion_requests"
  ADD CONSTRAINT "promotion_requests_values" CHECK ("price" > 0 AND "durationDays" > 0 AND ("endsAt" IS NULL OR "endsAt" > "startsAt")),
  -- nothing can be scheduled or shown without a verified payment, an approver and dates
  ADD CONSTRAINT "promotion_requests_paid_and_approved" CHECK ("status" NOT IN ('APPROVED', 'ACTIVE', 'EXPIRED') OR ("paymentVerifiedAt" IS NOT NULL AND "paymentReference" IS NOT NULL AND "approvedAt" IS NOT NULL AND "startsAt" IS NOT NULL AND "endsAt" IS NOT NULL));
ALTER TABLE "promotion_placements" ADD CONSTRAINT "promotion_placements_target" CHECK (
  CASE WHEN "type" IN ('PRODUCT_FEATURED', 'PRODUCT_HOMEPAGE') THEN "listingId" IS NOT NULL AND "storeId" IS NULL AND "categoryId" IS NULL
       WHEN "type" = 'STORE_CATEGORY' THEN "storeId" IS NOT NULL AND "categoryId" IS NOT NULL AND "listingId" IS NULL
       ELSE "storeId" IS NOT NULL AND "listingId" IS NULL AND "categoryId" IS NULL END);

-- The history is append-only.
CREATE FUNCTION "promotion_events_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'promotion_events is append-only (% rejected)', TG_OP;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "promotion_events_no_update_delete"
BEFORE UPDATE OR DELETE ON "promotion_events"
FOR EACH ROW EXECUTE FUNCTION "promotion_events_append_only"();

-- Draft plans without prices: the repository is public and the prices aren't approved.
-- Prices, and what the packages contain, are entered in Admin > Promotions.
INSERT INTO "promotion_plans" ("id", "key", "name", "isPackage", "placements", "durationDays", "maxListings", "sortOrder", "updatedAt")
SELECT 'plan_' || replace(v.key, '-', '_'), v.key, v.name, v.pkg, v.placements::"PlacementType"[], v.days, 1, v.sort, now()
FROM (VALUES
  ('product-featured-3', 'Featured product, 3 days', false, '{PRODUCT_FEATURED}', 3, 1),
  ('product-featured-7', 'Featured product, 7 days', false, '{PRODUCT_FEATURED}', 7, 2),
  ('product-featured-15', 'Featured product, 15 days', false, '{PRODUCT_FEATURED}', 15, 3),
  ('product-featured-30', 'Featured product, 30 days', false, '{PRODUCT_FEATURED}', 30, 4),
  ('store-featured-7', 'Featured store, 7 days', false, '{STORE_FEATURED}', 7, 5),
  ('store-featured-30', 'Featured store, 30 days', false, '{STORE_FEATURED}', 30, 6),
  ('store-category-7', 'Category placement, 7 days', false, '{STORE_CATEGORY}', 7, 7),
  ('store-category-30', 'Category placement, 30 days', false, '{STORE_CATEGORY}', 30, 8),
  ('product-homepage-7', 'Homepage product, 7 days', false, '{PRODUCT_HOMEPAGE}', 7, 9),
  ('product-homepage-30', 'Homepage product, 30 days', false, '{PRODUCT_HOMEPAGE}', 30, 10),
  ('store-homepage-7', 'Homepage store, 7 days', false, '{STORE_HOMEPAGE}', 7, 11),
  ('store-homepage-30', 'Homepage store, 30 days', false, '{STORE_HOMEPAGE}', 30, 12),
  ('package-starter', 'Starter package', true, '{}', NULL, 13),
  ('package-growth', 'Growth package', true, '{}', NULL, 14),
  ('package-premium', 'Premium package', true, '{}', NULL, 15)
) AS v(key, name, pkg, placements, days, sort);
