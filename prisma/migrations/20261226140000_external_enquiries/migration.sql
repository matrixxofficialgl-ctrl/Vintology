-- Enquiries from our other websites (Vintology CNC, Vinto Thrift) in the support desk.
-- Relaxes two NOT NULLs and adds columns; no existing row changes.

-- AlterTable
ALTER TABLE "support_tickets" ALTER COLUMN "userId" DROP NOT NULL,
ADD COLUMN "source" TEXT,
ADD COLUMN "externalRef" TEXT,
ADD COLUMN "contactName" TEXT,
ADD COLUMN "contactEmail" TEXT,
ADD COLUMN "contactPhone" TEXT;

-- AlterTable
ALTER TABLE "support_messages" ALTER COLUMN "authorId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "support_tickets_source_externalRef_key" ON "support_tickets"("source", "externalRef");

-- Every ticket belongs either to an account or to a named outside contact.
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_owner_check"
  CHECK ("userId" IS NOT NULL OR ("source" IS NOT NULL AND "externalRef" IS NOT NULL AND "contactName" IS NOT NULL));
