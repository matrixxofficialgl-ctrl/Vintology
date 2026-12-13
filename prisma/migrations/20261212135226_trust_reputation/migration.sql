-- CreateEnum
CREATE TYPE "ReputationSubject" AS ENUM ('USER', 'VENDOR');

-- CreateEnum
CREATE TYPE "ReputationEventType" AS ENUM ('SALE_COMPLETED', 'SERVICE_COMPLETED', 'PURCHASE_COMPLETED', 'BARGAIN_COMPLETED', 'REVIEW_RECEIVED', 'REVIEW_REMOVED', 'IDENTITY_VERIFIED', 'VERIFICATION_REVOKED', 'ORDER_REFUNDED', 'DISPUTE_RESOLVED', 'ADMIN_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "TrustLevel" AS ENUM ('NEW', 'STANDARD', 'EXPERT', 'PRO');

-- CreateEnum
CREATE TYPE "TrustBadgeKey" AS ENUM ('VERIFIED', 'TOP_RATED', 'FAST_RESPONDER', 'POWER_BARGAINER', 'TRUSTED_SELLER', 'EARLY_ADOPTER');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "trustBadges" "TrustBadgeKey"[] DEFAULT ARRAY[]::"TrustBadgeKey"[],
ADD COLUMN     "trustLevel" "TrustLevel" NOT NULL DEFAULT 'NEW',
ADD COLUMN     "trustScore" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "vendors" ADD COLUMN     "trustBadges" "TrustBadgeKey"[] DEFAULT ARRAY[]::"TrustBadgeKey"[],
ADD COLUMN     "trustLevel" "TrustLevel" NOT NULL DEFAULT 'NEW',
ADD COLUMN     "trustScore" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "reputation_events" (
    "id" TEXT NOT NULL,
    "subject" "ReputationSubject" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "type" "ReputationEventType" NOT NULL,
    "points" INTEGER NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "metadata" JSONB,
    "policyVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reputation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reputation_snapshots" (
    "subject" "ReputationSubject" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "level" "TrustLevel" NOT NULL,
    "metrics" JSONB NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reputation_snapshots_pkey" PRIMARY KEY ("subject","subjectId")
);

-- CreateTable
CREATE TABLE "badge_assignments" (
    "subject" "ReputationSubject" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "badge" "TrustBadgeKey" NOT NULL,
    "reason" TEXT NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "badge_assignments_pkey" PRIMARY KEY ("subject","subjectId","badge")
);

-- CreateIndex
CREATE UNIQUE INDEX "reputation_events_idempotencyKey_key" ON "reputation_events"("idempotencyKey");

-- CreateIndex
CREATE INDEX "reputation_events_subject_subjectId_createdAt_idx" ON "reputation_events"("subject", "subjectId", "createdAt");

-- CreateIndex
CREATE INDEX "reputation_events_createdAt_idx" ON "reputation_events"("createdAt");

-- CreateIndex
CREATE INDEX "reputation_snapshots_level_idx" ON "reputation_snapshots"("level");

-- CreateIndex
CREATE INDEX "badge_assignments_badge_revokedAt_idx" ON "badge_assignments"("badge", "revokedAt");

-- Reputation events are append-only: corrections are compensating events.
CREATE OR REPLACE FUNCTION "reputation_events_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'reputation_events is append-only (% rejected); record a compensating event instead', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "reputation_events_no_update_delete"
BEFORE UPDATE OR DELETE ON "reputation_events"
FOR EACH ROW EXECUTE FUNCTION "reputation_events_append_only"();

-- RBAC: reputation administration (admin and super_admin; mirrors src/domain/permissions.ts).
INSERT INTO "permissions" ("id", "key", "label")
VALUES ('perm_reputation_manage', 'reputation.manage', 'Recalculate, adjust and configure trust & reputation')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "roles" r, "permissions" p
WHERE r."key" IN ('admin', 'super_admin') AND p."key" = 'reputation.manage'
ON CONFLICT DO NOTHING;

