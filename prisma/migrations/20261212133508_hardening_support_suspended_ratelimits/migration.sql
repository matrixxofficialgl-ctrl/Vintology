-- AlterEnum
ALTER TYPE "ListingStatus" ADD VALUE 'SUSPENDED';

-- CreateTable
CREATE TABLE "rate_limits" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "rate_limits_resetAt_idx" ON "rate_limits"("resetAt");

-- RBAC: new customer-support role (tickets only); ticket handling moves off the
-- moderator role. Mirrors src/domain/permissions.ts; seedRbac() also syncs this.
INSERT INTO "roles" ("id", "key", "name", "isStaff")
VALUES ('role_support', 'support', 'Support', true)
ON CONFLICT ("key") DO UPDATE SET "name" = EXCLUDED."name", "isStaff" = EXCLUDED."isStaff";

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "roles" r, "permissions" p
WHERE r."key" = 'support' AND p."key" = 'support.handle'
ON CONFLICT DO NOTHING;

UPDATE "roles" SET "name" = 'Moderator' WHERE "key" = 'moderator';

DELETE FROM "role_permissions"
WHERE "roleId" = (SELECT "id" FROM "roles" WHERE "key" = 'moderator')
  AND "permissionId" = (SELECT "id" FROM "permissions" WHERE "key" = 'support.handle');
