-- Migration: tags_customer_labels
-- Adds the product tag system and customer classification system.
-- Safe to apply to staging; never touches production automatically.
-- Author: Kiro Conductor  Date: 2026-12-21

-- -----------------------------------------------------------------------
-- Product Tags
-- -----------------------------------------------------------------------

CREATE TABLE "tags" (
  "id"          TEXT NOT NULL,
  "slug"        TEXT NOT NULL,
  "name"        TEXT NOT NULL,
  "color"       TEXT,
  "description" TEXT,
  "sortOrder"   INTEGER NOT NULL DEFAULT 0,
  "isActive"    BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" TEXT,
  CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "tags_slug_key" ON "tags"("slug");
CREATE INDEX "tags_isActive_sortOrder_idx" ON "tags"("isActive", "sortOrder");

-- Seed the eight standard tags
INSERT INTO "tags" ("id", "slug", "name", "color", "sortOrder") VALUES
  (gen_random_uuid()::text, 'new-arrival',  'New Arrival',  '#22c55e',  1),
  (gen_random_uuid()::text, 'best-seller',  'Best Seller',  '#f59e0b',  2),
  (gen_random_uuid()::text, 'trending',     'Trending',     '#8b5cf6',  3),
  (gen_random_uuid()::text, 'featured',     'Featured',     '#b8924a',  4),
  (gen_random_uuid()::text, 'sale',         'Sale',         '#ef4444',  5),
  (gen_random_uuid()::text, 'premium',      'Premium',      '#0f0e0c',  6),
  (gen_random_uuid()::text, 'seasonal',     'Seasonal',     '#06b6d4',  7),
  (gen_random_uuid()::text, 'organic',      'Organic',      '#84cc16',  8)
ON CONFLICT ("slug") DO NOTHING;

-- -----------------------------------------------------------------------
-- Listing ↔ Tag join table
-- -----------------------------------------------------------------------

CREATE TABLE "listing_tags" (
  "listingId"    TEXT NOT NULL,
  "tagId"        TEXT NOT NULL,
  "assignedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "assignedById" TEXT,
  CONSTRAINT "listing_tags_pkey" PRIMARY KEY ("listingId", "tagId")
);

CREATE INDEX "listing_tags_tagId_idx" ON "listing_tags"("tagId");

ALTER TABLE "listing_tags"
  ADD CONSTRAINT "listing_tags_listingId_fkey"
    FOREIGN KEY ("listingId") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "listing_tags"
  ADD CONSTRAINT "listing_tags_tagId_fkey"
    FOREIGN KEY ("tagId") REFERENCES "tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- -----------------------------------------------------------------------
-- Customer Labels (classification — separate from roles/verification)
-- -----------------------------------------------------------------------

CREATE TABLE "customer_labels" (
  "id"          TEXT NOT NULL,
  "slug"        TEXT NOT NULL,
  "name"        TEXT NOT NULL,
  "color"       TEXT,
  "description" TEXT,
  "isActive"    BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_labels_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_labels_slug_key" ON "customer_labels"("slug");
CREATE INDEX "customer_labels_isActive_idx" ON "customer_labels"("isActive");

-- Seed the five standard labels
INSERT INTO "customer_labels" ("id", "slug", "name", "color") VALUES
  (gen_random_uuid()::text, 'vip',          'VIP',          '#b8924a'),
  (gen_random_uuid()::text, 'regular',      'Regular',      '#6b7280'),
  (gen_random_uuid()::text, 'new-customer', 'New Customer', '#22c55e'),
  (gen_random_uuid()::text, 'wholesale',    'Wholesale',    '#3b82f6'),
  (gen_random_uuid()::text, 'restricted',   'Restricted',   '#ef4444')
ON CONFLICT ("slug") DO NOTHING;

-- -----------------------------------------------------------------------
-- Customer Label Assignments (admin-only write; every change is audited)
-- -----------------------------------------------------------------------

CREATE TABLE "customer_label_assignments" (
  "userId"       TEXT NOT NULL,
  "labelId"      TEXT NOT NULL,
  "assignedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "assignedById" TEXT NOT NULL,
  "removedAt"    TIMESTAMP(3),
  "removedById"  TEXT,
  "note"         TEXT,
  CONSTRAINT "customer_label_assignments_pkey" PRIMARY KEY ("userId", "labelId")
);

CREATE INDEX "customer_label_assignments_labelId_idx"  ON "customer_label_assignments"("labelId");
CREATE INDEX "customer_label_assignments_userId_idx"   ON "customer_label_assignments"("userId");

ALTER TABLE "customer_label_assignments"
  ADD CONSTRAINT "customer_label_assignments_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "customer_label_assignments"
  ADD CONSTRAINT "customer_label_assignments_labelId_fkey"
    FOREIGN KEY ("labelId") REFERENCES "customer_labels"("id") ON DELETE CASCADE ON UPDATE CASCADE;