-- Live chat (docs/LIVE-CHAT.md). Six new tables. Existing tables only get two empty columns,
-- one column with a default and one index: no existing row is rewritten or removed.

-- AlterTable
ALTER TABLE "connector_keys" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'ADMIN';

-- AlterTable
ALTER TABLE "support_messages" ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "kind" TEXT;

-- CreateTable
CREATE TABLE "live_chats" (
    "ticketId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'AI',
    "guestTokenHash" TEXT,
    "guestExpiresAt" TIMESTAMP(3),
    "language" TEXT,
    "topic" TEXT NOT NULL DEFAULT 'OTHER',
    "tags" TEXT[],
    "aiOffersHuman" BOOLEAN NOT NULL DEFAULT false,
    "aiFailures" INTEGER NOT NULL DEFAULT 0,
    "aiMessageId" TEXT,
    "aiSummary" TEXT,
    "handoverReason" TEXT,
    "requestedHumanAt" TIMESTAMP(3),
    "takenAt" TIMESTAMP(3),
    "escalatedAt" TIMESTAMP(3),
    "escalatedReason" TEXT,
    "customerDeliveredAt" TIMESTAMP(3),
    "customerReadAt" TIMESTAMP(3),
    "agentReadAt" TIMESTAMP(3),
    "lastCustomerAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReplyAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "rating" INTEGER,

    CONSTRAINT "live_chats_pkey" PRIMARY KEY ("ticketId")
);

-- CreateTable
CREATE TABLE "live_chat_events" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actorId" TEXT,
    "targetId" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_chat_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "live_chat_drafts" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "problems" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "answersAt" TIMESTAMP(3) NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_chat_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_attachments" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_presence" (
    "userId" TEXT NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT false,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_presence_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "knowledge_proposals" (
    "id" TEXT NOT NULL,
    "proposedById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "live_chats_reference_key" ON "live_chats"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "live_chats_guestTokenHash_key" ON "live_chats"("guestTokenHash");

-- CreateIndex
CREATE INDEX "live_chats_mode_requestedHumanAt_idx" ON "live_chats"("mode", "requestedHumanAt");

-- CreateIndex
CREATE INDEX "live_chats_lastCustomerAt_idx" ON "live_chats"("lastCustomerAt");

-- CreateIndex
CREATE INDEX "live_chat_events_ticketId_createdAt_idx" ON "live_chat_events"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "live_chat_events_type_createdAt_idx" ON "live_chat_events"("type", "createdAt");

-- CreateIndex
CREATE INDEX "live_chat_drafts_ticketId_status_idx" ON "live_chat_drafts"("ticketId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "support_attachments_messageId_key" ON "support_attachments"("messageId");

-- CreateIndex
CREATE INDEX "knowledge_proposals_status_createdAt_idx" ON "knowledge_proposals"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "support_messages_ticketId_clientId_key" ON "support_messages"("ticketId", "clientId");

-- AddForeignKey
ALTER TABLE "live_chats" ADD CONSTRAINT "live_chats_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_chat_events" ADD CONSTRAINT "live_chat_events_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "live_chats"("ticketId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_chat_drafts" ADD CONSTRAINT "live_chat_drafts_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "live_chats"("ticketId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_attachments" ADD CONSTRAINT "support_attachments_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "support_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
