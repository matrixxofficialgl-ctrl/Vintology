-- Support desk: order link, waiting clock, response times, staff-only notes.
-- Admin connector keys (/api/mcp). Additive only.

-- AlterTable
ALTER TABLE "support_tickets" ADD COLUMN "orderId" TEXT,
ADD COLUMN "waitingSince" TIMESTAMP(3),
ADD COLUMN "firstResponseAt" TIMESTAMP(3),
ADD COLUMN "resolvedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "support_notes" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connector_keys" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "hint" TEXT NOT NULL,
    "scopes" TEXT[],
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "connector_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "support_tickets_status_waitingSince_idx" ON "support_tickets"("status", "waitingSince");

-- CreateIndex
CREATE INDEX "support_tickets_assigneeId_status_idx" ON "support_tickets"("assigneeId", "status");

-- CreateIndex
CREATE INDEX "support_notes_ticketId_createdAt_idx" ON "support_notes"("ticketId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "connector_keys_tokenHash_key" ON "connector_keys"("tokenHash");

-- CreateIndex
CREATE INDEX "connector_keys_createdById_idx" ON "connector_keys"("createdById");

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_notes" ADD CONSTRAINT "support_notes_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_notes" ADD CONSTRAINT "support_notes_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connector_keys" ADD CONSTRAINT "connector_keys_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: tickets that are open today start their clock at their latest
-- customer message, and earlier human replies count as the first response.
UPDATE "support_tickets" t SET "waitingSince" = COALESCE(
  (SELECT MAX(m."createdAt") FROM "support_messages" m WHERE m."ticketId" = t."id" AND NOT m."isStaff"), t."createdAt")
WHERE t."status" = 'OPEN';

UPDATE "support_tickets" t SET "firstResponseAt" =
  (SELECT MIN(m."createdAt") FROM "support_messages" m WHERE m."ticketId" = t."id" AND m."isStaff" AND NOT m."isAutomated");

UPDATE "support_tickets" SET "resolvedAt" = "updatedAt" WHERE "status" IN ('RESOLVED', 'CLOSED');
