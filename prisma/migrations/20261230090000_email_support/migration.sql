-- Support mailbox (docs/EMAIL-SUPPORT.md). Three new tables; no existing table or row changes.

-- CreateTable
CREATE TABLE "email_cases" (
    "ticketId" TEXT NOT NULL,
    "mailbox" TEXT NOT NULL,
    "customerId" TEXT,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "aiCategory" TEXT,
    "reviewedCategory" TEXT,
    "sentiment" TEXT,
    "senderType" TEXT,
    "language" TEXT,
    "action" TEXT,
    "confidence" DOUBLE PRECISION,
    "escalatedReason" TEXT,
    "isSpam" BOOLEAN NOT NULL DEFAULT false,
    "lastAutoAt" TIMESTAMP(3),

    CONSTRAINT "email_cases_pkey" PRIMARY KEY ("ticketId")
);

-- CreateTable
CREATE TABLE "email_incoming" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "messageId" TEXT,
    "fromEmail" TEXT NOT NULL,
    "fromName" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "bodyHash" TEXT NOT NULL,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "noReplyReason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_incoming_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_replies" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "incomingId" TEXT,
    "kind" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "aiBody" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "autoKey" TEXT,
    "problems" TEXT[],
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_replies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_cases_category_idx" ON "email_cases"("category");

-- CreateIndex
CREATE UNIQUE INDEX "email_incoming_dedupeKey_key" ON "email_incoming"("dedupeKey");

-- CreateIndex
CREATE INDEX "email_incoming_status_nextAttemptAt_idx" ON "email_incoming"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "email_incoming_ticketId_receivedAt_idx" ON "email_incoming"("ticketId", "receivedAt");

-- CreateIndex
CREATE INDEX "email_incoming_messageId_idx" ON "email_incoming"("messageId");

-- CreateIndex
CREATE INDEX "email_incoming_fromEmail_receivedAt_idx" ON "email_incoming"("fromEmail", "receivedAt");

-- CreateIndex
CREATE INDEX "email_incoming_receivedAt_idx" ON "email_incoming"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "email_replies_autoKey_key" ON "email_replies"("autoKey");

-- CreateIndex
CREATE INDEX "email_replies_status_nextAttemptAt_idx" ON "email_replies"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "email_replies_ticketId_createdAt_idx" ON "email_replies"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "email_replies_providerId_idx" ON "email_replies"("providerId");

-- CreateIndex
CREATE INDEX "email_replies_automatic_createdAt_idx" ON "email_replies"("automatic", "createdAt");

-- AddForeignKey
ALTER TABLE "email_cases" ADD CONSTRAINT "email_cases_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_incoming" ADD CONSTRAINT "email_incoming_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "email_cases"("ticketId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_replies" ADD CONSTRAINT "email_replies_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "email_cases"("ticketId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Only known states, and nothing marked as sent without a time or as approved without a person.
ALTER TABLE "email_incoming" ADD CONSTRAINT "email_incoming_status_check" CHECK ("status" IN ('NEW', 'DONE', 'SKIPPED', 'FAILED'));
ALTER TABLE "email_replies" ADD CONSTRAINT "email_replies_status_check" CHECK ("status" IN ('DRAFT', 'QUEUED', 'SENDING', 'SENT', 'FAILED', 'REJECTED', 'REPLACED'));
ALTER TABLE "email_replies" ADD CONSTRAINT "email_replies_kind_check" CHECK ("kind" IN ('AI', 'TEMPLATE', 'STAFF'));
ALTER TABLE "email_replies" ADD CONSTRAINT "email_replies_sent_check" CHECK ("status" <> 'SENT' OR "sentAt" IS NOT NULL);
-- A reply can only leave if a person approved it or it is a marked automatic reply.
ALTER TABLE "email_replies" ADD CONSTRAINT "email_replies_approval_check" CHECK (
  "status" NOT IN ('QUEUED', 'SENDING', 'SENT')
  OR ("automatic" AND "autoKey" IS NOT NULL)
  OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL)
);
